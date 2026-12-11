// Interactive Park Maps – checkout
// POST /api/checkout opens a Stripe Checkout page for one map order and answers {url}. Everything else on the site
// is served straight from ./public. The price is worked out here, never taken from the browser:
//   Park map  $149 + $2 a site
//   Sizes are ranges of 50 sites priced at the bottom of the range; "Less than 50 sites" is priced as 25 sites
//   ($199) and "500 sites or more" as 500.   3D map upgrade: +$100.
// All prices include GST. Needs the secret STRIPE_SECRET_KEY (Cloudflare dashboard > this Worker > Settings >
// Variables and Secrets). Without it, checkout answers an error and the page tells the customer we'll email a link.

const PACKAGES = { full: { name: "Park map", base: 149 } };   // one package
const PER_SITE = 2, UPGRADE_3D = 100;
const SIZES = { lt50: 25, "500+": 500 };
for (let n = 50; n < 500; n += 50) SIZES[String(n)] = n;
const sizeText = (v) => (v === "lt50" ? "less than 50 sites" : v === "500+" ? "500 sites or more" : `${v} to ${+v + 49} sites`);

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
  f.set("success_url", `${site}/?paid=${encodeURIComponent(orderId)}#order`);
  f.set("cancel_url", `${site}/?cancelled=${encodeURIComponent(orderId)}#order`);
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/checkout") return checkout(request, env);
    return env.ASSETS.fetch(request);
  },
};
