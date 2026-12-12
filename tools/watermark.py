"""Make a client preview picture: 1800 px wide, with a diagonal watermark baked into the pixels.
   py -I tools/watermark.py <park map.jpg> <font.ttf> public/preview/<slug>/map.jpg
   (map.jpg and mont600.ttf are in the park's MountBarker-Local style folder: engine/work/map.jpg, engine/mont600.ttf)"""
import sys, math
from PIL import Image, ImageDraw, ImageFont
src, font, out = sys.argv[1:4]
im = Image.open(src).convert('RGB'); W = 1800
im = im.resize((W, round(im.height * W / im.width)), Image.LANCZOS)
txt = 'PREVIEW ONLY  •  INTERACTIVE PARK MAPS  •  DO NOT PRINT'
f = ImageFont.truetype(font, 30)
D = int(math.hypot(*im.size)) + 200
layer = Image.new('RGBA', (D, D), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
tw = d.textlength(txt + '      ', font=f)
for row, y in enumerate(range(0, D, 150)):
    x = -((row * 260) % tw)
    while x < D:
        d.text((x, y), txt, font=f, fill=(22, 32, 44, 60)); x += tw
layer = layer.rotate(28, resample=Image.BICUBIC)
l, t = (D - im.width) // 2, (D - im.height) // 2
layer = layer.crop((l, t, l + im.width, t + im.height))
Image.alpha_composite(im.convert('RGBA'), layer).convert('RGB').save(out, 'JPEG', quality=78, optimize=True, progressive=True)
print('saved', out)
