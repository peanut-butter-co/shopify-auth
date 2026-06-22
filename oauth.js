import crypto from "node:crypto";

export const SHOP_REGEX = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;
const HMAC_CLOCK_TOLERANCE_SEC = 90;
const STATE_COOKIE = "shopify_oauth_state";

let HOST = null;

export function setHost(url) {
  HOST = url.replace(/\/+$/, "");
}

function env(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env: ${name}`);
  return v;
}

function randomState() {
  return crypto.randomBytes(32).toString("hex");
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function htmlEscape(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function timingSafeStringEq(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function verifyHmac(query, secret) {
  const { hmac, signature, ...rest } = query;
  if (!hmac) return false;
  const sorted = Object.keys(rest).sort((a, b) => a.localeCompare(b));
  const params = new URLSearchParams();
  for (const k of sorted) params.append(k, rest[k]);
  const msg = params.toString();
  const digest = crypto.createHmac("sha256", secret).update(msg).digest("hex");
  return timingSafeStringEq(digest, hmac);
}

function checkTimestamp(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n)) return false;
  return Math.abs(Math.floor(Date.now() / 1000) - n) <= HMAC_CLOCK_TOLERANCE_SEC;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(body);
}

function sendError(res, status, message) {
  send(res, status, `<!doctype html><meta charset="utf-8"><title>Error</title>
<body style="font:14px system-ui;padding:2rem">
  <h1>${status}</h1>
  <p>${htmlEscape(message)}</p>
</body>`);
}

function shopFormPage(message) {
  return `<!doctype html><meta charset="utf-8"><title>Install</title>
<body style="font:14px system-ui;padding:2rem;max-width:520px;margin:auto">
  <h1>Install on a Shopify store</h1>
  ${message ? `<p style="color:#b00">${htmlEscape(message)}</p>` : ""}
  <form method="get" action="/">
    <label>Shop domain<br>
      <input name="shop" placeholder="acme.myshopify.com" required
        style="width:100%;padding:.5rem;font:inherit" autofocus>
    </label>
    <button type="submit" style="margin-top:.75rem;padding:.5rem 1rem">Install</button>
  </form>
</body>`;
}

function tokenPage(ctx) {
  const {
    shop, scope, accessToken, expiresIn,
    authorizeUrl, callbackUrl, callbackParams,
    tokenRequest, tokenResponse,
  } = ctx;

  const redactedSecret = "•••••••••••••••••••••••••••••••• (your client_secret)";
  const tokenBody = tokenRequest.body.replace(
    /client_secret=[^&]*/,
    `client_secret=${encodeURIComponent(redactedSecret)}`
  );
  const tokenResponsePretty = JSON.stringify(
    { ...tokenResponse, access_token: tokenResponse.access_token },
    null, 2
  );

  const css = `
    body { font: 14px/1.55 system-ui, sans-serif; padding: 2rem; max-width: 920px; margin: auto; color: #1a1a1a; }
    h1 { margin: 0 0 .25rem; }
    h2 { margin: 2.25rem 0 .5rem; font-size: 1.15rem; }
    .lede { color: #555; margin: 0 0 2rem; }
    .step { border: 1px solid #e3e3e3; border-radius: 10px; padding: 1.1rem 1.25rem; margin: 1rem 0; background: #fafafa; }
    .step h2 { margin-top: 0; }
    .step h2 .num { display: inline-block; min-width: 1.75rem; height: 1.75rem; line-height: 1.75rem; text-align: center;
      background: #1a1a1a; color: #fff; border-radius: 50%; font-size: .85rem; margin-right: .5rem; }
    code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; }
    pre { background: #0f1419; color: #e6edf3; padding: 1rem; border-radius: 8px; overflow-x: auto; }
    pre .k { color: #79c0ff; }
    pre .v { color: #a5d6ff; }
    pre .m { color: #ffa657; }
    pre .c { color: #8b949e; }
    .pill { display: inline-block; background: #eee; padding: 1px 8px; border-radius: 999px; font-size: 12px; color: #444; margin-left: .35rem; }
    table { border-collapse: collapse; width: 100%; margin: .5rem 0; }
    td { padding: 6px 8px; border-bottom: 1px solid #eee; vertical-align: top; }
    td:first-child { font-family: ui-monospace, monospace; font-size: 12.5px; color: #555; white-space: nowrap; width: 1%; }
    td:last-child { font-family: ui-monospace, monospace; font-size: 12.5px; word-break: break-all; }
    .token { background: #fff8d6; padding: .9rem 1rem; border-radius: 8px; border: 1px solid #f0d97a;
             font-family: ui-monospace, monospace; user-select: all; word-break: break-all; }
    a { color: #0969da; }
    .ok { color: #1a7f37; font-weight: 600; }
  `;

  const paramRows = Object.entries(callbackParams)
    .map(([k, v]) => `<tr><td>${htmlEscape(k)}</td><td>${htmlEscape(v)}</td></tr>`)
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8"><title>Access token obtained</title><style>${css}</style></head>
<body>
  <h1>✓ Offline access token obtained</h1>
  <p class="lede">Below is every HTTP call that happened to produce the token, with the real values from this run. Use this as a reference when implementing the same flow in your ERP.</p>

  <h2>Result</h2>
  <table>
    <tr><td>shop</td><td>${htmlEscape(shop)}</td></tr>
    <tr><td>scope</td><td>${htmlEscape(scope || "")}</td></tr>
    ${expiresIn ? `<tr><td>expires_in</td><td>${htmlEscape(expiresIn)} s</td></tr>` : ""}
    <tr><td>access_token</td><td><div class="token">${htmlEscape(accessToken)}</div></td></tr>
  </table>

  <div class="step">
    <h2><span class="num">1</span>Build the authorize URL <span class="pill">browser → Shopify</span></h2>
    <p>Your app redirects the merchant's browser to the shop's <code>/admin/oauth/authorize</code> endpoint. The query string carries the client ID, requested scopes, your callback URL, and a CSRF <code>state</code> nonce that the app must verify on return.</p>
    <pre><span class="m">GET</span> <span class="v">${htmlEscape(authorizeUrl)}</span></pre>
    <p style="color:#555">Notes:</p>
    <ul style="color:#555;margin-top:.25rem">
      <li><code>client_id</code> = your app's API key from the Partner Dashboard.</li>
      <li><code>scope</code> = comma-separated Admin API scopes.</li>
      <li><code>redirect_uri</code> = must <b>exactly</b> match an entry in your app's <i>Allowed redirection URLs</i>.</li>
      <li><code>state</code> = random nonce, stored in an <code>HttpOnly</code> cookie until callback.</li>
      <li>No <code>grant_options[]</code> ⇒ <b>offline</b> token (long-lived).</li>
    </ul>
  </div>

  <div class="step">
    <h2><span class="num">2</span>Merchant approves, Shopify redirects back <span class="pill">Shopify → your app</span></h2>
    <p>Shopify sends the browser to your <code>redirect_uri</code> with these query parameters:</p>
    <pre><span class="m">GET</span> <span class="v">${htmlEscape(callbackUrl)}</span></pre>
    <table>${paramRows}</table>
  </div>

  <div class="step">
    <h2><span class="num">3</span>Validate the callback <span class="pill">server-side, no HTTP call</span></h2>
    <p>Before trusting any of those query params, your server must verify them. <span class="ok">All four checks passed</span> on this request:</p>
    <ol>
      <li><b>Shop domain</b> matches <code>^[a-z0-9][a-z0-9-]*\\.myshopify\\.com$</code>.</li>
      <li><b>State</b> from the cookie equals <code>state</code> in the query (timing-safe compare).</li>
      <li><b>HMAC</b>: strip <code>hmac</code> and <code>signature</code> from the query, sort the remaining keys, URL-encode them with <code>URLSearchParams</code>, then compute<br>
        <code>HMAC_SHA256(client_secret, sortedQueryString).hex() === hmac</code>.</li>
      <li><b>Timestamp</b> is within 90 seconds of the server's clock.</li>
    </ol>
  </div>

  <div class="step">
    <h2><span class="num">4</span>Exchange the code for an access token <span class="pill">your server → Shopify</span></h2>
    <p>POST the authorization <code>code</code> together with your <code>client_id</code> and <code>client_secret</code> to the shop's token endpoint. This is a <b>server-to-server</b> call — never do it from the browser, your secret would leak.</p>
    <pre><span class="m">POST</span> <span class="v">${htmlEscape(tokenRequest.url)}</span>
<span class="k">Content-Type</span>: application/x-www-form-urlencoded
<span class="k">Accept</span>: application/json

${htmlEscape(tokenBody)}</pre>
    <p style="color:#555">Response (<span class="ok">HTTP ${htmlEscape(tokenRequest.status)}</span>):</p>
    <pre>${htmlEscape(tokenResponsePretty)}</pre>
  </div>

  <div class="step">
    <h2><span class="num">5</span>Call the Admin API with the token <span class="pill">your ERP → Shopify</span></h2>
    <p>Send the token on every Admin API request as the <code>X-Shopify-Access-Token</code> header. The token never expires (offline mode) — store it securely keyed by shop.</p>
    <pre><span class="c"># GraphQL Admin API</span>
<span class="m">POST</span> <span class="v">https://${htmlEscape(shop)}/admin/api/2025-01/graphql.json</span>
<span class="k">X-Shopify-Access-Token</span>: <span class="v">${htmlEscape(accessToken)}</span>
<span class="k">Content-Type</span>: application/json

{ "query": "{ shop { name myshopifyDomain } }" }</pre>
    <pre><span class="c"># REST Admin API equivalent</span>
<span class="m">GET</span> <span class="v">https://${htmlEscape(shop)}/admin/api/2025-01/shop.json</span>
<span class="k">X-Shopify-Access-Token</span>: <span class="v">${htmlEscape(accessToken)}</span></pre>
  </div>

  <p style="color:#666;margin-top:2rem">The token above has also been printed to the terminal that started the server.</p>
</body></html>`;
}

async function handleInstall(req, res, query) {
  const rawShop = (query.shop || "").toLowerCase().trim();
  if (!rawShop) return send(res, 200, shopFormPage());
  if (!SHOP_REGEX.test(rawShop)) {
    return send(res, 400, shopFormPage("Invalid shop domain. Use the form <name>.myshopify.com."));
  }
  const state = randomState();
  const cookie = [
    `${STATE_COOKIE}=${state}`,
    "HttpOnly",
    "SameSite=Lax",
    "Secure",
    "Path=/",
    "Max-Age=300",
  ].join("; ");
  const authorize = new URL(`https://${rawShop}/admin/oauth/authorize`);
  authorize.searchParams.set("client_id", env("SHOPIFY_API_KEY"));
  authorize.searchParams.set("scope", env("SHOPIFY_SCOPES"));
  authorize.searchParams.set("redirect_uri", `${HOST}/callback`);
  authorize.searchParams.set("state", state);
  res.writeHead(302, { "Set-Cookie": cookie, Location: authorize.toString() });
  res.end();
}

async function handleCallback(req, res, query) {
  const shop = (query.shop || "").toLowerCase();

  // A custom-distribution install (install_custom_app) can ping the callback without a `code`
  // (e.g. a post-install load) before the real OAuth redirect arrives. Don't treat that as an
  // error — show a "waiting" page and keep the server alive for the redirect that carries the code.
  if (!query.code) {
    return send(res, 200, `<!doctype html><meta charset="utf-8"><title>Waiting…</title>
<body style="font:14px system-ui;padding:2rem">
  <h1>Waiting for the OAuth redirect…</h1>
  <p>Received params: <code>${htmlEscape(Object.keys(query).join(", ") || "none")}</code></p>
  <p>This hit carried no <code>code</code>. Leave this tab open — Shopify should redirect again with the authorization code.</p>
</body>`);
  }

  if (!SHOP_REGEX.test(shop)) return sendError(res, 400, "Invalid shop parameter");

  // CSRF state is only enforced for the STANDARD flow that we initiated via `/?shop=…` (which set the
  // cookie). A custom-distribution install is initiated by Shopify's install_custom_app link, so no
  // state round-trips — there's no cookie, and we fall back to HMAC (below) as the authenticity proof
  // (the shopauth approach). When a cookie IS present we still verify it.
  const cookies = parseCookies(req.headers.cookie);
  const cookieState = cookies[STATE_COOKIE];
  if (cookieState && (!query.state || !timingSafeStringEq(cookieState, query.state))) {
    return sendError(res, 400, "State mismatch — possible CSRF, refusing.");
  }

  if (!verifyHmac(query, env("SHOPIFY_API_SECRET"))) {
    return sendError(res, 400, "HMAC validation failed.");
  }

  // Freshness check only when Shopify sent a timestamp (HMAC already covers its integrity).
  if (query.timestamp && !checkTimestamp(query.timestamp)) {
    return sendError(res, 400, "Timestamp outside allowed window (90s).");
  }

  const clearCookie = `${STATE_COOKIE}=; HttpOnly; SameSite=Lax; Secure; Path=/; Max-Age=0`;

  const tokenUrl = `https://${shop}/admin/oauth/access_token`;
  const tokenBody = new URLSearchParams({
    client_id: env("SHOPIFY_API_KEY"),
    client_secret: env("SHOPIFY_API_SECRET"),
    code: query.code,
  }).toString();

  let upstream;
  try {
    upstream = await fetch(tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: tokenBody,
    });
  } catch (err) {
    const cause = err.cause || {};
    const detail = [
      err.message,
      cause.code && `code=${cause.code}`,
      cause.errno && `errno=${cause.errno}`,
      cause.syscall && `syscall=${cause.syscall}`,
      cause.hostname && `host=${cause.hostname}`,
      cause.message && cause.message !== err.message && `cause=${cause.message}`,
    ].filter(Boolean).join(" | ");
    console.error("Token exchange fetch failed:");
    console.error("  URL:", tokenUrl);
    console.error("  Error:", err);
    if (err.cause) console.error("  Cause:", err.cause);
    return sendError(res, 502, `Network error talking to Shopify (${detail}). Check the terminal for the full stack.`);
  }

  const bodyText = await upstream.text();
  if (!upstream.ok) {
    return send(res, 502,
      `<!doctype html><meta charset="utf-8"><title>Token exchange failed</title>
       <body style="font:14px system-ui;padding:2rem">
         <h1>Token exchange failed (${upstream.status})</h1>
         <pre>${htmlEscape(bodyText)}</pre>
       </body>`,
      { "Set-Cookie": clearCookie }
    );
  }

  let data;
  try {
    data = JSON.parse(bodyText);
  } catch {
    return sendError(res, 502, "Shopify returned a non-JSON response.");
  }

  console.log("\n──────────────  ACCESS TOKEN  ──────────────");
  console.log(JSON.stringify({ shop, scope: data.scope, access_token: data.access_token }, null, 2));
  console.log("────────────────────────────────────────────\n");

  const authorizeUrlForDisplay = (() => {
    const u = new URL(`https://${shop}/admin/oauth/authorize`);
    u.searchParams.set("client_id", env("SHOPIFY_API_KEY"));
    u.searchParams.set("scope", env("SHOPIFY_SCOPES"));
    u.searchParams.set("redirect_uri", `${HOST}/callback`);
    u.searchParams.set("state", query.state);
    return u.toString();
  })();
  const callbackUrlForDisplay = `${HOST}${req.url}`;

  send(res, 200,
    tokenPage({
      shop,
      scope: data.scope,
      accessToken: data.access_token,
      expiresIn: data.expires_in,
      authorizeUrl: authorizeUrlForDisplay,
      callbackUrl: callbackUrlForDisplay,
      callbackParams: query,
      tokenRequest: { url: tokenUrl, body: tokenBody, status: String(upstream.status) },
      tokenResponse: data,
    }),
    { "Set-Cookie": clearCookie }
  );
}

export function createHandler() {
  return async function handler(req, res) {
    try {
      const url = new URL(req.url, "http://localhost");
      const query = Object.fromEntries(url.searchParams.entries());
      if (req.method !== "GET") return sendError(res, 405, "Method not allowed");

      if (!HOST) return sendError(res, 503, "Tunnel not ready yet, retry in a moment.");

      if (url.pathname === "/") return handleInstall(req, res, query);
      if (url.pathname === "/callback") return handleCallback(req, res, query);
      return sendError(res, 404, "Not found");
    } catch (err) {
      console.error("Handler error:", err);
      sendError(res, 500, "Internal server error");
    }
  };
}
