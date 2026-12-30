#!/usr/bin/env python3
"""Render crisp 256x256 icon + 1280x720 preview banner for ZeroMermaid Studio."""
import pathlib
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
MKT = ROOT / "vscode" / "marketplace"
MKT.mkdir(parents=True, exist_ok=True)


def _font(size: int, bold: bool = False):
    c = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    return ImageFont.truetype(c, size) if pathlib.Path(c).is_file() else ImageFont.load_default()


# 1. 256x256 crisp Marketplace PNG icon
img = Image.new("RGBA", (256, 256), (11, 17, 32, 255))
d = ImageDraw.Draw(img)
d.rounded_rectangle([26, 40, 114, 92], radius=12, fill=(17, 24, 39, 255), outline=(56, 189, 248, 255), width=6)
d.rounded_rectangle([140, 102, 230, 154], radius=12, fill=(17, 24, 39, 255), outline=(34, 197, 94, 255), width=6)
d.rounded_rectangle([26, 164, 114, 216], radius=12, fill=(17, 24, 39, 255), outline=(245, 158, 11, 255), width=6)
d.line([(114, 66), (185, 66), (185, 102)], fill=(125, 211, 252, 255), width=6)
d.line([(185, 154), (185, 190), (114, 190)], fill=(134, 239, 172, 255), width=6)
d.rectangle([42, 59, 98, 73], fill=(56, 189, 248, 255))
d.rectangle([156, 121, 214, 135], fill=(34, 197, 94, 255))
d.rectangle([42, 183, 98, 197], fill=(245, 158, 11, 255))
img.save(MKT / "icon-256x256.png", "PNG")

# 2. 1280x720 preview banner (generous header breathing room!)
shot = Image.new("RGB", (1280, 720), (11, 17, 32))
sd = ImageDraw.Draw(shot)
sd.rectangle([0, 0, 1280, 58], fill=(17, 24, 39))
sd.text((28, 18), "ZeroMermaid Studio — architecture.mmd  |  0 Login · 0 AI Bloat · 100% Offline", fill=(248, 250, 252), font=_font(18, True))
sd.rounded_rectangle([970, 14, 1252, 44], radius=14, fill=(2, 132, 199))
pill_txt = "FREE · ZERO LOGIN · SARIF"
pill_font = _font(13, True)
pb = sd.textbbox((0, 0), pill_txt, font=pill_font)
px = 970 + ((1252 - 970) - (pb[2] - pb[0])) / 2 - pb[0]
py = 14 + ((44 - 14) - (pb[3] - pb[1])) / 2 - pb[1]
sd.text((px, py), pill_txt, fill=(255, 255, 255), font=pill_font)

# Left code pane
sd.rounded_rectangle([28, 80, 500, 620], radius=10, fill=(17, 24, 39), outline=(51, 65, 85))
sd.text((48, 98), "Input: Mermaid / SQL DDL / OpenAPI 3.x", fill=(56, 189, 248), font=_font(15, True))
code_txt = (
    "erDiagram\n"
    "  CUSTOMERS {\n"
    "    BIGINT id PK\n"
    "    TEXT email UK\n"
    "  }\n"
    "  ORDERS {\n"
    "    BIGINT id PK\n"
    "    BIGINT customer_id FK\n"
    "    NUMERIC amount_eur\n"
    "  }\n"
    "  INVOICES {\n"
    "    BIGINT id PK\n"
    "    BIGINT order_id FK\n"
    "    TEXT xrechnung_status\n"
    "  }\n"
    "  CUSTOMERS ||--o{ ORDERS : places\n"
    "  ORDERS ||--o{ INVOICES : bills"
)
sd.multiline_text((48, 138), code_txt, fill=(203, 213, 225), font=_font(14), spacing=9)

# Right rendered SVG-style pane
sd.rounded_rectangle([524, 80, 1252, 620], radius=10, fill=(15, 23, 42), outline=(51, 65, 85))
sd.text((544, 98), "Offline Preview  (Max W: 1200 px · Max H: 900 px — Azure DevOps / Confluence Safe)", fill=(134, 239, 172), font=_font(14, True))

def ent_box(x, y, title, rows, accent):
    h = 40 + len(rows) * 28 + 14
    sd.rounded_rectangle([x, y, x + 280, y + h], radius=8, fill=(17, 24, 39), outline=accent, width=2)
    sd.rounded_rectangle([x, y, x + 280, y + 36], radius=8, fill=accent)
    sd.rectangle([x, y + 20, x + 280, y + 36], fill=accent)
    sd.text((x + 14, y + 9), title, fill=(11, 17, 32), font=_font(15, True))
    for i, r in enumerate(rows):
        sd.text((x + 14, y + 48 + i * 28), r, fill=(226, 232, 240), font=_font(14))
    return (x, y, 280, h)

b1 = ent_box(560, 150, "CUSTOMERS", ["BIGINT  id  PK", "TEXT    email  UK"], (56, 189, 248))
b2 = ent_box(930, 150, "ORDERS", ["BIGINT  id  PK", "BIGINT  customer_id  FK", "NUMERIC amount_eur"], (34, 197, 94))
b3 = ent_box(745, 380, "INVOICES", ["BIGINT  id  PK", "BIGINT  order_id  FK", "TEXT    xrechnung_status"], (245, 158, 11))
sd.line([(840, 205), (930, 205)], fill=(125, 211, 252), width=3)
sd.text((860, 182), "places", fill=(148, 163, 184), font=_font(12))
sd.line([(1070, 288), (1070, 336), (885, 336), (885, 380)], fill=(134, 239, 172), width=3)
sd.text((958, 314), "bills", fill=(148, 163, 184), font=_font(12))

# Bottom status bar
sd.rounded_rectangle([28, 642, 1252, 694], radius=8, fill=(17, 24, 39), outline=(51, 65, 85))
sd.text((48, 659), "LINT: 0 errors · 0 warnings   |   XSS click-URI guard: PASS   |   CLI: zeromermaid-ci --format sarif --max-width 1200 docs/", fill=(74, 222, 128), font=_font(14, True))
shot.save(MKT / "preview-dashboard-1280x720.png", "PNG")
print("ASSETS_OK:", (MKT / "icon-256x256.png").stat().st_size, (MKT / "preview-dashboard-1280x720.png").stat().st_size)
