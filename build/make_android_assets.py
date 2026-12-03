"""Generate Android launcher icons and splash screens from the new brand icon.

Sources in build/:
  icon.png           1024 square, dark tile + gold tower/book
  icon-adaptive.png  full-bleed adaptive foreground source
  icon-round.png     circular avatar source
  icon-splash.png    transparent white silhouette for dark splash screens
"""
from PIL import Image
import glob

res = "android/app/src/main/res"
icon = Image.open("build/icon.png").convert("RGBA")
adaptive = Image.open("build/icon-adaptive.png").convert("RGBA")
round_icon = Image.open("build/icon-round.png").convert("RGBA")

DENSITIES = [("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)]
ADAPTIVE_SIZE = {48: 108, 72: 162, 96: 216, 144: 324, 192: 432}

# 1) Traditional launcher + circular launcher + adaptive foreground.
for density, size in DENSITIES:
    sq = icon.resize((size, size), Image.LANCZOS)
    sq.save(f"{res}/mipmap-{density}/ic_launcher.png")

    rnd = round_icon.resize((size, size), Image.LANCZOS)
    rnd.save(f"{res}/mipmap-{density}/ic_launcher_round.png")

    fg = adaptive.resize((ADAPTIVE_SIZE[size],) * 2, Image.LANCZOS)
    fg.save(f"{res}/mipmap-{density}/ic_launcher_foreground.png")

# 2) Adaptive icon background must match the dark brand tile.
with open(f"{res}/values/ic_launcher_background.xml", "w", encoding="utf-8") as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#131F2A</color>\n</resources>\n')

# 3) Splash screens: dark brand background + centered white silhouette.
DARK = (19, 31, 42, 255)
silhouette = Image.open("build/icon-splash.png").convert("RGBA")
alpha = silhouette.getchannel("A")
visible = alpha.point(lambda v: 255 if v > 20 else 0).getbbox()
if visible:
    silhouette = silhouette.crop(visible)

for path in glob.glob(f"{res}/**/splash.png", recursive=True):
    im = Image.open(path)
    w, h = im.size
    canvas = Image.new("RGBA", (w, h), DARK)
    s = int(min(w, h) * 0.30)
    ic = silhouette.resize((s, s), Image.LANCZOS)
    canvas.alpha_composite(ic, ((w - ic.width) // 2, (h - ic.height) // 2))
    canvas.convert("RGB").save(path)

print("new icons + splashes done")
