import type { SpecParameter } from "./types.ts";

export type GenMode = "request" | "response";

const NAME_VALUES: Record<string, unknown> = {
  email: "ada@example.com",
  username: "ada",
  password: "hunter2",
  name: "Ada Lovelace",
  firstname: "Ada",
  first_name: "Ada",
  lastname: "Lovelace",
  last_name: "Lovelace",
  title: "Analytical Engine",
  description: "A sample description from the spec.",
  summary: "A short summary.",
  message: "ok",
  status: "active",
  phone: "+1-555-0100",
  phonenumber: "+1-555-0100",
  url: "https://example.com",
  uri: "https://example.com",
  website: "https://example.com",
  hostname: "api.example.com",
  host: "api.example.com",
  ipv4: "192.0.2.10",
  ipv6: "2001:db8::1",
  city: "London",
  country: "GB",
  zip: "SW1A 1AA",
  zipcode: "SW1A 1AA",
  postalcode: "SW1A 1AA",
  address: "1 Example Street",
  currency: "USD",
  locale: "en-GB",
  timezone: "Europe/London",
  token: "mock-token",
  slug: "sample-item",
};

const FORMAT_VALUES: Record<string, unknown> = {
  email: "ada@example.com",
  uuid: "3d8f1c2a-9b70-4e1d-8c4a-1a2b3c4d5e6f",
  uri: "https://example.com",
  url: "https://example.com",
  hostname: "api.example.com",
  ipv4: "192.0.2.10",
  ipv6: "2001:db8::1",
  date: "2026-01-15",
  "date-time": "2026-01-15T09:30:00.000Z",
  datetime: "2026-01-15T09:30:00.000Z",
  time: "09:30:00",
  byte: "aGVsbG8=",
  binary: "mock",
  password: "hunter2",
  int32: 1,
  int64: 1,
  float: 1.5,
  double: 1.5,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function schemaType(schema: Record<string, unknown>): string | undefined {
  const raw = schema.type;
  if (Array.isArray(raw)) {
    const nonNull = raw.find((item) => item !== "null");
    return typeof nonNull === "string" ? nonNull : undefined;
  }
  return typeof raw === "string" ? raw : undefined;
}

function mergeAllOf(schema: Record<string, unknown>): Record<string, unknown> {
  const parts = schema.allOf;
  if (!Array.isArray(parts) || parts.length === 0) return schema;
  const merged: Record<string, unknown> = { ...schema };
  delete merged.allOf;
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const part of parts) {
    if (!isRecord(part)) continue;
    const resolved = mergeAllOf(part);
    Object.assign(merged, resolved);
    if (isRecord(resolved.properties)) Object.assign(properties, resolved.properties);
    if (Array.isArray(resolved.required)) required.push(...resolved.required.map(String));
  }
  if (isRecord(schema.properties)) Object.assign(properties, schema.properties);
  if (Object.keys(properties).length > 0) merged.properties = properties;
  if (required.length > 0) merged.required = [...new Set(required)];
  return merged;
}

function pickBranch(schema: Record<string, unknown>): Record<string, unknown> {
  for (const key of ["oneOf", "anyOf"] as const) {
    const options = schema[key];
    if (Array.isArray(options) && options.length > 0 && isRecord(options[0])) {
      const rest = { ...schema };
      delete rest[key];
      return mergeAllOf({ allOf: [rest, options[0]] });
    }
  }
  return schema;
}

export function resolveSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!isRecord(schema)) return undefined;
  return pickBranch(mergeAllOf(schema));
}

function includeProperty(prop: unknown, mode: GenMode): boolean {
  if (!isRecord(prop)) return true;
  if (mode === "request" && prop.readOnly === true) return false;
  if (mode === "response" && prop.writeOnly === true) return false;
  return true;
}

function valueFitsType(type: string | undefined, value: unknown, nullable: boolean): boolean {
  if (value === null) return nullable;
  if (type === "string") return typeof value === "string";
  if (type === "integer") return typeof value === "number" && Number.isInteger(value);
  if (type === "number") return typeof value === "number";
  if (type === "boolean") return typeof value === "boolean";
  if (type === "array") return Array.isArray(value);
  if (type === "object") return isRecord(value);
  return value !== undefined;
}

function exampleFits(schema: Record<string, unknown>, example: unknown): boolean {
  const resolved = resolveSchema(schema) ?? schema;
  const type = schemaType(resolved);
  const nullable = resolved.nullable === true;
  if (Array.isArray(resolved.enum) && resolved.enum.length > 0 && !resolved.enum.includes(example)) {
    return false;
  }
  return valueFitsType(type, example, nullable);
}

function valueForName(name: string, type: string | undefined): unknown {
  const key = name.toLowerCase();
  if (key in NAME_VALUES) return NAME_VALUES[key];
  if (
    /(created|updated|deleted)_?at$/.test(key) ||
    /(created|updated|modified|deleted)_?on$/.test(key) ||
    key.endsWith("time") ||
    key.endsWith("date")
  ) {
    return FORMAT_VALUES["date-time"];
  }
  if (key === "id" || key.endsWith("id") || key.endsWith("_id")) {
    return type === "string" ? "1" : 1;
  }
  if (type === "number" || type === "integer") {
    if (/price|amount|total|cost|balance/.test(key)) return 19.99;
    if (/count|quantity|qty|size|limit|page/.test(key)) return 1;
  }
  return undefined;
}

export function schemaRequiredKeys(schema: unknown, mode: GenMode = "request"): string[] {
  const resolved = resolveSchema(schema);
  if (!resolved || !Array.isArray(resolved.required)) return [];
  const properties = isRecord(resolved.properties) ? resolved.properties : {};
  return resolved.required.map(String).filter((key) => includeProperty(properties[key], mode));
}

export function generateFromSchema(
  schema: unknown,
  seed = "imd",
  depth = 0,
  name = "",
  mode: GenMode = "response",
): unknown {
  if (schema == null || depth > 8) return null;
  if (!isRecord(schema)) return schema;

  if (Object.prototype.hasOwnProperty.call(schema, "example") && exampleFits(schema, schema.example)) {
    return schema.example;
  }
  if (Object.prototype.hasOwnProperty.call(schema, "default")) return schema.default;
  if (Object.prototype.hasOwnProperty.call(schema, "const")) return schema.const;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum[0];
  }

  const resolved = resolveSchema(schema) ?? schema;
  const type = schemaType(resolved);
  const format = typeof resolved.format === "string" ? resolved.format : undefined;

  if (type === "null") return null;

  if (type === "array" || resolved.items) {
    const items = resolved.items ?? {};
    const min = typeof resolved.minItems === "number" ? resolved.minItems : 1;
    const max = typeof resolved.maxItems === "number" ? resolved.maxItems : min;
    const count = Math.min(Math.max(min, 1), Math.min(max || 3, 3));
    if (min === 0 && max === 0) return [];
    return Array.from({ length: count }, (_, i) =>
      generateFromSchema(items, `${seed}.${i}`, depth + 1, name, mode),
    );
  }

  if (type === "object" || resolved.properties || resolved.additionalProperties || resolved.required) {
    const obj: Record<string, unknown> = {};
    const properties = isRecord(resolved.properties) ? resolved.properties : {};
    for (const [key, prop] of Object.entries(properties)) {
      if (!includeProperty(prop, mode)) continue;
      obj[key] = generateFromSchema(prop, `${seed}.${key}`, depth + 1, key, mode);
    }
    const required = Array.isArray(resolved.required) ? resolved.required.map(String) : [];
    for (const key of required) {
      if (key in obj) continue;
      if (!includeProperty(properties[key], mode)) continue;
      obj[key] = generateFromSchema(
        properties[key] ?? { type: "string" },
        `${seed}.${key}`,
        depth + 1,
        key,
        mode,
      );
    }
    return obj;
  }

  if (format && format in FORMAT_VALUES) {
    const formatted = FORMAT_VALUES[format];
    if (type === "string" || typeof formatted === "string") return formatted;
    if (type === "integer") return Math.trunc(Number(formatted));
    if (type === "number") return Number(formatted);
    return formatted;
  }

  const named = name ? valueForName(name, type) : undefined;
  if (named !== undefined) {
    if (type === "integer") return Number.parseInt(String(named), 10) || 1;
    if (type === "number") return Number(named) || 1;
    if (type === "boolean") return Boolean(named);
    if (type === "string" || type == null) return String(named);
  }

  if (type === "boolean") return true;
  if (type === "integer") {
    const min = typeof resolved.minimum === "number" ? resolved.minimum : 1;
    return Math.trunc(min);
  }
  if (type === "number") {
    const min = typeof resolved.minimum === "number" ? resolved.minimum : 1;
    return min;
  }

  if (type === "string" || type == null) {
    if (name) return name.replace(/[_-]/g, " ");
    return "string";
  }

  return null;
}

export function conformToSchema(
  schema: unknown,
  value: unknown,
  mode: GenMode = "response",
  depth = 0,
): unknown {
  const generated = generateFromSchema(schema, "imd", depth, "", mode);
  if (schema == null || !isRecord(schema)) return value ?? generated;
  const resolved = resolveSchema(schema) ?? schema;
  const type = schemaType(resolved);
  const nullable = resolved.nullable === true;

  if (type === "array" || resolved.items) {
    const itemSchema = resolved.items ?? {};
    if (!Array.isArray(value)) return generated;
    return value.map((item, index) =>
      conformToSchema(itemSchema, item, mode, depth + 1) ??
        (Array.isArray(generated) ? generated[index] : generateFromSchema(itemSchema, `${index}`, depth + 1, "", mode)),
    );
  }

  if (type === "object" || resolved.properties || resolved.required) {
    const properties = isRecord(resolved.properties) ? resolved.properties : {};
    const incoming = isRecord(value) ? value : {};
    const fallback = isRecord(generated) ? generated : {};
    const obj: Record<string, unknown> = {};
    for (const [key, prop] of Object.entries(properties)) {
      if (!includeProperty(prop, mode)) continue;
      if (key in incoming) obj[key] = conformToSchema(prop, incoming[key], mode, depth + 1);
      else if (key in fallback) obj[key] = fallback[key];
      else obj[key] = generateFromSchema(prop, key, depth + 1, key, mode);
    }
    const required = Array.isArray(resolved.required) ? resolved.required.map(String) : [];
    for (const key of required) {
      if (key in obj) continue;
      if (!includeProperty(properties[key], mode)) continue;
      obj[key] = generateFromSchema(properties[key] ?? { type: "string" }, key, depth + 1, key, mode);
    }
    return obj;
  }

  if (valueFitsType(type, value, nullable)) return value;
  return generated;
}

export function fillPath(path: string, seed: string, parameters: SpecParameter[] = []): string {
  return path.replace(/\{([^}]+)\}/g, (_, raw: string) => {
    const name = raw.split(":")[0];
    const parameter = parameters.find((item) => item.name === name && item.in === "path");
    const value = generateFromSchema(
      parameter?.schema ?? { type: "string" },
      `${seed}.${name}`,
      0,
      name,
      "request",
    );
    return encodeURIComponent(String(value));
  });
}

export function pickPreferredResponse(responses: { status: number | "default" }[]): number {
  const numeric = responses
    .map((item) => item.status)
    .filter((status): status is number => typeof status === "number");
  const ranked = [200, 201, 202, 204, 203, 206];
  for (const status of ranked) {
    if (numeric.includes(status)) return status;
  }
  const twoxx = numeric.filter((status) => status >= 200 && status < 300).sort((a, b) => a - b);
  if (twoxx.length > 0) return twoxx[0];
  if (numeric.includes(400)) return 400;
  if (numeric.length > 0) return numeric[0];
  return 200;
}
