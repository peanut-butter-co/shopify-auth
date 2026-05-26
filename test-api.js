import { SHOP_REGEX } from "./oauth.js";

const shop = (process.env.SHOPIFY_SHOP || "").toLowerCase().trim();
const token = process.env.SHOPIFY_TOKEN;

if (!SHOP_REGEX.test(shop)) {
  console.error("SHOPIFY_SHOP missing or invalid in .env");
  process.exit(1);
}
if (!token) {
  console.error("SHOPIFY_TOKEN missing in .env");
  process.exit(1);
}

const API_VERSION = "2025-01";
const endpoint = `https://${shop}/admin/api/${API_VERSION}/graphql.json`;

const query = `
  query {
    shop {
      name
      myshopifyDomain
      primaryDomain { url }
      plan { displayName }
      currencyCode
    }
    products(first: 3) {
      edges { node { id title status } }
    }
  }
`;

console.log(`POST ${endpoint}`);
const t0 = Date.now();
const res = await fetch(endpoint, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Shopify-Access-Token": token,
    Accept: "application/json",
  },
  body: JSON.stringify({ query }),
});
const ms = Date.now() - t0;

console.log(`→ ${res.status} ${res.statusText}  (${ms}ms)`);
const text = await res.text();
try {
  const json = JSON.parse(text);
  console.log(JSON.stringify(json, null, 2));
  if (json.errors) process.exit(2);
  if (json.data?.shop) {
    console.log(`\n✓ Token works — connected to "${json.data.shop.name}" (${json.data.shop.myshopifyDomain})`);
  }
} catch {
  console.log(text);
  process.exit(2);
}
