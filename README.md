# shopify-auth

One-command helper for obtaining a Shopify **offline access token** for a custom / Partner Dashboard app — without Shopify CLI, Remix, or any embedded-app framework.

Built primarily as a **teaching aid** for ERP integrators who need to integrate with Shopify Admin APIs but get stuck on the OAuth handshake. The success page walks through every HTTP call the flow made, with the real values from the run.

## What it does

1. Spawns a small HTTP server on `localhost:3000`.
2. Opens its own **Cloudflare quick tunnel** (`*.trycloudflare.com`) — no manual `cloudflared` install, no ngrok, no DNS config.
3. Prints the callback URL and waits for you to add it to your Shopify app's *Allowed redirection URLs* in the Partner Dashboard.
4. Drives the OAuth 2.0 authorization-code flow and exchanges the `code` for an **offline access token**.
5. Renders a step-by-step page (and prints the token to the terminal) showing:
   - The exact `/admin/oauth/authorize` URL with every query parameter explained.
   - The callback URL Shopify sent back, with all 6 query params in a table.
   - The four server-side validations performed on the callback (shop regex, state, HMAC, timestamp).
   - The full `POST /admin/oauth/access_token` request and response (secret redacted).
   - Sample REST and GraphQL Admin API calls using the new token.

## Requirements

- Node.js ≥ 20.6 (uses the native `--env-file` flag).
- A Shopify app in the Partner Dashboard with a known API key and secret.

## Setup

```bash
git clone https://github.com/peanut-butter-co/shopify-auth.git
cd shopify-auth
npm install
cp .env.example .env
# fill SHOPIFY_API_KEY, SHOPIFY_API_SECRET, SHOPIFY_SCOPES (and optionally SHOPIFY_SHOP)
```

`.env` keys:

| Key | Required | Description |
|---|---|---|
| `SHOPIFY_API_KEY` | yes | Client ID from the Partner Dashboard. |
| `SHOPIFY_API_SECRET` | yes | Client secret. |
| `SHOPIFY_SCOPES` | yes | Comma-separated Admin API scopes, e.g. `read_orders,write_products`. |
| `SHOPIFY_SHOP` | no | Dev store domain (e.g. `acme.myshopify.com`). If set, the runtime prompt is skipped. |
| `SHOPIFY_TOKEN` | no | Used only by `test-api.js` to verify a token works. Filled in by you after the flow completes. |

## Run

```bash
npm start
```

You'll see:

```
────────────────────────────────────────────────────────────
  Tunnel ready:  https://<random>.trycloudflare.com
  Callback URL:  https://<random>.trycloudflare.com/callback

  1) In the Shopify Partner Dashboard, open your app's
     Configuration → URLs → Allowed redirection URLs and add:
       https://<random>.trycloudflare.com/callback
  2) Press Enter when done…
────────────────────────────────────────────────────────────
```

1. Copy the **Callback URL** into your app's *Configuration → URLs → Allowed redirection URLs* in the Partner Dashboard. Save.
2. Press Enter in the terminal.
3. Confirm the shop domain (skipped if `SHOPIFY_SHOP` is set).
4. Open the printed install URL in a browser → approve the install.
5. The browser lands on `/callback` with the step-by-step explainer and the token. The same token is also printed to the terminal.

`Ctrl-C` stops the tunnel and server cleanly.

## Verifying the token

```bash
# put the token you got into .env as SHOPIFY_TOKEN, then:
node --env-file=.env test-api.js
```

This issues a small GraphQL query against the Admin API and prints the response.

## How it works — short version

The OAuth 2.0 authorization-code flow for a Shopify app is just three HTTP calls:

```
1. Browser  →  GET  https://{shop}/admin/oauth/authorize?client_id=…&scope=…&redirect_uri=…&state=…
2. Browser  ←  302  Location: {redirect_uri}?code=…&hmac=…&shop=…&state=…&timestamp=…
3. Server   →  POST https://{shop}/admin/oauth/access_token
               body: client_id, client_secret, code
            ←  200  { "access_token": "shpat_…", "scope": "…" }
```

Plus four server-side validations on step 2 (shop regex, state cookie match, HMAC-SHA256 over the sorted URL-encoded params keyed by `client_secret`, and a 90-second timestamp window). That's it — no SDK required.

## Security notes

- HMAC validated with the canonical `@shopify/shopify-api` algorithm: sorted query, URL-encoded via `URLSearchParams`, HMAC-SHA256 with the client secret, timing-safe compare.
- 90-second `timestamp` freshness window.
- `state` carried in an `HttpOnly; Secure; SameSite=Lax` cookie, timing-safe-compared on return.
- Shop domain regex enforced on both entry and callback to prevent open-redirect / HMAC-oracle attacks.
- `client_secret` redacted in the rendered success page (real value only ever sent server-to-server).
- `.env` is git-ignored.

## License

MIT
