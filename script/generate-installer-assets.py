#!/usr/bin/env python3
"""Generate the branded Inno Setup assets under installer/assets/.

Run with:  python script/generate-installer-assets.py
Requires:  Pillow (python -m pip install pillow)
"""
import io
import os
import struct

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ASSETS = os.path.join(ROOT, "installer", "assets")
os.makedirs(ASSETS, exist_ok=True)

WHITE = (244, 244, 245)
MINT = (94, 234, 212)
DARK = (23, 24, 28)
TEAL = (13, 148, 136)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def rgba(c, a=255):
    return (c[0], c[1], c[2], a)


def rounded_rect_mask(size, radius):
    mask = __import__("PIL.Image", fromlist=["Image"]).new("L", (size, size), 0)
    from PIL import ImageDraw

    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return mask


def draw_glyph(d, cx, cy, scale, size, stem_color, diag_color, node_stem_color, node_diag_color, hole_color):
    from PIL import ImageDraw

    def p(x, y):
        return (int((x - 512) * scale * size / 1024 + cx), int((y - 512) * scale * size / 1024 + cy))

    lw = max(1, round(116 * scale * size / 1024))
    tl, bl, tr, br = p(318, 300), p(318, 724), p(706, 300), p(706, 724)
    d.line([tl, bl], fill=stem_color, width=lw)
    d.line([tr, br], fill=stem_color, width=lw)
    d.line([tl, br], fill=diag_color, width=lw)
    r = round(86 * scale * size / 1024)
    r2 = round(28 * scale * size / 1024)
    for pt, col in ((tl, node_stem_color), (bl, node_stem_color), (tr, node_stem_color), (br, node_diag_color)):
        d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=col)
    for pt in (tl, bl, tr, br):
        d.ellipse([pt[0] - r2, pt[1] - r2, pt[0] + r2, pt[1] + r2], fill=hole_color)


def setup_badge(size):
    from PIL import Image, ImageDraw

    SS = 2
    W = size * SS
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    grad = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for y in range(W):
        t = y / (W - 1)
        gd.line([(0, y), (W, y)], fill=rgba(lerp((110, 243, 224), (45, 212, 191), t)))
    mask = rounded_rect_mask(W, round(W * 0.24))
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(
        [round(W * 0.02), round(W * 0.02), W - 1 - round(W * 0.02), W - 1 - round(W * 0.02)],
        radius=round(W * 0.22),
        outline=rgba((255, 255, 255), 80),
        width=max(1, round(W * 0.012)),
    )
    draw_glyph(
        d,
        W / 2,
        W / 2,
        1.0,
        W,
        stem_color=rgba(DARK),
        diag_color=rgba(TEAL),
        node_stem_color=rgba(DARK),
        node_diag_color=rgba(TEAL),
        hole_color=rgba(MINT),
    )
    return img.resize((size, size), Image.LANCZOS)


def app_icon(size):
    from PIL import Image, ImageDraw

    SS = 2
    W = size * SS
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    grad = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for y in range(W):
        t = y / (W - 1)
        gd.line([(0, y), (W, y)], fill=rgba(lerp((35, 40, 51), (13, 15, 20), t)))
    mask = rounded_rect_mask(W, round(W * 0.219))
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(
        [round(W * 0.016), round(W * 0.016), W - 1 - round(W * 0.016), W - 1 - round(W * 0.016)],
        radius=round(W * 0.203),
        outline=rgba((255, 255, 255), 23),
        width=max(1, round(W * 0.01)),
    )
    draw_glyph(
        d,
        W / 2,
        W / 2,
        1.0,
        W,
        stem_color=rgba(WHITE),
        diag_color=rgba(MINT),
        node_stem_color=rgba(WHITE),
        node_diag_color=rgba(MINT),
        hole_color=rgba(DARK),
    )
    return img.resize((size, size), Image.LANCZOS)


def wizard_large(width, height):
    from PIL import Image, ImageDraw, ImageFont
    import math

    SS = 2
    W, H = width * SS, height * SS
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / (H - 1)
        d.line([(0, y), (W, y)], fill=rgba(lerp((28, 33, 43), (12, 14, 18), t)))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for r in range(round(220 * SS), 0, -4 * SS):
        alpha = max(1, int(8 * (1 - r / (220 * SS))))
        gd.ellipse([int(W * 0.22) - r, int(H * 0.16) - r, int(W * 0.22) + r, int(H * 0.16) + r], fill=rgba(MINT, alpha))
    img = Image.alpha_composite(img, glow)
    d = ImageDraw.Draw(img)
    net = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    nd = ImageDraw.Draw(net)
    nodes = [(0.10, 0.16), (0.86, 0.22), (0.20, 0.40), (0.88, 0.56), (0.12, 0.74), (0.76, 0.88), (0.50, 0.08), (0.40, 0.92)]
    for i, (x1, y1) in enumerate(nodes):
        for j, (x2, y2) in enumerate(nodes):
            if j <= i:
                continue
            dist = math.hypot(x1 - x2, y1 - y2)
            if dist < 0.42:
                nd.line([(x1 * W, y1 * H), (x2 * W, y2 * H)], fill=rgba(WHITE, 16), width=max(1, 2 * SS))
    for x, y in nodes:
        r = 6 * SS
        nd.ellipse([x * W - r, y * H - r, x * W + r, y * H + r], fill=rgba(MINT, 42))
    img = Image.alpha_composite(img, net)
    d = ImageDraw.Draw(img)

    logo_size = round(W * 0.26)
    logo = app_icon(logo_size // SS).resize((logo_size, logo_size), __import__("PIL.Image", fromlist=["Image"]).LANCZOS)
    img.alpha_composite(logo, ((W - logo.width) // 2, round(H * 0.10)))
    d = ImageDraw.Draw(img)

    def text_center(text, y, font_path, size_pt, fill, spacing=0):
        font = ImageFont.truetype(font_path, int(size_pt * SS))
        if spacing:
            total = sum(d.textlength(ch, font=font) for ch in text) + spacing * SS * (len(text) - 1)
            x = (W - total) / 2
            for ch in text:
                d.text((x, y), ch, font=font, fill=fill)
                x += d.textlength(ch, font=font) + spacing * SS
        else:
            d.text((W / 2, y), text, font=font, fill=fill, anchor="ma")

    bold = r"C:\Windows\Fonts\segoeuib.ttf"
    semibold = r"C:\Windows\Fonts\seguisb.ttf"
    regular = r"C:\Windows\Fonts\segoeui.ttf"
    text_center("NodeCode", round(H * 0.34), bold, round(H * 0.052), rgba(WHITE))
    text_center("S E T U P", round(H * 0.34) + round(0.052 * H * 1.25), semibold, round(H * 0.017), rgba(MINT), spacing=2)
    yline = round(H * 0.47)
    d.line([(W * 0.34, yline), (W * 0.66, yline)], fill=rgba(WHITE, 30), width=max(1, 2 * SS))
    text_center("AI coding workspace", round(H * 0.51), regular, round(H * 0.024), rgba((203, 209, 219)))
    text_center("github.com/OmniNodeCo/NodeCode", round(H * 0.92), regular, round(H * 0.016), rgba((130, 139, 153)))
    return img.resize((width, height), Image.LANCZOS)


def save_png(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, format="PNG")


def save_ico(img, path, sizes=(16, 24, 32, 48, 64, 128, 256)):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    entries = [io.BytesIO() for _ in sizes]
    for s, b in zip(sizes, entries):
        img.resize((s, s), __import__("PIL.Image", fromlist=["Image"]).LANCZOS).save(b, format="PNG")
        b.seek(0)
    data_list = [b.getvalue() for b in entries]
    header = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    directory = b""
    blobs = b""
    for s, data in zip(sizes, data_list):
        directory += struct.pack("<BBBBHHII", 0 if s >= 256 else s, 0 if s >= 256 else s, 0, 0, 1, 32, len(data), offset)
        blobs += data
        offset += len(data)
    with open(path, "wb") as f:
        f.write(header + directory + blobs)


# Setup logo ICO
badge = setup_badge(256)
save_ico(badge, os.path.join(ASSETS, "setup-logo.ico"))
save_png(badge, os.path.join(ASSETS, "setup-logo.png"))

# Wizard large (multi-DPI)
large_sizes = [(202, 386), (269, 515), (336, 643), (403, 772), (430, 824), (498, 953), (534, 1022)]
for w, h in large_sizes:
    save_png(wizard_large(w, h), os.path.join(ASSETS, f"wizard-large-{w}x{h}.png"))

# Wizard small (multi-DPI)
small_sizes = [58, 77, 97, 116, 124, 143, 159]
for s in small_sizes:
    save_png(setup_badge(s), os.path.join(ASSETS, f"wizard-small-{s}x{s}.png"))

print("generated installer assets in", ASSETS)
