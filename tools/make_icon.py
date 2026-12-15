"""Generates the E-Book-Read icon (open book, ribbon bookmark).

Run: python tools/make_icon.py
Outputs:
  assets/branding/ebookread.png  (512x512)
  assets/branding/ebookread.ico  (multi size)
  assets/tray_icon.png           (256x256, default disguise preset)
  assets/tray_icon.ico           (multi size)
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BASE = 1024
SS = 2  # supersampling factor


def scaled(points, size):
    return [(x * size / 1024, y * size / 1024) for x, y in points]


def lerp(a, b, t):
    return int(a + (b - a) * t)


def build_background(size):
    top = (38, 51, 82, 255)
    bottom = (15, 22, 40, 255)
    grad = Image.new("RGBA", (size, size))
    pixels = grad.load()
    for y in range(size):
        t = y / max(1, size - 1)
        color = (lerp(top[0], bottom[0], t), lerp(top[1], bottom[1], t), lerp(top[2], bottom[2], t), 255)
        for x in range(size):
            pixels[x, y] = color
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=255
    )
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    image.paste(grad, (0, 0), mask)
    return image, mask


def draw_book(size):
    image, mask = build_background(size)
    draw = ImageDraw.Draw(image)

    # Soft glow disc behind the book.
    draw.ellipse(scaled([(150, 210), (874, 880)], size), fill=(46, 62, 100, 255))

    cream = (247, 241, 227, 255)
    cream_light = (255, 252, 244, 255)
    cream_shade = (222, 209, 184, 255)
    spine_color = (201, 184, 148, 255)
    line_color = (208, 193, 163, 255)
    ribbon = (226, 112, 58, 255)
    ribbon_dark = (186, 84, 38, 255)

    # Page block (thickness) under both leaves.
    draw.polygon(
        scaled([(196, 676), (512, 728), (828, 676), (828, 712), (512, 766), (196, 712)], size),
        fill=cream_shade,
    )

    # Left page.
    draw.polygon(scaled([(512, 372), (252, 322), (200, 652), (512, 714)], size), fill=cream)
    # Right page.
    draw.polygon(scaled([(512, 372), (772, 322), (824, 652), (512, 714)], size), fill=cream)

    # Page highlight strips near the top edge.
    draw.polygon(scaled([(512, 380), (262, 334), (250, 372), (512, 420)], size), fill=cream_light)
    draw.polygon(scaled([(512, 380), (762, 334), (774, 372), (512, 420)], size), fill=cream_light)

    # Text lines on both pages.
    for index in range(3):
        offset = index * 62
        y_left = 500 + offset
        draw.line(
            scaled([(300, y_left), (462, y_left + 22)], size),
            fill=line_color,
            width=int(16 * size / 1024),
        )
        y_right = 500 + offset
        draw.line(
            scaled([(562, y_right + 22), (724, y_right)], size),
            fill=line_color,
            width=int(16 * size / 1024),
        )

    # Spine.
    draw.line(scaled([(512, 368), (512, 716)], size), fill=spine_color, width=int(18 * size / 1024))

    # Ribbon bookmark.
    draw.polygon(
        scaled([(540, 380), (592, 386), (592, 818), (566, 782), (540, 818)], size),
        fill=ribbon,
    )
    draw.polygon(scaled([(540, 380), (566, 384), (566, 782), (540, 818)], size), fill=ribbon_dark)

    # Re-apply the rounded-corner mask so nothing leaks outside.
    image.putalpha(mask)
    return image


def main():
    big = draw_book(BASE * SS).resize((BASE, BASE), Image.LANCZOS)
    branding = ROOT / "assets" / "branding"
    branding.mkdir(parents=True, exist_ok=True)

    png512 = big.resize((512, 512), Image.LANCZOS)
    png_path = branding / "ebookread.png"
    png512.save(png_path)

    ico_path = branding / "ebookread.ico"
    sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    big.save(ico_path, format="ICO", sizes=sizes)

    # Default disguise preset (tray / window icon).
    big.resize((256, 256), Image.LANCZOS).save(ROOT / "assets" / "tray_icon.png")
    big.save(ROOT / "assets" / "tray_icon.ico", format="ICO", sizes=sizes)

    print("wrote", png_path)
    print("wrote", ico_path)
    print("wrote assets/tray_icon.png and assets/tray_icon.ico")


if __name__ == "__main__":
    main()
