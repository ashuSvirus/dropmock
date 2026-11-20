import SwaggerParser from "@apidevtools/swagger-parser";
import { load as loadYaml } from "js-yaml";
import { conformToSchema, fillPath, pickPreferredResponse } from "./generate.ts";
import {
  HTTP_METHODS,
  type HttpMethod,
  type MockOperation,
  type ParsedSpec,
  type SpecParameter,
  type SpecRequestBody,
  type SpecResponse,
} from "./types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function loadRawSpec(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Spec is empty.");
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    raw = loadYaml(trimmed);
  }
  if (!isRecord(raw)) throw new Error("Spec must be a YAML or JSON object.");
  if (!raw.openapi && !raw.swagger) {
    throw new Error("Not an OpenAPI spec — missing openapi or swagger version.");
  }
  return raw;
}

function serverPrefix(spec: Record<string, unknown>): string {
  if (typeof spec.basePath === "string" && spec.basePath !== "/") {
    return spec.basePath.replace(/\/$/, "");
  }
  const servers = spec.servers;
  if (!Array.isArray(servers) || servers.length === 0) return "";
  const first = servers[0];
  const url = isRecord(first) && typeof first.url === "string" ? first.url : "";
  if (!url) return "";
  try {
    const pathname = new URL(url, "http://imd.local").pathname.replace(/\/$/, "");
    return pathname === "/" ? "" : pathname;
  } catch {
    return url.startsWith("/") ? url.replace(/\/$/, "") : "";
  }
}

function asParameters(value: unknown, fallbackIn?: SpecParameter["in"]): SpecParameter[] {
  if (!Array.isArray(value)) return [];
  const result: SpecParameter[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.name !== "string") continue;
    const location = item.in ?? fallbackIn;
    if (location !== "path" && location !== "query" && location !== "header" && location !== "cookie") {
      continue;
    }
    result.push({
      name: item.name,
      in: location,
      required: location === "path" ? true : Boolean(item.required),
      schema: item.schema ?? item,
    });
  }
  return result;
}

function jsonishContent(
  content: unknown,
): { contentType: string; schema?: unknown; example?: unknown } | undefined {
  if (!isRecord(content)) return undefined;
  const entries = Object.entries(content);
  const preferred =
    entries.find(([type]) => type.startsWith("application/json")) ??
    entries.find(([type]) => type.startsWith("text/plain")) ??
    entries[0];
  if (!preferred) return undefined;
  const [contentType, media] = preferred;
  if (!isRecord(media)) return { contentType };
  let example: unknown;
  if (Object.prototype.hasOwnProperty.call(media, "example")) example = media.example;
  else if (isRecord(media.examples)) {
    const first = Object.values(media.examples)[0];
    example = isRecord(first) && "value" in first ? first.value : first;
  }
  return { contentType, schema: media.schema, example };
}

function collectResponses(operation: Record<string, unknown>): SpecResponse[] {
  const responses = isRecord(operation.responses) ? operation.responses : {};
  const collected: SpecResponse[] = [];
  for (const [code, raw] of Object.entries(responses)) {
    if (!isRecord(raw)) continue;
    const status = code === "default" ? "default" : Number.parseInt(code, 10);
    if (status !== "default" && Number.isNaN(status)) continue;
    const fromContent = jsonishContent(raw.content);
    let example = fromContent?.example;
    if (example === undefined && isRecord(raw.examples)) {
      const first = Object.values(raw.examples)[0];
      example = first;
    }
    collected.push({
      status,
      contentType: fromContent?.contentType ?? (raw.schema ? "application/json" : null),
      schema: fromContent?.schema ?? raw.schema,
      example,
    });
  }
  return collected;
}

function collectRequestBody(operation: Record<string, unknown>): SpecRequestBody | undefined {
  if (isRecord(operation.requestBody)) {
    const media = jsonishContent(operation.requestBody.content);
    if (!media) return undefined;
    return {
      required: Boolean(operation.requestBody.required),
      contentType: media.contentType,
      schema: media.schema,
      example: media.example,
    };
  }
  if (Array.isArray(operation.parameters)) {
    const rawBody = operation.parameters.find(
      (item: unknown) => isRecord(item) && item.in === "body",
    );
    if (isRecord(rawBody)) {
      return {
        required: Boolean(rawBody.required),
        contentType: "application/json",
        schema: rawBody.schema,
        example: isRecord(rawBody.schema) ? rawBody.schema.example : undefined,
      };
    }
  }
  return undefined;
}

export async function parseSpec(text: string): Promise<ParsedSpec> {
  const raw = loadRawSpec(text);
  const api = (await SwaggerParser.dereference(raw as never)) as Record<string, unknown>;
  const prefix = serverPrefix(api);
  const info = isRecord(api.info) ? api.info : {};
  const paths = isRecord(api.paths) ? api.paths : {};
  const operations: MockOperation[] = [];

  for (const [openapiPath, pathItem] of Object.entries(paths)) {
    if (!isRecord(pathItem)) continue;
    const pathParams = asParameters(pathItem.parameters);
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (!isRecord(operation)) continue;
      const parameters = [...pathParams, ...asParameters(operation.parameters)];
      const requestBody = collectRequestBody(operation);
      const responses = collectResponses(operation);
      const fullPath = `${prefix}${openapiPath}`.replace(/\/{2,}/g, "/") || "/";
      const seed = `${method}:${fullPath}`;
      const exampleBody = requestBody?.schema
        ? conformToSchema(requestBody.schema, requestBody.example, "request")
        : requestBody?.example;
      operations.push({
        method: method as HttpMethod,
        openapiPath,
        fullPath,
        operationId: typeof operation.operationId === "string" ? operation.operationId : undefined,
        summary: typeof operation.summary === "string" ? operation.summary : undefined,
        tags: Array.isArray(operation.tags) ? operation.tags.map(String) : [],
        parameters,
        requestBody,
        responses,
        examplePath: fillPath(fullPath, seed, parameters),
        exampleBody,
      });
    }
  }

  if (operations.length === 0) {
    throw new Error("Spec has no HTTP operations under paths.");
  }

  return {
    title: typeof info.title === "string" ? info.title : "OpenAPI spec",
    version: typeof info.version === "string" ? info.version : "0.0.0",
    prefix,
    operations,
  };
}

export function preferredResponse(operation: MockOperation): SpecResponse | undefined {
  if (operation.responses.length === 0) return undefined;
  const status = pickPreferredResponse(operation.responses);
  return (
    operation.responses.find((item) => item.status === status) ??
    operation.responses.find((item) => item.status === "default") ??
    operation.responses[0]
  );
}
