# imd

Instant mock from definition. Paste an OpenAPI spec, get a live mock server. Nothing else to set.

OpenAPI 3 and Swagger 2, YAML or JSON.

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

Drop or paste a spec in the UI. imd stands up a mock at `/m/<id>` and shows live request/response traffic plus the operations from the spec.

From the terminal:

```bash
curl -s http://localhost:4310/api/mocks \
  -H 'content-type: application/json' \
  --data-binary @public/examples/petstore.yaml
```

Call the `baseUrl` it returns. CORS is `*`. State is in memory and dies with the process.

## What it does

- Builds responses from the spec: `example`, then `enum` / `format`, then field-name heuristics
- Keeps request and response bodies on the schema (`readOnly` / `writeOnly` included)
- Infers in-memory CRUD from collection paths vs `{id}` paths
- Prefers static paths over parameterized ones when both match
- Fills path params from spec examples when it generates sample calls

## License

[MIT](LICENSE)
