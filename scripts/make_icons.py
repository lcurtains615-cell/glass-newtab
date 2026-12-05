"""Generate simple gradient icons for the extension."""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
os.makedirs(OUT, exist_ok=True)

TOP = (15, 108, 189, 255)     # #0f6cbd
BOTTOM = (76, 154, 255, 255)  # #4c9aff


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(4))


def make(size):
    grad = Image.new("RGBA", (size, size))
    d = ImageDraw.Draw(grad)
    for y in range(size):
        d.line([(0, y), (size, y)], fill=lerp(TOP, BOTTOM, y / max(size - 1, 1)))

    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size - 1, size - 1], radius=max(1, int(size * 0.22)), fill=255
    )

    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    img.paste(grad, (0, 0), mask)

    d = ImageDraw.Draw(img)
    cx = cy = size * 0.42
    r = size * 0.25
    lw = max(2, round(size * 0.11))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(255, 255, 255, 255), width=lw)
    d.line(
        [cx + r * 0.72, cy + r * 0.72, cx + r * 1.38, cy + r * 1.38],
        fill=(255, 255, 255, 255),
        width=lw,
    )

    img.save(os.path.join(OUT, f"icon{size}.png"))
    print(f"icon{size}.png written")


for s in (16, 48, 128):
    make(s)
