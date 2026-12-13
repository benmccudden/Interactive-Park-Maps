"""Make the client-preview copy of a park's saved map (the one Save writes: "<Park> 3D map.html").
   py -I tools/preview_map.py "<Park> 3D map.html" <font.ttf> public/preview/<slug>/live.html

   The live map stays fully working (2D, directions, and 3D when the Worker turns it on), but:
   - the A4 print pictures inside it are swapped for 1800 px copies with the watermark baked in, so the print view
     (with directions drawn on it) still works but never holds the print-ready image
   - the digital A4 page (Save PDF) is swapped the same way, so Save PDF gives a watermarked preview PDF
   - Print is hidden in the print view, and printing the page gives a blank sheet
   - a watermark lies over the whole map, and right-click, dragging and Ctrl+P / Ctrl+S are blocked
   The Worker adds window.__START3D = true for the 3D version (?3d=1)."""
import sys, re, io, math, base64
from PIL import Image, ImageDraw, ImageFont

src, font, out = sys.argv[1:4]
s = open(src, encoding='utf-8').read()
TXT = 'PREVIEW ONLY  •  INTERACTIVE PARK MAPS  •  DO NOT PRINT'


def watermark(data_url, W=1800):
    im = Image.open(io.BytesIO(base64.b64decode(data_url.split(',', 1)[1]))).convert('RGB')
    im = im.resize((W, round(im.height * W / im.width)), Image.LANCZOS)
    f = ImageFont.truetype(font, 30)
    D = int(math.hypot(*im.size)) + 200
    layer = Image.new('RGBA', (D, D), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
    tw = d.textlength(TXT + '      ', font=f)
    for row, y in enumerate(range(0, D, 150)):
        x = -((row * 260) % tw)
        while x < D:
            d.text((x, y), TXT, font=f, fill=(22, 32, 44, 60)); x += tw
    layer = layer.rotate(28, resample=Image.BICUBIC)
    l, t = (D - im.width) // 2, (D - im.height) // 2
    im = Image.alpha_composite(im.convert('RGBA'), layer.crop((l, t, l + im.width, t + im.height))).convert('RGB')
    b = io.BytesIO(); im.save(b, 'JPEG', quality=80, optimize=True, progressive=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()


# swap the A4 pictures (printed with and without the subtitle, and the digital page) for watermarked medium-size copies
for name in ('__A4', '__A4NS', '__A4D'):
    m = re.search(r"window\.%s\s*=\s*'(data:image/jpeg;base64,[A-Za-z0-9+/=]+)'" % name, s)
    assert m, name + ' not found'
    s = s[:m.start(1)] + watermark(m.group(1)) + s[m.end(1):]
assert not re.search(r"window\.__PDF\s*=\s*'[A-Za-z0-9+/]", s), 'map carries a print PDF: strip it first'

CSS = """
<style id="preview-lock">
/* client preview: watermark over everything, no print or PDF */
#pv-print,#pv-pdf{display:none!important}
#pv .pvbar .pvnote{font-size:13px;font-weight:600;color:#6b746d}
.ipm-wm{position:fixed;inset:0;z-index:2147483000;pointer-events:none;user-select:none;-webkit-user-select:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='520' height='280'%3E%3Cg transform='rotate(-28 260 140)' fill='%2316202c' fill-opacity='.09' font-family='Arial,sans-serif' font-size='16' font-weight='700' letter-spacing='2'%3E%3Ctext x='-40' y='100'%3EPREVIEW ONLY %E2%80%A2 INTERACTIVE PARK MAPS %E2%80%A2 DO NOT PRINT%3C/text%3E%3Ctext x='220' y='240'%3EPREVIEW ONLY %E2%80%A2 INTERACTIVE PARK MAPS %E2%80%A2 DO NOT PRINT%3C/text%3E%3C/g%3E%3C/svg%3E")}
@media print{html,body{display:none!important}}
</style>
"""
JS = """
<div class="ipm-wm" aria-hidden="true"></div>
<script>
(() => {   // client preview: deterrents, and say why there's no Print button
  document.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('dragstart', e => e.preventDefault());
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && ['p', 's'].includes(e.key.toLowerCase())) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  window.print = () => {};
  const bar = document.querySelector('#pv .pvbar strong');
  if (bar) { bar.textContent = 'Printed map · A4 preview'; const n = document.createElement('span'); n.className = 'pvnote'; n.textContent = 'Printing unlocks once you approve'; bar.after(n); }
  const sp = document.getElementById('savePdf'); if (sp) { sp.title = 'Save a watermarked preview PDF'; sp.setAttribute('aria-label', 'Save a watermarked preview PDF'); }
  const pb = document.getElementById('print'); if (pb) { pb.title = 'See the A4 printed map'; pb.setAttribute('aria-label', 'See the A4 printed map'); }
})();
</script>
"""
assert s.count('</head>') == 1 and s.count('</body>') == 1
s = s.replace('</head>', CSS + '<meta name="robots" content="noindex, nofollow, noarchive">\n</head>')
s = s.replace('</body>', JS + '</body>')
open(out, 'w', encoding='utf-8', newline='').write(s)
print('saved', out, round(len(s) / 1e6, 2), 'MB')
