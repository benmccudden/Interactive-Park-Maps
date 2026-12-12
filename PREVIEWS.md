# Client preview pages

A private page per client: the working digital map (2D only, or 3D when the client turns on the upgrade), the
printed A4 map (watermarked, medium resolution), the quote, an **Approve & Pay via Stripe**
button and a **Request Tax Invoice / PO** option right beside it.

Mount Barker: `https://interactiveparkmaps.com.au/preview/mount-barker-8x92k` (expires end of 11 January 2027, Adelaide time)

## How it fits together

| File | What it does |
|---|---|
| `src/worker.js`, `PREVIEWS` | One entry per client: name, council, draft label, expiry, PIN secret name, prices |
| `src/worker.js`, `preview()` | Serves `/preview/<slug>`, checks the PIN and expiry, and locks the map picture |
| `src/worker.js`, `previewCheckout()` | `POST /api/preview-checkout`: makes the Stripe Checkout Session. Prices come from `PREVIEWS`, never from the browser |
| `public/preview/template.html` | The page for every preview. The Worker fills in the client's details. Opening it directly gives 404 |
| `public/preview/thank-you.html` | Where Stripe sends the client after paying (`/preview/thank-you`) |
| `public/preview/<slug>/map.jpg` | The printed map: watermarked A4 picture. Served only once the PIN has been entered |
| `public/preview/<slug>/live.html` | The working digital map, made by `tools/preview_map.py`. Served at `/preview/<slug>/live` (2D only) and `?3d=1` (3D) only once the PIN has been entered |
| `wrangler.jsonc` | `/preview/*` goes through the Worker first, so the picture can't be fetched around the PIN |

Every `/preview/*` response has `X-Robots-Tag: noindex, nofollow` and the pages have the robots meta tag. Previews
aren't in the sitemap or linked from the site.

## Set the PIN (Cloudflare)

1. Cloudflare dashboard > Workers & Pages > **interactive-park-maps** > Settings > Variables and Secrets.
2. Add a **Secret** named `PREVIEW_PIN_MOUNT_BARKER` with a 4 to 8 digit code. Send the code to the client separately from the link.
3. With no secret set, the preview opens without a code.

The PIN stays valid until the preview expires (it's remembered in an HttpOnly cookie). Wrong codes wait about a second
before answering. It's a light gate, not a bank vault: use 6 digits if you want it harder to guess.

## Add a preview for another park

1. Make the watermarked picture from the park's `engine/work/map.jpg` (1800 px wide, watermark baked into the pixels).
   `py -I tools/watermark.py <map.jpg> <font.ttf> public/preview/<slug>/map.jpg` does this. Never upload the PDF or SVG.
   Make the working map from the park's saved map (the file Save writes, "<Park> 3D map.html"):
   `py -I tools/preview_map.py "<Park> 3D map.html" <font.ttf> public/preview/<slug>/live.html`.
   It swaps the A4 print pictures inside it for watermarked 1800 px copies, hides Print and Save PDF, and adds the
   watermark. Directions, the print view and 3D all still work.
2. Save the picture as `public/preview/<park>-<random>/map.jpg`. Use a random suffix (e.g. `ballarat-4kq7z`) so the link can't be guessed.
3. Copy the Mount Barker entry in `PREVIEWS`, change the slug, names, draft, `expires` and prices, and give it its own `pinSecret` name.
4. Commit and push. Cloudflare deploys in a few minutes.

To end a preview early, set `expires` to a past date and push.

## Stripe

Nothing new to set up: it uses the same `STRIPE_SECRET_KEY` as the main order form.

- **Line items:** built from the amounts in `PREVIEWS` (AUD, GST included): $249 for the 2D map, plus $100 if the client turns on the 3D upgrade.
- **Stripe Price IDs (optional):** create the products in Stripe (Product catalogue > Add product, one-off price in AUD, tax behaviour "inclusive"). Then put the `price_...` ID in that item's `price` field in `PREVIEWS`. Keep `amount` the same as the Stripe price, because the page shows `amount`.
- **Checkout extras:** Checkout asks for an optional purchase order number. You'll see it on the payment in the Stripe dashboard.
- **Metadata:** every payment carries `preview`, `park`, `owner`, `map_3d` and `total_aud`.
- **Receipts:** turn on Successful-payment receipts in Stripe (Settings > Customer emails) so the client gets one, as the thank-you page says.

## Tax invoice / PO requests (sent automatically)

The form on the preview page sends `kind: "invoice"` to the Google Apps Script (`apps-script/Code.gs`). The script:
1. Takes the price from `QUOTES` near the top of Code.gs, never from the request. **When you add a preview, add it to
   `QUOTES` too, with the same prices and expiry as `PREVIEWS` in the worker**, then paste and redeploy the script.
2. Makes a tax invoice PDF with its own number (INV-0001, INV-0002, ...).
3. Emails it to the person who asked, then emails you a note, and saves the PDF in Drive under **Tax Invoices**.

It doesn't send automatically, but emails the request to you instead, when:
- `BUSINESS.abn` at the top of the script is still empty (a tax invoice must show your ABN)
- the preview has expired
- there have been more than 5 requests for that preview, or 3 from one email address, in 6 hours

Fill in `BUSINESS` at the top of Code.gs (ABN; optionally legal name, address, phone and bank details for transfers),
then paste it into Apps Script and redeploy: Deploy > Manage deployments > pencil > Version: New version > Deploy.
Allow any permissions it asks for.

If the script can't be reached, the page offers a pre-filled email to hello@interactiveparkmaps.com.au instead.

## What the copy protection does and doesn't do

These are deterrents:
- the watermark is in the picture itself and also laid over the whole page
- right-click, dragging and Ctrl+P / Ctrl+S are blocked
- printing the page gives a blank sheet
- the picture is medium resolution and needs the PIN

A screenshot still works, which is why the watermark is baked into the image. The print-ready files are never on
the site.
