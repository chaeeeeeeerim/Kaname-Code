#!/usr/bin/env python3
"""Gera os ícones do Kaname Code (APK adaptativo + legado + ICO do EXE)
a partir do MESMO símbolo do Claude que o app usa por dentro
(path "anthropic" de client/src/components/providerIcons.ts), na cor
de cada preset do App Preferences, sobre o fundo escuro do app.

Saídas:
- android res: drawable/ic_foreground_<slug>.xml (vetor),
  mipmap-anydpi-v26/ic_launcher_<slug>.xml (adaptativo),
  mipmap-<densidade>/ic_launcher_<slug>.png (legado API 24/25)
- app/icon-512.png + app/icon.webp (rosa, p/ bundle/ZIP de source)
- kaname-windows/src/icon.ico (rosa, vários tamanhos)
"""
import json
import math
import os
import re

from PIL import Image, ImageDraw

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPACE = f"{REPO}/space"
APK = REPO
WIN = f"{REPO}/windows"
BG = (26, 26, 25)  # --bg do tema escuro (#1a1a19)

PRESETS = [
    ("rosa", "#f27dab"),
    ("violeta", "#a78bfa"),
    ("azul", "#60a5fa"),
    ("ciano", "#22d3ee"),
    ("verde", "#34d399"),
    ("amarelo", "#fbbf24"),
    ("laranja", "#fb923c"),
    ("vermelho", "#f87171"),
]


def claude_path() -> str:
    src = open(f"{SPACE}/client/src/components/providerIcons.ts").read()
    m = re.search(r'"anthropic": \{[^}]*paths: \["([^"]+)"\]', src)
    assert m, "path anthropic não encontrado"
    return m.group(1)


TOKEN = re.compile(r"[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?")


def arc_points(x1, y1, rx, ry, rot_deg, large, sweep, x2, y2, steps=24):
    """Amostra um arco SVG (endpoint -> centro), devolve pontos."""
    if rx == 0 or ry == 0:
        return [(x2, y2)]
    phi = math.radians(rot_deg % 360)
    cos_p, sin_p = math.cos(phi), math.sin(phi)
    dx, dy = (x1 - x2) / 2, (y1 - y2) / 2
    x1p = cos_p * dx + sin_p * dy
    y1p = -sin_p * dx + cos_p * dy
    rx, ry = abs(rx), abs(ry)
    lam = x1p**2 / rx**2 + y1p**2 / ry**2
    if lam > 1:
        rx *= math.sqrt(lam)
        ry *= math.sqrt(lam)
    num = rx**2 * ry**2 - rx**2 * y1p**2 - ry**2 * x1p**2
    den = rx**2 * y1p**2 + ry**2 * x1p**2
    co = math.sqrt(max(0.0, num / den)) if den else 0.0
    if large == sweep:
        co = -co
    cxp = co * rx * y1p / ry
    cyp = -co * ry * x1p / rx
    cx = cos_p * cxp - sin_p * cyp + (x1 + x2) / 2
    cy = sin_p * cxp + cos_p * cyp + (y1 + y2) / 2

    def angle(ux, uy, vx, vy):
        d = math.hypot(ux, uy) * math.hypot(vx, vy)
        a = math.acos(max(-1.0, min(1.0, (ux * vx + uy * vy) / d))) if d else 0.0
        return -a if ux * vy - uy * vx < 0 else a

    theta1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
    dtheta = angle(
        (x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry
    )
    if not sweep and dtheta > 0:
        dtheta -= 2 * math.pi
    elif sweep and dtheta < 0:
        dtheta += 2 * math.pi
    pts = []
    for i in range(1, steps + 1):
        t = theta1 + dtheta * i / steps
        ex, ey = rx * math.cos(t), ry * math.sin(t)
        pts.append((cos_p * ex - sin_p * ey + cx, sin_p * ex + cos_p * ey + cy))
    pts[-1] = (x2, y2)
    return pts


def parse_path(d: str):
    """SVG path (M/L/H/V/l/h/v/a/z) -> lista de polígonos [(x,y),...]."""
    tokens = TOKEN.findall(d)
    i = 0
    cmd = None
    x = y = sx = sy = 0.0
    polys, poly = [], []

    def num():
        nonlocal i
        v = float(tokens[i])
        i += 1
        return v

    while i < len(tokens):
        if re.fullmatch(r"[A-Za-z]", tokens[i]):
            cmd = tokens[i]
            i += 1
            if cmd in "Zz":
                if poly:
                    polys.append(poly)
                    poly = []
                x, y = sx, sy
                continue
        assert cmd, "path sem comando"
        if cmd in "Mm":
            nx, ny = num(), num()
            if cmd == "m":
                nx, ny = x + nx, y + ny
            if poly:
                polys.append(poly)
            x, y = sx, sy = nx, ny
            poly = [(x, y)]
            cmd = "L" if cmd == "M" else "l"
        elif cmd in "Ll":
            nx, ny = num(), num()
            if cmd == "l":
                nx, ny = x + nx, y + ny
            x, y = nx, ny
            poly.append((x, y))
        elif cmd in "Hh":
            nx = num()
            x = x + nx if cmd == "h" else nx
            poly.append((x, y))
        elif cmd in "Vv":
            ny = num()
            y = y + ny if cmd == "v" else ny
            poly.append((x, y))
        elif cmd in "Aa":
            rx, ry, rot = num(), num(), num()
            # flags do arco são 1 dígito cada e podem vir grudadas ("01")
            flag_token = tokens[i]
            i += 1
            if re.fullmatch(r"[01]{2}", flag_token):
                large, sweep = int(flag_token[0]), int(flag_token[1])
            else:
                large = int(flag_token)
                sweep = int(num())
            nx, ny = num(), num()
            if cmd == "a":
                nx, ny = x + nx, y + ny
            poly.extend(arc_points(x, y, rx, ry, rot, large, sweep, nx, ny))
            x, y = nx, ny
        else:
            raise ValueError(f"comando SVG não suportado: {cmd}")
    if poly:
        polys.append(poly)
    return polys


POLYS = parse_path(claude_path())
xs = [p[0] for poly in POLYS for p in poly]
ys = [p[1] for poly in POLYS for p in poly]
print(f"polígonos={len(POLYS)} bbox x[{min(xs):.2f},{max(xs):.2f}] y[{min(ys):.2f},{max(ys):.2f}]")


def hex_rgb(h):
    return tuple(int(h[i : i + 2], 16) for i in (1, 3, 5))


def render(size, color_hex, rounded=True, symbol_ratio=0.66):
    """Ícone quadrado: fundo escuro (arredondado) + símbolo centrado."""
    ss = 4
    img = Image.new("RGBA", (size * ss, size * ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if rounded:
        draw.rounded_rectangle(
            [0, 0, size * ss - 1, size * ss - 1],
            radius=int(size * ss * 0.22),
            fill=BG + (255,),
        )
    else:
        draw.rectangle([0, 0, size * ss, size * ss], fill=BG + (255,))
    span = size * ss * symbol_ratio
    off = (size * ss - span) / 2
    scale = span / 24.0
    for poly in POLYS:
        pts = [(off + px * scale, off + py * scale) for px, py in poly]
        draw.polygon(pts, fill=hex_rgb(color_hex) + (255,))
    return img.resize((size, size), Image.LANCZOS)


def vector_foreground(color_hex):
    """Foreground do ícone adaptativo: viewport 108, símbolo ~64dp
    centrado (dentro da zona segura de 66dp), path já transformado."""
    span, off = 64.0, (108 - 64) / 2
    scale = span / 24.0
    parts = []
    for poly in POLYS:
        pts = [(off + px * scale, off + py * scale) for px, py in poly]
        parts.append(
            "M" + "L".join(f"{px:.2f},{py:.2f}" for px, py in pts) + "Z"
        )
    path = "".join(parts)
    return f"""<?xml version="1.0" encoding="utf-8"?>
<!-- Símbolo do Claude na cor {color_hex} (mesmo path do app). -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="{color_hex}"
        android:pathData="{path}" />
</vector>
"""


def adaptive_icon(slug):
    return f"""<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_foreground_{slug}" />
</adaptive-icon>
"""


def main():
    res = f"{REPO}/android/app/src/main/res"
    os.makedirs(f"{res}/drawable", exist_ok=True)
    os.makedirs(f"{res}/mipmap-anydpi-v26", exist_ok=True)
    os.makedirs(f"{res}/values", exist_ok=True)
    densities = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    for slug, hex_color in PRESETS:
        open(f"{res}/drawable/ic_foreground_{slug}.xml", "w").write(
            vector_foreground(hex_color)
        )
        open(f"{res}/mipmap-anydpi-v26/ic_launcher_{slug}.xml", "w").write(
            adaptive_icon(slug)
        )
        for density, px in densities.items():
            os.makedirs(f"{res}/mipmap-{density}", exist_ok=True)
            render(px, hex_color).save(
                f"{res}/mipmap-{density}/ic_launcher_{slug}.png"
            )
        # padrão (rosa) também como ic_launcher genérico
        if slug == "rosa":
            open(f"{res}/mipmap-anydpi-v26/ic_launcher.xml", "w").write(
                adaptive_icon("rosa")
            )
            open(f"{res}/mipmap-anydpi-v26/ic_launcher_round.xml", "w").write(
                adaptive_icon("rosa")
            )
            for density, px in densities.items():
                render(px, hex_color).save(
                    f"{res}/mipmap-{density}/ic_launcher.png"
                )
                render(px, hex_color).save(
                    f"{res}/mipmap-{density}/ic_launcher_round.png"
                )
    open(f"{res}/values/ic_launcher_background.xml", "w").write(
        """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#1a1a19</color>
</resources>
"""
    )
    # bundle standalone / ZIP de source / EXE: rosa
    icon512 = render(512, "#f27dab")
    icon512.save(f"{APK}/standalone/app/icon-512.png")
    icon512.save(f"{APK}/standalone/app/icon.webp", "WEBP", quality=92)
    sizes = [16, 24, 32, 48, 64, 128, 256]
    render(256, "#f27dab").save(
        f"{WIN}/src/icon.ico", format="ICO", sizes=[(s, s) for s in sizes]
    )
    print("ícones gerados:", ", ".join(s for s, _ in PRESETS))
    print("ico tamanhos:", sizes)


if __name__ == "__main__":
    main()
