"""Build the Interactive Park Maps pages in public/ from site-src/.

    py -I tools/build_site.py

site-src/ holds each page's main content (and its own script). This script wraps every page with the same
head (title, description, canonical link, sharing tags, icons, structured data), header, menu and footer,
and copies site-src/styles.css to public/styles.css. Edit site-src/, then run this. Don't edit the built
pages in public/ by hand: the next build replaces them.
(Preview, thank-you and the sample maps in public/ are not built here.)"""
import json, pathlib, shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, PUB = ROOT / 'site-src', ROOT / 'public'
SITE = 'https://interactiveparkmaps.com.au'
BRAND = 'Interactive Park Maps'
DESC = ('To-scale 2D maps of Australian caravan, holiday and tourist parks, in your own logo and colours, with a bright '
        'digital map and a print-friendly A4 printed map. From $199 incl. GST, paid online when you order.')

PAGES = [  # file, source, path, title, description, menu item shown as current, body class
    ('index.html', 'home.html', '/', 'Interactive Park Maps | To-Scale Park Maps for Australian Holiday Parks', DESC, None, ''),
    ('order.html', 'order.html', '/order', 'Order a Park Map | Interactive Park Maps',
     'Order a to-scale map of your holiday park: a digital map for your website and a print-ready A4 map, from $199 incl. GST. Pay by card and get your maps within 48 hours.', 'order', ''),
    ('contact.html', 'contact.html', '/contact', 'Contact Us | Interactive Park Maps',
     'Get in touch with Interactive Park Maps about a to-scale map for your holiday or tourist park. Send a message or email hello@interactiveparkmaps.com.au.', 'contact', ''),
    ('try-map.html', 'try-map.html', '/try-map', 'Try the Map | Interactive Park Maps',
     'Try a sample holiday park map: tap any site for directions from the entrance, switch to 3D, print it or save it as a PDF.', 'try', ''),
]

LD = {"@context": "https://schema.org", "@type": "ProfessionalService", "name": BRAND, "url": SITE + "/",
      "logo": SITE + "/icon-512.png?v=2", "image": SITE + "/og-image.jpg?v=3", "email": "hello@interactiveparkmaps.com.au",
      "description": DESC, "areaServed": {"@type": "Country", "name": "Australia"},
      "offers": [{"@type": "Offer", "name": "Park map", "priceCurrency": "AUD",
                  "priceSpecification": {"@type": "PriceSpecification", "minPrice": 199, "priceCurrency": "AUD", "valueAddedTaxIncluded": True}},
                 {"@type": "Offer", "name": "3D map upgrade", "price": "100", "priceCurrency": "AUD"}]}


def head(path, title, desc, home):
    url = SITE + path
    extra = ''
    if home:   # Stripe sends people back to /?paid=... from orders started before the order page moved; pass them on
        extra = ("<script>if (/[?&](paid|cancelled)=/.test(location.search)) location.replace('/order' + location.search + '#order');</script>\n"
                 f'<script type="application/ld+json">{json.dumps(LD, ensure_ascii=False)}</script>\n')
    return f'''<!DOCTYPE html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{title}</title>
<link rel="canonical" href="{url}">
<meta name="description" content="{desc}">
<link rel="icon" href="/favicon.ico?v=2" sizes="any">
<link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#173a4d">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{BRAND}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{SITE}/og-image.jpg?v=3">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="en_AU">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{SITE}/og-image.jpg?v=3">
{extra}<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/styles.css?v=10">
</head>
'''


def header(current):
    cur = lambda k: ' aria-current="page"' if current == k else ''
    return f'''  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="/" aria-label="{BRAND} home">
        <img src="/assets/ipm-logo.svg" alt="" width="46" height="28">
        <span class="brand-name">{BRAND}</span>
      </a>
      <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="main-nav" data-nav-toggle>Menu</button>
      <nav class="main-nav" id="main-nav" aria-label="Primary">
        <a class="nav-try" href="/try-map"{cur('try')}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4 3 6.5v13L9 17l6 3 6-2.5v-13L15 7 9 4Z"/><path d="M9 4v13M15 7v13"/></svg>Try the map</a>
        <a href="/#how-it-works">How it works</a>
        <a href="/#pricing">Pricing</a>
        <a href="/#about">About</a>
        <a href="/contact"{cur('contact')}>Contact</a>
        <a class="btn btn-primary btn-small btn-pin nav-cta" href="/order"{cur('order')}><svg class="pin" viewBox="0 0 24 28" width="17" height="20" aria-hidden="true"><ellipse class="pin-shade" cx="12" cy="26" rx="5" ry="1.6"/><g class="pin-top"><path d="M12 1.5a8.5 8.5 0 0 0-8.5 8.5c0 6.2 8.5 14.5 8.5 14.5s8.5-8.3 8.5-14.5A8.5 8.5 0 0 0 12 1.5Z" fill="#f47b61"/><circle cx="12" cy="10" r="3.3" fill="#fff"/></g></svg>Get a map</a>
      </nav>
    </div>
  </header>
'''


FOOTER = f'''  <footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div class="footer-brand">
          <a class="brand" href="/">
            <img src="/assets/ipm-logo.svg" alt="" width="46" height="28">
            <span class="brand-name">{BRAND}</span>
          </a>
          <p>To-scale maps for Australian holiday and tourist parks. Clear for guests, practical for the front desk.</p>
        </div>
        <div class="footer-col">
          <h4>The site</h4>
          <ul>
            <li><a href="/#how-it-works">How it works</a></li>
            <li><a href="/#benefits">What you get</a></li>
            <li><a href="/#pricing">Pricing</a></li>
            <li><a href="/try-map">Try the map</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h4>Company</h4>
          <ul>
            <li><a href="/#about">About</a></li>
            <li><a href="/order">Order a map</a></li>
            <li><a href="/contact">Contact</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h4>Contact</h4>
          <ul>
            <li><a href="mailto:hello@interactiveparkmaps.com.au">hello@interactiveparkmaps.com.au</a></li>
            <li><a href="/contact">Send a message</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <p>&copy; 2026 {BRAND}. Prices in AUD, incl. GST.</p>
        <p>Card payments by Stripe.</p>
      </div>
    </div>
  </footer>
'''

MENU_JS = '''  <script>
    (function () {   // phone menu: the Menu button opens the links; picking one closes it
      var btn = document.querySelector('[data-nav-toggle]'), nav = document.getElementById('main-nav');
      if (!btn || !nav) return;
      var set = function (on) { nav.classList.toggle('open', on); btn.setAttribute('aria-expanded', on ? 'true' : 'false'); };
      btn.addEventListener('click', function () { set(!nav.classList.contains('open')); });
      nav.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') set(false); });
    })();
  </script>
'''

for out, src, path, title, desc, current, body_class in PAGES:
    main = (SRC / src).read_text(encoding='utf-8')
    body = f'<body class="{body_class}">\n' if body_class else '<body>\n'
    page = head(path, title, desc, out == 'index.html') + body + header(current) + MENU_JS + '\n' + main
    if body_class != 'try': page += '\n' + FOOTER
    page += '</body>\n</html>\n'
    (PUB / out).write_text(page, encoding='utf-8', newline='\n')
    print('built', out, len(page) // 1024, 'KB')
shutil.copyfile(SRC / 'styles.css', PUB / 'styles.css'); print('copied styles.css')
