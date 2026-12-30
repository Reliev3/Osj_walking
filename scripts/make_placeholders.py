#!/usr/bin/env python3
"""Generate PLACEHOLDER stop illustrations (800x600 WebP) + PWA icons.
Replace with real img2img illustrations per README asset specs."""
import json, os, random
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), "..")
PAPER, INK, TERRA, CEIBA, NIEBLA = "#F0EDE6", "#1A1A1A", "#B85C38", "#3A5A40", "#D8D3C8"

def font(size):
    for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

tour = json.load(open(os.path.join(ROOT, "public/data/tour.json")))
out = os.path.join(ROOT, "public/assets/illustrations")
os.makedirs(out, exist_ok=True)

for stop in tour["stops"]:
    rnd = random.Random(stop["id"])
    img = Image.new("RGB", (800, 600), PAPER)
    d = ImageDraw.Draw(img)
    # sun + sea band
    d.ellipse([620, 60, 720, 160], fill=TERRA)
    d.rectangle([0, 470, 800, 600], fill=CEIBA)
    # skyline blocks (fortress / colonial facades, abstract)
    x = 40
    while x < 740:
        w, h = rnd.randint(70, 130), rnd.randint(140, 300)
        color = rnd.choice([NIEBLA, "#E4DFD2", "#D9C6B4"])
        d.rectangle([x, 470 - h, x + w, 470], fill=color, outline=INK, width=3)
        # balconies / windows
        for wy in range(470 - h + 30, 450, 55):
            for wx in range(x + 14, x + w - 20, 34):
                d.rectangle([wx, wy, wx + 18, wy + 30], outline=INK, width=2)
        x += w + rnd.randint(8, 26)
    # garita silhouette on first/last fortress stops
    if stop["order"] in (2, 4, 7):
        d.rectangle([90, 180, 150, 470], fill=NIEBLA, outline=INK, width=3)
        d.polygon([(80, 180), (120, 120), (160, 180)], fill=TERRA, outline=INK)
    title = stop["content"]["en"]["title"]
    d.text((40, 500), f"{stop['order']}. {title}", fill=PAPER, font=font(34))
    d.text((40, 548), "PLACEHOLDER ILLUSTRATION", fill=NIEBLA, font=font(20))
    img.save(os.path.join(out, f"{stop['id']}.webp"), "WEBP", quality=82)
    print(stop["id"], os.path.getsize(os.path.join(out, f"{stop['id']}.webp")))

os.makedirs(os.path.join(ROOT, "public/icons"), exist_ok=True)
for size in (192, 512):
    img = Image.new("RGB", (size, size), PAPER)
    d = ImageDraw.Draw(img)
    d.ellipse([size*.18, size*.18, size*.82, size*.82], fill=TERRA)
    d.text((size/2, size/2), "OSJ", fill=PAPER, font=font(int(size*.28)), anchor="mm")
    img.save(os.path.join(ROOT, f"public/icons/icon-{size}.png"))
print("icons done")
