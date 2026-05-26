import http from "node:http";
import fs from "node:fs";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { bin, install, Tunnel } from "cloudflared";
import { createHandler, setHost, SHOP_REGEX } from "./oauth.js";

const PORT = 3000;

for (const k of ["SHOPIFY_API_KEY", "SHOPIFY_API_SECRET", "SHOPIFY_SCOPES"]) {
  if (!process.env[k]) {
    console.error(`Missing env var ${k}. Did you create .env from .env.example?`);
    process.exit(1);
  }
}

if (!fs.existsSync(bin)) {
  console.log("Downloading cloudflared binary (first run only)…");
  await install(bin);
}

const server = http.createServer(createHandler());
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
console.log(`Local server on http://127.0.0.1:${PORT}`);

console.log("Starting Cloudflare quick tunnel…");
const tunnel = Tunnel.quick(`http://localhost:${PORT}`);

const host = await new Promise((resolve, reject) => {
  tunnel.once("url", resolve);
  tunnel.once("error", reject);
  setTimeout(() => reject(new Error("Tunnel did not produce a URL in 30s")), 30_000);
});
await new Promise((resolve) => tunnel.once("connected", resolve));
setHost(host);

const bar = "─".repeat(60);
console.log(`\n${bar}`);
console.log(`  Tunnel ready:  ${host}`);
console.log(`  Callback URL:  ${host}/callback`);
console.log("");
console.log("  1) In the Shopify Partner Dashboard, open your app's");
console.log("     Configuration → URLs → Allowed redirection URLs and add:");
console.log(`        ${host}/callback`);
console.log("  2) Press Enter when done…");
console.log(`${bar}\n`);

const shutdown = async (code = 0) => {
  try { tunnel.stop(); } catch {}
  try { server.close(); } catch {}
  process.exit(code);
};
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

const rl = readline.createInterface({ input: stdin, output: stdout });
await rl.question("");

let shop = (process.env.SHOPIFY_SHOP || "").toLowerCase().trim();
if (shop && !SHOP_REGEX.test(shop)) {
  console.log(`  ✗ SHOPIFY_SHOP="${shop}" is invalid, falling back to prompt.`);
  shop = "";
}
while (!SHOP_REGEX.test(shop)) {
  const answer = await rl.question("Dev store domain (e.g. acme.myshopify.com): ");
  shop = answer.toLowerCase().trim();
  if (!SHOP_REGEX.test(shop)) {
    console.log("  ✗ Invalid. Expected something like acme.myshopify.com");
  }
}
rl.close();

const installUrl = `${host}/?shop=${encodeURIComponent(shop)}`;
console.log(`\nOpen this URL in your browser to start the install:`);
console.log(`  ${installUrl}\n`);
console.log("Waiting for callback… (Ctrl-C to quit)");
