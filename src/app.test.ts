import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { app } from "./app.ts";

const petstore = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../public/examples/petstore.yaml"),
  "utf8",
);

test("creates a mock from an OpenAPI spec and serves schema-faithful responses", async () => {
  const created = await app.request("http://localhost/api/mocks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ spec: petstore }),
  });
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.title, "Petstore");
  assert.match(body.baseUrl, /\/m\/[a-f0-9]+$/);
  assert.equal(body.operations.length, 6);

  const list = await app.request(`${body.baseUrl}/v1/pets`);
  assert.equal(list.status, 200);
  const page = await list.json();
  assert.ok(Array.isArray(page.items));
  assert.equal(typeof page.items[0].id, "string");
  assert.equal(page.items[0].name, "Scout");

  const one = await app.request(`${body.baseUrl}/v1/pets/99`);
  assert.equal(one.status, 200);
  assert.deepEqual(await one.json(), {
    id: "99",
    name: "Scout",
    tag: "dog",
    status: "available",
    createdAt: "2026-01-15T09:30:00.000Z",
  });

  const createdPet = await app.request(`${body.baseUrl}/v1/pets`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Nemo" }),
  });
  assert.equal(createdPet.status, 201);
  const pet = await createdPet.json();
  assert.equal(pet.name, "Nemo");
  assert.match(String(pet.id), /^[0-9a-f-]{36}$/i);

  const missingField = await app.request(`${body.baseUrl}/v1/pets`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tag: "cat" }),
  });
  assert.equal(missingField.status, 400);

  const gone = await app.request(`${body.baseUrl}/v1/pets/99`, { method: "DELETE" });
  assert.equal(gone.status, 204);

  const cors = await app.request(`${body.baseUrl}/v1/pets`, { method: "OPTIONS" });
  assert.equal(cors.status, 204);
  assert.equal(cors.headers.get("access-control-allow-origin"), "*");
});

test("keeps creates, updates, and deletes in memory", async () => {
  const created = await app.request("http://localhost/api/mocks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ spec: petstore }),
  });
  const { baseUrl } = await created.json();

  const posted = await app.request(`${baseUrl}/v1/pets`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Nemo", tag: "fish" }),
  });
  assert.equal(posted.status, 201);
  const pet = await posted.json();
  assert.equal(pet.name, "Nemo");
  assert.equal(pet.tag, "fish");
  assert.match(String(pet.id), /^[0-9a-f-]{36}$/i);

  const list = await app.request(`${baseUrl}/v1/pets`);
  assert.equal(list.status, 200);
  const page = await list.json();
  assert.deepEqual(
    page.items.map((item: { name: string }) => item.name),
    ["Nemo"],
  );

  const got = await app.request(`${baseUrl}/v1/pets/${pet.id}`);
  assert.equal(got.status, 200);
  assert.equal((await got.json()).name, "Nemo");

  const patched = await app.request(`${baseUrl}/v1/pets/${pet.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Dory" }),
  });
  assert.equal(patched.status, 200);
  const afterPatch = await patched.json();
  assert.equal(afterPatch.name, "Dory");
  assert.equal(afterPatch.tag, "fish");

  const replaced = await app.request(`${baseUrl}/v1/pets/${pet.id}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Marlin", tag: "fish", status: "pending" }),
  });
  assert.equal(replaced.status, 200);
  const afterPut = await replaced.json();
  assert.equal(afterPut.name, "Marlin");
  assert.equal(afterPut.status, "pending");

  const missing = await app.request(`${baseUrl}/v1/pets/does-not-exist`);
  assert.equal(missing.status, 404);

  const gone = await app.request(`${baseUrl}/v1/pets/${pet.id}`, { method: "DELETE" });
  assert.equal(gone.status, 204);

  const afterDelete = await app.request(`${baseUrl}/v1/pets/${pet.id}`);
  assert.equal(afterDelete.status, 404);

  const empty = await app.request(`${baseUrl}/v1/pets`);
  assert.deepEqual((await empty.json()).items, []);
});

test("records incoming mock requests and generated responses", async () => {
  const created = await app.request("http://localhost/api/mocks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ spec: petstore }),
  });
  const mock = await created.json();

  await app.request(`${mock.baseUrl}/v1/pets`, { method: "OPTIONS" });
  await app.request(`${mock.baseUrl}/v1/pets`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Nemo" }),
  });

  const traffic = await app.request(`http://localhost/api/mocks/${mock.id}/traffic`);
  assert.equal(traffic.status, 200);
  const { entries, status } = await traffic.json();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].method, "POST");
  assert.equal(entries[0].path, "/v1/pets");
  assert.equal(entries[0].requestBody.name, "Nemo");
  assert.equal(entries[0].status, 201);
  assert.equal(entries[0].responseBody.name, "Nemo");
  assert.equal(status.live, true);
  assert.equal(status.requests, 1);
  assert.equal(status.last.method, "POST");

  const incremental = await app.request(
    `http://localhost/api/mocks/${mock.id}/traffic?after=${entries[0].id}`,
  );
  assert.deepEqual((await incremental.json()).entries, []);
});

test("reports process health", async () => {
  const response = await app.request("http://localhost/api/health");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.status, "live");
});

test("rejects a payload that is not an OpenAPI spec", async () => {
  const response = await app.request("http://localhost/api/mocks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ spec: "just a string" }),
  });
  assert.equal(response.status, 400);
});
