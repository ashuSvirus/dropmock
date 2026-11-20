import { serve } from "@hono/node-server";
import { app } from "./app.ts";

const port = Number.parseInt(process.env.PORT ?? "4310", 10);
const hostname = process.env.HOST ?? "0.0.0.0";

serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`dropmock ready on http://${info.address}:${info.port}`);
});
