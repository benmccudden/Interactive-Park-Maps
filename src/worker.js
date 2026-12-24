// Interactive Park Maps – checkout
// POST /api/checkout opens a Stripe Checkout page for one map order and answers {url}. Everything else on the site
// is served straight from ./public. The price is worked out here, never taken from the browser:
//   Park map  $149 + $2 a site
//   Sizes are ranges of 50 sites priced at the bottom of the range; "Less than 50 sites" is priced as 25 sites
//   ($199) and "350 sites or more" as 350 (the older "500 sites or more" as 500).   3D map upgrade: +$100.
// All prices include GST. Needs the secret STRIPE_SECRET_KEY (Cloudflare dashboard > this Worker > Settings >
// Variables and Secrets). Without it, checkout answers an error and the page tells the customer we'll email a link.

const PACKAGES = { full: { name: "Park map", base: 149 } };   // one package
const PER_SITE = 2, UPGRADE_3D = 100;
const SIZES = { lt50: 25, "350+": 350, "500+": 500 };
for (let n = 50; n < 500; n += 50) SIZES[String(n)] = n;
const sizeText = (v) => (v === "lt50" ? "less than 50 sites" : v === "350+" ? "350 sites or more" : v === "500+" ? "500 sites or more" : `${v} to ${+v + 49} sites`);

export function priceOf(pkg, size, d3) {
  const p = PACKAGES[pkg], sites = SIZES[size];
  if (!p || sites === undefined) return null;
  const map = p.base + PER_SITE * sites;
  return { map, d3: d3 ? UPGRADE_3D : 0, total: map + (d3 ? UPGRADE_3D : 0) };
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function checkout(request, env) {
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);
  let o;
  try { o = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
  const orderId = String(o.orderId || "").slice(0, 40), email = String(o.email || "").trim().slice(0, 200), park = String(o.park || "").trim().slice(0, 120);
  if (!/^IPM-\d{8}-[A-Z0-9]{3,8}$/.test(orderId)) return json({ error: "Bad order id" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Bad email" }, 400);
  const pr = priceOf(o.pkg, String(o.size), !!o.d3);
  if (!pr) return json({ error: "Unknown package or size" }, 400);
  if (!env.STRIPE_SECRET_KEY) return json({ error: "Payments aren't set up yet" }, 503);

  const site = new URL(request.url).origin;
  const f = new URLSearchParams();
  f.set("mode", "payment");
  f.set("client_reference_id", orderId);
  f.set("customer_email", email);
  f.set("success_url", `${site}/order?paid=${encodeURIComponent(orderId)}#order`);
  f.set("cancel_url", `${site}/order?cancelled=${encodeURIComponent(orderId)}#order`);
  f.set("line_items[0][quantity]", "1");
  f.set("line_items[0][price_data][currency]", "aud");
  f.set("line_items[0][price_data][unit_amount]", String(pr.map * 100));
  f.set("line_items[0][price_data][product_data][name]", "Park map");
  f.set("line_items[0][price_data][product_data][description]", `${park || "Your park"}, ${sizeText(String(o.size))}. Price includes GST.`);
  if (pr.d3) {
    f.set("line_items[1][quantity]", "1");
    f.set("line_items[1][price_data][currency]", "aud");
    f.set("line_items[1][price_data][unit_amount]", String(pr.d3 * 100));
    f.set("line_items[1][price_data][product_data][name]", "3D map upgrade");
  }
  for (const [k, v] of Object.entries({ order_id: orderId, park, package: PACKAGES[o.pkg].name, size: sizeText(String(o.size)), map_3d: pr.d3 ? "yes" : "no", total_aud: String(pr.total) })) {
    f.set(`metadata[${k}]`, v);
    f.set(`payment_intent_data[metadata][${k}]`, v);
  }

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: f,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.url) {
    console.log("stripe error", res.status, out && out.error && out.error.message);
    return json({ error: "Couldn't open the payment page" }, 502);
  }
  return json({ url: out.url });
}

// ---------------------------------------------------------------------------------------------------------------
// Client previews:  /preview/<slug>
// A private page that shows one park's draft map (a watermarked, medium-size picture, never the print files) with
// its quote and a Stripe button. Each preview is listed in PREVIEWS below. The page is never indexed (meta tag and
// X-Robots-Tag header), it stops working after `expires`, and if the Cloudflare secret named in `pinSecret` is set,
// the map picture and the payment button need that PIN first. The PIN is checked here, in the Worker, and remembered
// in an HttpOnly cookie until the preview expires, so the picture can't be fetched without it.
//   Prices are taken from here, never from the browser. All prices include GST.
//   `price` (optional): a Stripe Price ID (price_...) to bill instead of the amount; keep the amount here the same,
//   because the page shows this amount.
// ---------------------------------------------------------------------------------------------------------------
const PREVIEWS = {
  "mount-barker-8x92k": {
    client: "Mount Barker Caravan & Tourist Park",
    owner: "Mount Barker District Council",
    draft: "Draft 34, December 2026",
    expires: "2027-01-11T23:59:59+10:30",          // end of 11 January 2027, Adelaide time
    pinSecret: "PREVIEW_PIN_MOUNT_BARKER",          // Cloudflare secret holding the PIN; not set = no PIN
    base: { name: "Custom To-Scale 2D Park Check-In Map", detail: "Print-ready A4 PDF + web assets", amount: 249, price: "" },
    addon: { name: "Upgrade to an Interactive 3D Park Map", detail: "Guests can spin, zoom and tap any site for directions", amount: 100, price: "" },
  },
};

const NOINDEX = { "x-robots-tag": "noindex, nofollow, noarchive", "cache-control": "no-store", "referrer-policy": "no-referrer" };

function withHeaders(res, extra = {}) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries({ ...NOINDEX, ...extra })) h.set(k, v);
  return new Response(res.body, { status: res.status, headers: h });
}
const pjson = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...NOINDEX, ...extra } });
const pageMsg = (status, title, text) =>
  new Response(`<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Interactive Park Maps</title><link href="https://fonts.googleapis.com/css2?family=Overpass:wght@400;600;900&display=swap" rel="stylesheet"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Overpass,system-ui,'Segoe UI',sans-serif;color:#14252f;background:#a6d470}main{max-width:460px;margin:24px;padding:36px;background:#fff;border:2px solid #14252f;border-radius:4px}h1{margin:0 0 10px;font-size:28px;font-weight:900;line-height:1.1}p{margin:0;color:#3a4a52;line-height:1.55}a{color:#174a6d;font-weight:600}</style></head><body><main><h1>${title}</h1><p>${text}</p></main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", ...NOINDEX } });

const isExpired = (pv) => Date.now() > Date.parse(pv.expires);
const cookieName = (slug) => "ipm_pv_" + slug.replace(/[^a-z0-9]/gi, "_");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function tokenFor(slug, pv, pin) {   // a proof that the PIN was given, which only someone who knows the PIN can make
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${slug}|${pv.expires}`)));
}
function sameText(a, b) {                   // compare without leaking how much matched
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const pinOf = (pv, env) => String((pv.pinSecret && env[pv.pinSecret]) || "").trim();
async function unlocked(request, slug, pv, env) {
  const pin = pinOf(pv, env);
  if (!pin) return true;
  const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${cookieName(slug)}=([^;]+)`));
  return !!m && sameText(m[1], await tokenFor(slug, pv, pin));
}

async function previewPage(request, env, slug, pv) {
  const tpl = await env.ASSETS.fetch(new URL("/preview/template", request.url));
  if (!tpl.ok) return pageMsg(500, "Preview unavailable", "Please try again in a moment.");
  const cfg = {
    slug, client: pv.client, owner: pv.owner, draft: pv.draft,
    expires: new Date(pv.expires).toLocaleDateString("en-AU", { timeZone: "Australia/Adelaide", day: "numeric", month: "long", year: "numeric" }),
    pin: !!pinOf(pv, env), unlocked: await unlocked(request, slug, pv, env),
    base: { name: pv.base.name, detail: pv.base.detail, amount: pv.base.amount },
    addon: pv.addon && { name: pv.addon.name, detail: pv.addon.detail, amount: pv.addon.amount },
  };
  const html = (await tpl.text()).replace("{/*PREVIEW*/}", JSON.stringify(cfg).replace(/</g, "\\u003c"));
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", ...NOINDEX } });
}

async function unlock(request, env, slug, pv) {
  if (request.method !== "POST") return pjson({ error: "Use POST" }, 405);
  const pin = pinOf(pv, env);
  if (!pin) return pjson({ ok: true });
  let o = {};
  try { o = await request.json(); } catch {}
  const given = String(o.pin || "").trim().slice(0, 20);
  const [want, got] = await Promise.all([tokenFor(slug, pv, pin), tokenFor(slug, pv, given)]);
  if (!given || !sameText(want, got)) {
    await new Promise((r) => setTimeout(r, 900));   // slows down guessing
    return pjson({ error: "That code doesn't match" }, 401);
  }
  const maxAge = Math.max(60, Math.floor((Date.parse(pv.expires) - Date.now()) / 1000));
  return pjson({ ok: true }, 200, { "set-cookie": `${cookieName(slug)}=${want}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax` });
}

async function previewCheckout(request, env) {
  if (request.method !== "POST") return pjson({ error: "Use POST" }, 405);
  let o;
  try { o = await request.json(); } catch { return pjson({ error: "Bad request" }, 400); }
  const slug = String(o.slug || ""), pv = Object.hasOwn(PREVIEWS, slug) ? PREVIEWS[slug] : null;
  if (!pv) return pjson({ error: "Unknown preview" }, 404);
  if (isExpired(pv)) return pjson({ error: "This preview has expired" }, 410);
  if (!(await unlocked(request, slug, pv, env))) return pjson({ error: "Enter the access code first" }, 401);
  if (!env.STRIPE_SECRET_KEY) return pjson({ error: "Payments aren't set up yet" }, 503);

  const d3 = !!o.d3 && !!pv.addon, total = pv.base.amount + (d3 ? pv.addon.amount : 0);
  const site = new URL(request.url).origin;
  const f = new URLSearchParams();
  f.set("mode", "payment");
  f.set("client_reference_id", slug);
  f.set("success_url", `${site}/preview/thank-you?for=${encodeURIComponent(slug)}`);
  f.set("cancel_url", `${site}/preview/${slug}#quote`);
  const items = [pv.base, ...(d3 ? [pv.addon] : [])];
  items.forEach((it, i) => {
    f.set(`line_items[${i}][quantity]`, "1");
    if (it.price) { f.set(`line_items[${i}][price]`, it.price); return; }
    f.set(`line_items[${i}][price_data][currency]`, "aud");
    f.set(`line_items[${i}][price_data][unit_amount]`, String(it.amount * 100));
    f.set(`line_items[${i}][price_data][product_data][name]`, it.name);
    f.set(`line_items[${i}][price_data][product_data][description]`, `${it.detail}. ${pv.client}. Price includes GST.`);
  });
  // councils often need their purchase order number on the receipt
  f.set("custom_fields[0][key]", "po_number");
  f.set("custom_fields[0][label][type]", "custom");
  f.set("custom_fields[0][label][custom]", "Purchase order number (optional)");
  f.set("custom_fields[0][type]", "text");
  f.set("custom_fields[0][optional]", "true");
  for (const [k, v] of Object.entries({ preview: slug, park: pv.client, owner: pv.owner || "", map_3d: d3 ? "yes" : "no", total_aud: String(total) })) {
    f.set(`metadata[${k}]`, v);
    f.set(`payment_intent_data[metadata][${k}]`, v);
  }

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: f,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.url) {
    console.log("stripe error (preview)", res.status, out && out.error && out.error.message);
    return pjson({ error: "Couldn't open the payment page" }, 502);
  }
  return pjson({ url: out.url });
}

// The quote for a preview, for the Apps Script that emails tax invoices (so its prices always match this file).
// Only what the preview page already shows; no map.
function previewQuote(url) {
  const slug = url.searchParams.get("slug") || "", pv = Object.hasOwn(PREVIEWS, slug) ? PREVIEWS[slug] : null;
  if (!pv) return pjson({ error: "Unknown preview" }, 404);
  return pjson({
    slug, client: pv.client, owner: pv.owner || "", expires: pv.expires, expired: isExpired(pv),
    base: { name: pv.base.name, detail: pv.base.detail, amount: pv.base.amount },
    addon: pv.addon ? { name: pv.addon.name, detail: pv.addon.detail, amount: pv.addon.amount } : null,
  });
}

async function preview(request, env, url) {
  const path = url.pathname;
  if (path === "/preview/thank-you" || path === "/preview/thank-you/")
    return withHeaders(await env.ASSETS.fetch(new URL("/preview/thank-you", url)));
  const m = path.match(/^\/preview\/([a-z0-9-]+)(\/map\.jpg|\/live|\/unlock)?\/?$/);
  const slug = m && m[1], pv = slug && Object.hasOwn(PREVIEWS, slug) ? PREVIEWS[slug] : null;
  if (!pv) return pageMsg(404, "Preview not found", `Please check the link, or email <a href="mailto:hello@interactiveparkmaps.com.au">hello@interactiveparkmaps.com.au</a>.`);
  if (isExpired(pv)) return pageMsg(410, "This preview has expired", `Email <a href="mailto:hello@interactiveparkmaps.com.au">hello@interactiveparkmaps.com.au</a> and I'll send you a fresh link.`);
  if (m[2] === "/unlock") return unlock(request, env, slug, pv);
  if (m[2] === "/map.jpg") {
    if (!(await unlocked(request, slug, pv, env))) return pjson({ error: "Enter the access code first" }, 401);
    return withHeaders(await env.ASSETS.fetch(new URL(`/preview/${slug}/map.jpg`, url)), { "cache-control": "private, no-store", "content-disposition": "inline" });
  }
  if (m[2] === "/live") {     // the working map (made by tools/preview_map.py): 2D only, or 3D with ?3d=1 when the preview offers 3D
    if (!(await unlocked(request, slug, pv, env))) return pageMsg(401, "Enter your access code", "Please open the preview link again and enter your code.");
    const res = await env.ASSETS.fetch(new URL(`/preview/${slug}/live`, url));
    if (!res.ok) return pageMsg(404, "Map not found", "Please try again later.");
    let html = await res.text();
    if (url.searchParams.get("3d") === "1" && pv.addon) html = html.replace('<script src=', '<script>window.__START3D = true;</script>\n<script src=');
    return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", ...NOINDEX, "cache-control": "private, max-age=900", "x-frame-options": "SAMEORIGIN" } });
  }
  return previewPage(request, env, slug, pv);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/checkout") return checkout(request, env);
    if (url.pathname === "/api/preview-checkout") return previewCheckout(request, env);
    if (url.pathname === "/api/preview-quote") return previewQuote(url);
    if (url.pathname.startsWith("/preview/") || url.pathname === "/preview") return preview(request, env, url);
    return env.ASSETS.fetch(request);
  },
};

