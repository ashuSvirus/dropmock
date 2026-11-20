import assert from "node:assert/strict";
import { test } from "node:test";
import { matchOperation } from "./match.ts";
import type { MockOperation } from "./types.ts";

function op(method: MockOperation["method"], fullPath: string): MockOperation {
  return {
    method,
    openapiPath: fullPath,
    fullPath,
    tags: [],
    parameters: [],
    responses: [],
    examplePath: fullPath,
  };
}

test("matches parameterized paths and extracts params", () => {
  const found = matchOperation(
    [op("get", "/v1/pets/{petId}")],
    "GET",
    "/v1/pets/42",
  );
  assert.ok(found);
  assert.equal(found.params.petId, "42");
});

test("does not match the wrong method", () => {
  assert.equal(matchOperation([op("get", "/v1/pets")], "POST", "/v1/pets"), null);
});

test("static paths win over parameterized paths", () => {
  const found = matchOperation(
    [op("post", "/pets/{petId}"), op("post", "/pets/search")],
    "POST",
    "/pets/search",
  );
  assert.ok(found);
  assert.equal(found.operation.fullPath, "/pets/search");
});
