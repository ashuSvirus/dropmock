export const HTTP_METHODS = [
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

export interface SpecParameter {
  name: string;
  in: "path" | "query" | "header" | "cookie";
  required: boolean;
  schema?: unknown;
}

export interface SpecRequestBody {
  required: boolean;
  contentType: string;
  schema?: unknown;
  example?: unknown;
}

export interface SpecResponse {
  status: number | "default";
  contentType: string | null;
  schema?: unknown;
  example?: unknown;
}

export interface MockOperation {
  method: HttpMethod;
  openapiPath: string;
  fullPath: string;
  operationId?: string;
  summary?: string;
  tags: string[];
  parameters: SpecParameter[];
  requestBody?: SpecRequestBody;
  responses: SpecResponse[];
  examplePath: string;
  exampleBody?: unknown;
}

export interface ParsedSpec {
  title: string;
  version: string;
  prefix: string;
  operations: MockOperation[];
}

export interface CollectionState {
  touched: boolean;
  items: Map<string, Record<string, unknown>>;
  seq: number;
}

export interface TrafficEntry {
  id: number;
  at: string;
  method: string;
  path: string;
  requestBody?: unknown;
  status: number;
  responseBody: unknown;
}

export interface MockInstance {
  id: string;
  createdAt: string;
  raw: string;
  parsed: ParsedSpec;
  resources: Map<string, CollectionState>;
  traffic: TrafficEntry[];
  trafficSeq: number;
}
