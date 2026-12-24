# How the live site is built (since 24 Dec 2026)

The main pages are built from `site-src/` with `py -I tools/build_site.py`:
`home.html`, `order.html`, `contact.html`, `try-3d-map.html` (each page's main content and its own script) and
`styles.css`. The script adds the shared head (title, description, sharing tags, icons), header, menu and footer,
and writes `public/index.html`, `order.html`, `contact.html`, `try-3d-map.html` and `public/styles.css`.

Don't use the old route (`Booky website/park-maps.html` -> `build-maps-only.cjs` -> `to_live.py`) for this site any
more: it would put the old design back over these pages. The sample maps (`bluegum-3d.html`, `bluegum-hero.html`)
still come from `Map creation/Bluegum sample map` (`sync-bluegum.ps1`), copied into `public/`.

The order form is on `/order`. Stripe returns customers to `/order?paid=...` or `/order?cancelled=...`
(`src/worker.js`); the home page passes on any old `/?paid=` links.
The client preview (`public/preview/template.html`) and thank-you page are edited in place.
