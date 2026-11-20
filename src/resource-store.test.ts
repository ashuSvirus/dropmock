import assert from "node:assert/strict";
import { test } from "node:test";
import { inferIdField, resourceLocation, wrapCollection } from "./resource-store.ts";

test("splits collection and item from OpenAPI paths", () => {
  assert.deepEqual(resourceLocation("/v1/pets/{petId}", { petId: "99" }), {
    collection: "/v1/pets",
    itemId: "99",
    idParam: "petId",
  });
  assert.deepEqual(resourceLocation("/v1/pets", {}), {
    collection: "/v1/pets",
    itemId: undefined,
    idParam: undefined,
  });
  assert.deepEqual(resourceLocation("/v1/pets/{petId}/toys/{toyId}", { petId: "5", toyId: "3" }), {
    collection: "/v1/pets/5/toys",
    itemId: "3",
    idParam: "toyId",
  });
});

test("prefers id on the schema over the path parameter name", () => {
  assert.equal(
    inferIdField(
      { type: "object", properties: { id: { type: "string" }, name: { type: "string" } } },
      "petId",
    ),
    "id",
  );
});

test("places stored records into the list wrapper from the spec", () => {
  const wrapped = wrapCollection(
    {
      type: "object",
      properties: {
        items: { type: "array" },
        total: { type: "integer" },
      },
    },
    [{ id: "1", name: "Nemo" }],
  );
  assert.deepEqual(wrapped, { items: [{ id: "1", name: "Nemo" }], total: 1 });
});
