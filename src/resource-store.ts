import { randomUUID } from "node:crypto";
import { conformToSchema, generateFromSchema, resolveSchema } from "./generate.ts";
import { preferredResponse } from "./parse-spec.ts";
import type { CollectionState, MockInstance, MockOperation, SpecResponse } from "./types.ts";

export interface ResourceLocation {
  collection: string;
  itemId?: string;
  idParam?: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function schemaProperties(schema: unknown): Record<string, unknown> {
  const resolved = resolveSchema(schema) ?? (isObject(schema) ? schema : undefined);
  if (!resolved) return {};
  return isObject(resolved.properties) ? resolved.properties : {};
}

export function resourceLocation(
  template: string,
  params: Record<string, string>,
): ResourceLocation {
  const segments = template.split("/").filter(Boolean);
  const last = segments[segments.length - 1];
  const lastParam = last?.match(/^\{([^}]+)\}$/);
  const collectionSegments = [...segments];
  let itemId: string | undefined;
  let idParam: string | undefined;
  if (lastParam) {
    idParam = lastParam[1].split(":")[0];
    itemId = params[idParam];
    collectionSegments.pop();
  }
  const collection =
    "/" +
    collectionSegments
      .map((segment) => {
        const match = segment.match(/^\{([^}]+)\}$/);
        if (!match) return segment;
        return params[match[1].split(":")[0]] ?? segment;
      })
      .join("/");
  return { collection: collection === "/" && collectionSegments.length === 0 ? "/" : collection, itemId, idParam };
}

export function inferIdField(schema: unknown, pathParam?: string): string {
  const keys = Object.keys(schemaProperties(schema));
  const candidates = [
    "id",
    "uuid",
    pathParam,
    pathParam?.replace(/Id$/, "id"),
    pathParam?.replace(/_id$/i, "id"),
  ].filter((item): item is string => Boolean(item));
  for (const candidate of candidates) {
    if (keys.includes(candidate)) return candidate;
  }
  const suffixed = keys.find((key) => /(_id|Id)$/.test(key));
  return suffixed ?? "id";
}

function coerceId(raw: string, schema: unknown, field: string): string | number {
  const fieldSchema = schemaProperties(schema)[field];
  const type =
    isObject(fieldSchema) && typeof fieldSchema.type === "string" ? fieldSchema.type : undefined;
  const format = isObject(fieldSchema) && typeof fieldSchema.format === "string" ? fieldSchema.format : undefined;
  if (type === "integer" || type === "number") {
    const numeric = Number(raw);
    return Number.isFinite(numeric) ? numeric : raw;
  }
  if (format === "uuid" || type === "string" || type == null) return raw;
  return raw;
}

function nextId(state: CollectionState, schema: unknown, field: string): string | number {
  const fieldSchema = schemaProperties(schema)[field];
  const type = isObject(fieldSchema) && typeof fieldSchema.type === "string" ? fieldSchema.type : undefined;
  const format = isObject(fieldSchema) && typeof fieldSchema.format === "string" ? fieldSchema.format : undefined;
  if (format === "uuid") return randomUUID();
  const value = state.seq;
  state.seq += 1;
  if (type === "integer" || type === "number") return value;
  return String(value);
}

function collectionItemSchema(schema: unknown): unknown {
  const resolved = resolveSchema(schema);
  if (!resolved) return undefined;
  if (resolved.items) return resolved.items;
  const properties = isObject(resolved.properties) ? resolved.properties : {};
  for (const prop of Object.values(properties)) {
    if (isObject(prop) && (prop.type === "array" || prop.items)) return prop.items;
  }
  return undefined;
}

export function wrapCollection(schema: unknown, items: unknown[], example?: unknown): unknown {
  const itemSchema = collectionItemSchema(schema);
  const shaped = itemSchema
    ? items.map((item) => conformToSchema(itemSchema, item, "response"))
    : items;
  const template =
    example !== undefined ? conformToSchema(schema, example, "response") : generateFromSchema(schema, "imd", 0, "", "response");
  if (Array.isArray(template) || (isObject(schema) && schema.type === "array")) return shaped;
  if (isObject(template)) {
    const wrapped = { ...template };
    const arrayKey = Object.keys(wrapped).find((key) => Array.isArray(wrapped[key]));
    if (arrayKey) {
      wrapped[arrayKey] = shaped;
      for (const countKey of ["total", "count", "size"]) {
        if (countKey in wrapped && countKey !== arrayKey) wrapped[countKey] = shaped.length;
      }
      return wrapped;
    }
  }
  return shaped;
}

function collectionState(mock: MockInstance, collection: string): CollectionState {
  let state = mock.resources.get(collection);
  if (!state) {
    state = { touched: false, items: new Map(), seq: 1 };
    mock.resources.set(collection, state);
  }
  return state;
}

function itemSchema(response: SpecResponse | undefined): unknown {
  return response?.schema;
}

function mergeItem(
  schema: unknown,
  body: unknown,
  idField: string,
  id: string | number,
): Record<string, unknown> {
  const overlay = {
    ...(isObject(body) ? body : {}),
    [idField]: id,
  };
  const shaped = conformToSchema(schema, overlay, "response");
  return isObject(shaped) ? shaped : { [idField]: id };
}

function notFoundBody(operation: MockOperation): unknown {
  const response = operation.responses.find((item) => item.status === 404);
  if (response?.example !== undefined) return response.example;
  if (response?.schema) return generateFromSchema(response.schema);
  return { error: "Not found." };
}

export function applyCrud(
  mock: MockInstance,
  operation: MockOperation,
  method: string,
  params: Record<string, string>,
  body: unknown,
): { status: number; body: unknown } | null {
  const location = resourceLocation(operation.fullPath, params);
  const state = collectionState(mock, location.collection);
  const success = preferredResponse(operation);
  const schema = itemSchema(success);
  const idField = inferIdField(schema, location.idParam);
  const successStatus = typeof success?.status === "number" ? success.status : 200;

  if (method === "POST" && !location.itemId) {
    state.touched = true;
    const supplied =
      isObject(body) && body[idField] !== undefined && body[idField] !== null
        ? body[idField]
        : nextId(state, schema, idField);
    const id = typeof supplied === "number" || typeof supplied === "string" ? supplied : String(supplied);
    const record = mergeItem(schema, body, idField, id);
    state.items.set(String(id), record);
    return { status: successStatus, body: record };
  }

  if (method === "PUT" && location.itemId) {
    state.touched = true;
    const id = coerceId(location.itemId, schema, idField);
    const record = mergeItem(schema, body, idField, id);
    state.items.set(String(location.itemId), record);
    return { status: successStatus, body: record };
  }

  if (method === "PATCH" && location.itemId) {
    const existing = state.items.get(location.itemId);
    if (!existing && state.touched) {
      return { status: 404, body: notFoundBody(operation) };
    }
    state.touched = true;
    const id = coerceId(location.itemId, schema, idField);
    const overlay = {
      ...(existing ?? {}),
      ...(isObject(body) ? body : {}),
      [idField]: id,
    };
    const record = mergeItem(schema, overlay, idField, id);
    state.items.set(location.itemId, record);
    return { status: successStatus, body: record };
  }

  if (method === "DELETE" && location.itemId) {
    state.touched = true;
    state.items.delete(location.itemId);
    return { status: successStatus === 204 ? 204 : successStatus, body: null };
  }

  if (method === "GET" && location.itemId) {
    const found = state.items.get(location.itemId);
    if (found) return { status: 200, body: schema ? conformToSchema(schema, found, "response") : found };
    if (state.touched) return { status: 404, body: notFoundBody(operation) };
    return null;
  }

  if (method === "GET" && !location.itemId) {
    if (!state.touched) return null;
    return {
      status: 200,
      body: wrapCollection(schema, [...state.items.values()], success?.example),
    };
  }

  return null;
}
