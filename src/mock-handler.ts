import { conformToSchema, schemaRequiredKeys } from "./generate.ts";
import { matchOperation } from "./match.ts";
import { preferredResponse } from "./parse-spec.ts";
import { applyCrud, inferIdField, resourceLocation } from "./resource-store.ts";
import type { MockInstance, SpecParameter } from "./types.ts";

export interface MockResult {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD",
  "access-control-allow-headers": "*",
  "access-control-expose-headers": "*",
};

function header(headers: Headers, name: string): string | undefined {
  return headers.get(name) ?? headers.get(name.toLowerCase()) ?? undefined;
}

function validateParams(
  parameters: SpecParameter[],
  source: {
    path: Record<string, string>;
    query: URLSearchParams;
    headers: Headers;
  },
): string[] {
  const issues: string[] = [];
  for (const parameter of parameters) {
    let present = false;
    if (parameter.in === "path") present = parameter.name in source.path && source.path[parameter.name] !== "";
    if (parameter.in === "query") present = source.query.has(parameter.name);
    if (parameter.in === "header") present = Boolean(header(source.headers, parameter.name));
    if (parameter.required && !present) {
      issues.push(`Missing required ${parameter.in} parameter '${parameter.name}'.`);
    }
  }
  return issues;
}

async function readJsonBody(request: Request): Promise<{ value?: unknown; error?: string }> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return { value: JSON.parse(text) };
  } catch {
    return { error: "Request body is not valid JSON." };
  }
}

function requiredKeys(schema: unknown): string[] {
  return schemaRequiredKeys(schema, "request");
}

export async function handleMockRequest(
  mock: MockInstance,
  request: Request,
  pathname: string,
): Promise<MockResult> {
  const method = request.method.toUpperCase();
  if (method === "OPTIONS") {
    return { status: 204, headers: { ...CORS }, body: null };
  }

  const matched = matchOperation(mock.parsed.operations, method, pathname);
  if (!matched) {
    return {
      status: 404,
      headers: { ...CORS, "content-type": "application/json" },
      body: {
        error: "No operation in this spec matches the request.",
        method,
        path: pathname,
      },
    };
  }

  const url = new URL(request.url);
  const issues = validateParams(matched.operation.parameters, {
    path: matched.params,
    query: url.searchParams,
    headers: request.headers,
  });

  let bodyValue: unknown;
  if (matched.operation.requestBody) {
    const parsedBody = await readJsonBody(request);
    if (parsedBody.error) issues.push(parsedBody.error);
    bodyValue = parsedBody.value;
    if (matched.operation.requestBody.required && bodyValue === undefined) {
      issues.push("Missing required request body.");
    }
    if (bodyValue && typeof bodyValue === "object" && !Array.isArray(bodyValue)) {
      for (const [name, value] of Object.entries(matched.params)) {
        if (!(name in bodyValue)) (bodyValue as Record<string, unknown>)[name] = value;
      }
    }
    if (
      method !== "PATCH" &&
      bodyValue &&
      typeof bodyValue === "object" &&
      !Array.isArray(bodyValue)
    ) {
      for (const key of requiredKeys(matched.operation.requestBody.schema)) {
        if (!(key in bodyValue)) issues.push(`Missing required field '${key}' in body.`);
      }
    }
  }

  if (issues.length > 0) {
    return {
      status: 400,
      headers: { ...CORS, "content-type": "application/json" },
      body: { error: "Request does not match the spec.", issues },
    };
  }

  const crud = applyCrud(mock, matched.operation, method, matched.params, bodyValue);
  if (crud) {
    if (crud.body === null || method === "HEAD" || crud.status === 204 || crud.status === 205) {
      return { status: crud.status, headers: { ...CORS }, body: null };
    }
    return {
      status: crud.status,
      headers: { ...CORS, "content-type": "application/json" },
      body: crud.body,
    };
  }

  const response = preferredResponse(matched.operation);
  const status = typeof response?.status === "number" ? response.status : 200;
  if (status === 204 || method === "HEAD") {
    return { status: status === 204 ? 204 : 200, headers: { ...CORS }, body: null };
  }

  const contentType = response?.contentType ?? "application/json";
  let payload: unknown;
  if (response?.schema) {
    payload = conformToSchema(
      response.schema,
      response.example !== undefined
        ? response.example
        : bodyValue && status >= 200 && status < 300
          ? bodyValue
          : undefined,
      "response",
    );
  } else if (response?.example !== undefined) {
    payload = response.example;
  } else if (bodyValue && status >= 200 && status < 300) {
    payload = isObject(bodyValue) ? bodyValue : { value: bodyValue };
  } else {
    payload = { ok: true };
  }
  payload = overlayPathId(payload, matched.operation, matched.params);
  if (response?.schema) payload = conformToSchema(response.schema, payload, "response");

  return {
    status,
    headers: { ...CORS, "content-type": contentType },
    body: payload,
  };
}

function overlayPathId(
  payload: unknown,
  operation: MockInstance["parsed"]["operations"][number],
  params: Record<string, string>,
): unknown {
  const location = resourceLocation(operation.fullPath, params);
  if (!location.itemId || !isObject(payload)) return payload;
  const response = preferredResponse(operation);
  const field = inferIdField(response?.schema, location.idParam);
  return { ...payload, [field]: location.itemId };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
