import assert from "node:assert/strict";
import { test } from "node:test";
import { conformToSchema, fillPath, generateFromSchema, pickPreferredResponse } from "./generate.ts";

test("uses schema examples first", () => {
  assert.equal(generateFromSchema({ type: "string", example: "Scout" }), "Scout");
});

test("fills objects from property names and formats", () => {
  const value = generateFromSchema({
    type: "object",
    properties: {
      id: { type: "string", format: "uuid" },
      email: { type: "string", format: "email" },
      createdAt: { type: "string", format: "date-time" },
      status: { type: "string", enum: ["available", "sold"] },
    },
  });
  assert.deepEqual(value, {
    id: "3d8f1c2a-9b70-4e1d-8c4a-1a2b3c4d5e6f",
    email: "ada@example.com",
    createdAt: "2026-01-15T09:30:00.000Z",
    status: "available",
  });
});

test("merges allOf and picks the first oneOf", () => {
  const value = generateFromSchema({
    allOf: [
      { type: "object", properties: { name: { type: "string" } } },
      {
        oneOf: [
          { type: "object", properties: { tag: { type: "string", example: "dog" } } },
          { type: "object", properties: { tag: { type: "string", example: "cat" } } },
        ],
      },
    ],
  });
  assert.deepEqual(value, { name: "Ada Lovelace", tag: "dog" });
});

test("fills path parameters from names", () => {
  assert.equal(fillPath("/pets/{petId}", "get:/pets/{petId}"), "/pets/1");
});

test("fills path parameters from spec examples", () => {
  assert.equal(
    fillPath("/pets/{petId}", "get", [
      {
        name: "petId",
        in: "path",
        required: true,
        schema: { type: "string", example: "pet-123" },
      },
    ]),
    "/pets/pet-123",
  );
});

test("ignores examples that do not match the schema type", () => {
  assert.equal(
    generateFromSchema({ type: "string", enum: ["Expedited", "Standard"], example: { enum: ["Expedited"] } }),
    "Expedited",
  );
});

test("omits readOnly fields from request bodies", () => {
  const value = generateFromSchema(
    {
      type: "object",
      properties: {
        name: { type: "string", example: "Scout" },
        createdOn: { type: "string", format: "date-time", readOnly: true, example: "2020-01-02T03:04:05.000Z" },
      },
    },
    "imd",
    0,
    "",
    "request",
  );
  assert.deepEqual(value, { name: "Scout" });
});

test("conforms values to the response schema", () => {
  const value = conformToSchema(
    {
      type: "object",
      required: ["id", "name", "createdOn"],
      properties: {
        id: { type: "string", example: "abc" },
        name: { type: "string", example: "Archive" },
        createdOn: { type: "string", format: "date-time", example: "2020-01-02T03:04:05.000Z" },
        parent: { type: "string", writeOnly: true },
      },
    },
    { name: "Nemo", parent: "root", extra: true },
    "response",
  );
  assert.deepEqual(value, {
    id: "abc",
    name: "Nemo",
    createdOn: "2020-01-02T03:04:05.000Z",
  });
});

test("fills required fields that are missing from properties", () => {
  const value = generateFromSchema({
    type: "object",
    required: ["itemId", "tier"],
    properties: {
      tier: { type: "string", example: "Standard" },
    },
  }) as Record<string, unknown>;
  assert.equal(value.tier, "Standard");
  assert.equal(value.itemId, "1");
});

test("prefers 200 then other success codes", () => {
  assert.equal(pickPreferredResponse([{ status: 404 }, { status: 201 }, { status: 200 }]), 200);
  assert.equal(pickPreferredResponse([{ status: 204 }, { status: 400 }]), 204);
});
