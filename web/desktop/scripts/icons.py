"""The desktop app's icons (build/), from the web app's (web/frontend/public/icons/icon-512.png).

  icon.png, icon.ico   the app (Linux, Windows)
  icon-mac.png         the app on macOS: the icon inside Apple's grid (824 of 1024), as macOS draws others
  file.png, .ico, .icns  an OpenVSP model (.vsp3): a page with the icon on it (and the web app's
                       icons/file-256.png, for its file handler)

Run with Pillow: python scripts/icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent.parent
SRC = HERE.parent / 'frontend' / 'public' / 'icons' / 'icon-512.png'
OUT = HERE / 'build'
ICO_SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]


def shadowed(canvas: int, art: Image.Image, box: tuple[int, int, int, int], blur: int, alpha: int) -> Image.Image:
    """art pasted in box on a transparent canvas, over a soft shadow of its own shape."""
    out = Image.new('RGBA', (canvas, canvas), (0, 0, 0, 0))
    shadow = Image.new('RGBA', (canvas, canvas), (0, 0, 0, 0))
    mask = art.split()[3].point(lambda a: a * alpha // 255)
    shadow.paste((0, 0, 0, 255), (box[0], box[1] + blur // 2), mask)
    out.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(blur)))
    out.alpha_composite(art, (box[0], box[1]))
    return out


def main() -> None:
    OUT.mkdir(exist_ok=True)
    icon = Image.open(SRC).convert('RGBA')

    icon.save(OUT / 'icon.png')
    icon.save(OUT / 'icon.ico', sizes=ICO_SIZES)

    body = icon.resize((824, 824), Image.LANCZOS)
    shadowed(1024, body, (100, 100, 924, 924), 20, 110).save(OUT / 'icon-mac.png')

    # A page with a folded corner, the icon on it
    n = 1024
    page = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(page)
    left, top, right, bottom, fold = 172, 60, 852, 964, 200
    outline = [(left, top), (right - fold, top), (right, top + fold), (right, bottom), (left, bottom)]
    d.rounded_rectangle((left, top, right, bottom), radius=36, fill=(244, 244, 244, 255))
    d.polygon([(right - fold, top - 1), (right + 1, top - 1), (right + 1, top + fold)], fill=(0, 0, 0, 0))
    d.polygon([(right - fold, top), (right - fold, top + fold), (right, top + fold)], fill=(206, 206, 206, 255))
    d.line(outline + [outline[0]], fill=(190, 190, 190, 255), width=6)
    art = icon.resize((520, 520), Image.LANCZOS)
    page.alpha_composite(art, ((n - 520) // 2, 330))
    file = shadowed(n, page, (0, 0, n, n), 16, 70)
    file.resize((512, 512), Image.LANCZOS).save(OUT / 'file.png')
    file.save(OUT / 'file.ico', sizes=ICO_SIZES)
    file.save(OUT / 'file.icns')
    # The web app installed from a browser gets it too, for its .vsp3 file handler (manifest.webmanifest)
    file.resize((256, 256), Image.LANCZOS).save(SRC.parent / 'file-256.png')


if __name__ == '__main__':
    main()
