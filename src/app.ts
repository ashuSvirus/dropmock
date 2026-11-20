import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import { handleMockRequest } from "./mock-handler.ts";
import { parseSpec } from "./parse-spec.ts";
import { createMock, getMock, recordTraffic } from "./store.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const startedAt = new Date().toISOString();

export const app = new Hono();

app.get("/api/health", (c) =>
  c.json({
    ok: true,
    status: "live",
    startedAt,
    now: new Date().toISOString(),
  }),
);

app.post("/api/mocks", async (c) => {
  const contentType = c.req.header("content-type") ?? "";
  let specText = "";
  if (contentType.includes("application/json")) {
    const json = await c.req.json().catch(() => null);
    if (json && typeof json === "object" && typeof (json as { spec?: unknown }).spec === "string") {
      specText = (json as { spec: string }).spec;
    } else {
      specText = JSON.stringify(json);
    }
  } else {
    specText = await c.req.text();
  }

  try {
    const parsed = await parseSpec(specText);
    const mock = createMock(specText, parsed);
    const origin = new URL(c.req.url).origin;
    return c.json(
      {
        id: mock.id,
        title: parsed.title,
        version: parsed.version,
        baseUrl: `${origin}/m/${mock.id}`,
        operations: parsed.operations.map((operation) => ({
          method: operation.method,
          path: operation.fullPath,
          summary: operation.summary,
          status:
            operation.responses.find((item) => typeof item.status === "number" && item.status < 300)
              ?.status ??
            operation.responses[0]?.status ??
            200,
          examplePath: operation.examplePath,
          exampleBody: operation.exampleBody,
          requestBody: operation.requestBody
            ? {
                required: operation.requestBody.required,
                contentType: operation.requestBody.contentType,
              }
            : undefined,
        })),
      },
      201,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not parse spec.";
    return c.json({ error: message }, 400);
  }
});

app.get("/api/mocks/:id", (c) => {
  const mock = getMock(c.req.param("id"));
  if (!mock) return c.json({ error: "Unknown mock." }, 404);
  return c.json({
    id: mock.id,
    title: mock.parsed.title,
    version: mock.parsed.version,
    operations: mock.parsed.operations.map((operation) => ({
      method: operation.method,
      path: operation.fullPath,
      summary: operation.summary,
    })),
  });
});

app.get("/api/mocks/:id/traffic", (c) => {
  const mock = getMock(c.req.param("id"));
  if (!mock) return c.json({ error: "Unknown mock." }, 404);
  const after = Number.parseInt(c.req.query("after") ?? "0", 10) || 0;
  const entries = mock.traffic.filter((entry) => entry.id > after);
  const last = mock.traffic.at(-1);
  return c.json({
    entries,
    status: {
      live: true,
      title: mock.parsed.title,
      operations: mock.parsed.operations.length,
      requests: mock.trafficSeq,
      last: last
        ? { method: last.method, path: last.path, status: last.status, at: last.at }
        : null,
    },
  });
});

async function mockRoute(c: { req: { url: string; raw: Request; param(key: string): string } }) {
  const id = c.req.param("id");
  const mock = getMock(id);
  if (!mock) {
    return new Response(JSON.stringify({ error: "Unknown mock." }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  }
  const url = new URL(c.req.url);
  const prefix = `/m/${id}`;
  let pathname = url.pathname.slice(prefix.length);
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  if (pathname.length > 1 && pathname.endsWith("/")) pathname = pathname.slice(0, -1);
  const cloned = c.req.raw.clone();
  const result = await handleMockRequest(mock, c.req.raw, pathname);
  if (c.req.raw.method.toUpperCase() !== "OPTIONS") {
    let requestBody: unknown;
    const rawBody = await cloned.text();
    if (rawBody.trim()) {
      try {
        requestBody = JSON.parse(rawBody);
      } catch {
        requestBody = rawBody;
      }
    }
    recordTraffic(mock, {
      method: c.req.raw.method.toUpperCase(),
      path: pathname + url.search,
      requestBody,
      status: result.status,
      responseBody: result.body,
    });
  }
  const empty = result.status === 204 || result.status === 205 || result.status === 304 || result.body === null;
  const body = empty
    ? null
    : result.headers["content-type"]?.includes("json")
      ? JSON.stringify(result.body)
      : String(result.body);
  const headers = { ...result.headers };
  if (empty) delete headers["content-type"];
  return new Response(body, { status: result.status, headers });
}

app.all("/m/:id", mockRoute);
app.all("/m/:id/", mockRoute);
app.all("/m/:id/*", mockRoute);

app.get("/", () => {
  const html = readFileSync(join(root, "public/index.html"), "utf8");
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
});

app.use("/*", serveStatic({ root: "./public" }));
