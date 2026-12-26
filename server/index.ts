import { createApp } from "./app.js";
import { assertRuntimeConfig } from "./config.js";

const port = Number(process.env.PORT ?? 3001);
// This machine only, unless HOST says otherwise.
const host = process.env.HOST || "127.0.0.1";
assertRuntimeConfig();
const app = createApp();

app.listen(port, host, () => {
  console.log(`Phuket Smart Bus running on ${host}:${port}`);
});
