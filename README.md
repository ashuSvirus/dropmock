# dropmock

Drop an OpenAPI spec, get a live mock server. Spec and data stay on your machine.

OpenAPI 3 and Swagger 2, YAML or JSON.

![dropmock live — traffic tape and operations for the Petstore sample](docs/images/live.png)

![dropmock intake — drop or paste a spec](docs/images/intake.png)

## Run

Docker:

```bash
docker compose up --build
```

Or without Docker, Node 20+:

```bash
npm install
npm start
```

Open [http://localhost:4310](http://localhost:4310). Health is at `/api/health`.

`PORT` and `HOST` are the only env vars. Defaults are `4310` and `0.0.0.0`.

## Use

Drop or paste a spec in the UI. dropmock stands up a mock at `/m/<id>` and shows live request/response traffic plus the operations from the spec.

A sample OpenAPI 3 spec lives at [`public/examples/petstore.yaml`](public/examples/petstore.yaml). CORS is `*`. State is in memory and dies with the process.

## Examples

Create a mock from the sample spec:

```bash
curl -s http://localhost:4310/api/mocks \
  -H 'content-type: application/json' \
  --data-binary @public/examples/petstore.yaml
```

Response shape:

```json
{
  "id": "a1b2c3d4",
  "title": "Petstore",
  "version": "1.0.0",
  "baseUrl": "http://localhost:4310/m/a1b2c3d4",
  "operations": [ ... ]
}
```

Call the mock (replace `BASE` with the `baseUrl` from above):

```bash
# List pets (schema-generated page)
curl -s "$BASE/v1/pets"

# Get one pet
curl -s "$BASE/v1/pets/99"

# Create a pet (kept in memory for later GETs)
curl -s "$BASE/v1/pets" \
  -H 'content-type: application/json' \
  -d '{"name":"Nemo","tag":"fish"}'

# Replace, patch, delete
curl -s "$BASE/v1/pets/99" -X PUT \
  -H 'content-type: application/json' \
  -d '{"name":"Marlin","tag":"fish","status":"pending"}'
curl -s "$BASE/v1/pets/99" -X PATCH \
  -H 'content-type: application/json' \
  -d '{"name":"Dory"}'
curl -s -o /dev/null -w '%{http_code}\n' "$BASE/v1/pets/99" -X DELETE
```

Watch traffic for that mock:

```bash
curl -s "http://localhost:4310/api/mocks/$ID/traffic"
```

Or paste a tiny inline spec:

```bash
curl -s http://localhost:4310/api/mocks \
  -H 'content-type: application/json' \
  -d '{
    "openapi": "3.0.3",
    "info": { "title": "Hello", "version": "1.0.0" },
    "paths": {
      "/hello": {
        "get": {
          "responses": {
            "200": {
              "description": "ok",
              "content": {
                "application/json": {
                  "schema": {
                    "type": "object",
                    "properties": { "message": { "type": "string", "example": "hi" } }
                  }
                }
              }
            }
          }
        }
      }
    }
  }'
```

## What it does

- Builds responses from the spec: `example`, then `enum` / `format`, then field-name heuristics
- Keeps request and response bodies on the schema (`readOnly` / `writeOnly` included)
- Infers in-memory CRUD from collection paths vs `{id}` paths
- Prefers static paths over parameterized ones when both match
- Fills path params from spec examples when it generates sample calls

## License

[MIT](LICENSE)
