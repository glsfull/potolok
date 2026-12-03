"""Логотип «Натяжные потолки» в кривых — для брендбука этапа 3 (F3, задача #19).

Знак — тот же, что на заглушке и в теме (site/stub/public_html/assets/img/logo.svg), направление A
«Световая линия» (docs/stage-1/logotip.md). Надпись — Manrope (SIL OFL 1.1, файлы темы), переведена
в кривые: файлам для типографии и подрядчиков не нужен шрифт.

    python3 -m venv /tmp/ftv && /tmp/ftv/bin/pip install fonttools brotli
    /tmp/ftv/bin/python -I experiments/build_logo_svg.py      # из корня репозитория

Пишет site/design/logo/*.svg. Кернинг не применяется (в надписи нет пар, которым он нужен заметно).
"""
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "site/staging/theme/potolki/fonts"
OUT = ROOT / "site/design/logo"

INK, PAPER, LED, CTA, TILE = "#161A20", "#F6F4F0", "#FFC76A", "#F2A93B", "#1A1F26"


def load(weight):
    fonts = []
    for name in ("manrope-cyrillic-wght-normal.woff2", "manrope-latin-wght-normal.woff2"):
        f = TTFont(FONTS / name)
        f.flavor = None
        fonts.append(instancer.instantiateVariableFont(f, {"wght": weight}))
    return fonts


def text_path(fonts, text, size, x0, baseline, tracking=0.0):
    """Строка → d-путь SVG и ширина. Глиф берётся из первого шрифта, где он есть."""
    d, x = [], x0
    for ch in text:
        for f in fonts:
            gname = f.getBestCmap().get(ord(ch))
            if gname:
                break
        else:
            raise SystemExit(f"нет глифа для {ch!r}")
        upm = f["head"].unitsPerEm
        k = size / upm
        gs = f.getGlyphSet()
        pen = SVGPathPen(gs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
        gs[gname].draw(TransformPen(pen, (k, 0, 0, -k, x, baseline)))
        if pen.getCommands():
            d.append(pen.getCommands())
        x += f["hmtx"][gname][0] * k + tracking * size
    return " ".join(d), x - x0 - tracking * size


def mark(variant):
    """Знак 40×40: плитка и три линии (верхняя 24, средняя 18 — свет, нижняя 12)."""
    if variant == "main":
        return (f'<rect width="40" height="40" rx="10" fill="{TILE}"/>'
                f'<path d="M8 13h24" stroke="{PAPER}" stroke-width="2.5" stroke-linecap="round"/>'
                f'<path d="M11 20h18" stroke="{LED}" stroke-width="3" stroke-linecap="round"/>'
                f'<path d="M14 27h12" stroke="{PAPER}" stroke-opacity=".35" stroke-width="2.5" stroke-linecap="round"/>')
    if variant == "light":  # на тёмном фоне, где графитовая плитка теряется
        return (f'<rect width="40" height="40" rx="10" fill="{PAPER}"/>'
                f'<path d="M8 13h24" stroke="{INK}" stroke-width="2.5" stroke-linecap="round"/>'
                f'<path d="M11 20h18" stroke="{CTA}" stroke-width="3" stroke-linecap="round"/>'
                f'<path d="M14 27h12" stroke="{INK}" stroke-opacity=".35" stroke-width="2.5" stroke-linecap="round"/>')
    color = "#000000" if variant == "black" else "#FFFFFF"
    # монохром и однокрасочная печать: без полупрозрачности, нижняя линия тоньше
    return (f'<rect x="1" y="1" width="38" height="38" rx="9" fill="none" stroke="{color}" stroke-width="2"/>'
            f'<path d="M8 13h24" stroke="{color}" stroke-width="2.5" stroke-linecap="round"/>'
            f'<path d="M11 20h18" stroke="{color}" stroke-width="3.5" stroke-linecap="round"/>'
            f'<path d="M14 27h12" stroke="{color}" stroke-width="1.5" stroke-linecap="round"/>')


def svg(w, h, body, title):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.1f} {h}" width="{w * 4:.0f}" height="{h * 4}" role="img">'
            f'<title>{title}</title>{body}</svg>\n')


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    bold, medium = load(800), load(500)
    name_d, name_w = text_path(bold, "Натяжные потолки", 17, 52, 19.5, -0.01)
    site_d, site_w = text_path(medium, "Natyazhnyye-potolki.ru", 10.5, 52.5, 33)
    width = 52 + max(name_w, site_w) + 1
    variants = {
        "": ("main", INK, "#5A6270"),
        "-dark": ("main", PAPER, "#A9B0BB"),
        "-light": ("light", PAPER, "#A9B0BB"),
        "-mono-black": ("black", "#000000", "#000000"),
        "-mono-white": ("white", "#FFFFFF", "#FFFFFF"),
    }
    for suffix, (m, c1, c2) in variants.items():
        (OUT / f"logo-mark{suffix}.svg").write_text(svg(40, 40, mark(m), "Натяжные потолки — знак"), encoding="utf-8")
        body = mark(m) + f'<path fill="{c1}" d="{name_d}"/><path fill="{c2}" d="{site_d}"/>'
        (OUT / f"logo{suffix}.svg").write_text(svg(width, 40, body, "Натяжные потолки"), encoding="utf-8")
    (OUT / "logo-mark-dark.svg").unlink()  # знак на тёмном = основной знак
    for p in sorted(OUT.glob("*.svg")):
        print(p.relative_to(ROOT), p.stat().st_size)


if __name__ == "__main__":
    main()
