import { buildApp } from "./app.js";

const port = Number(process.env.PORT ?? 8080);
const app = buildApp();

app.listen({ port, host: "127.0.0.1" }).then(() => {
  console.log(`TinyScope server listening on http://127.0.0.1:${port}`);
});
