#!/usr/bin/env python3
"""Inline fonts, styles and scripts of mockup/src into one self-contained HTML file."""
import base64
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
SRC = HERE / "src"
FONTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None

faces = []
if FONTS:
    for fam, pkg, weights in (("Outfit", "outfit", (400, 500, 600, 700)), ("JetBrains Mono", "jetbrains-mono", (400, 500))):
        for w in weights:
            f = FONTS / pkg / "files" / f"{pkg}-latin-{w}-normal.woff2"
            data = base64.b64encode(f.read_bytes()).decode()
            faces.append(
                f"@font-face{{font-family:'{fam}';font-style:normal;font-weight:{w};font-display:swap;"
                f"src:url(data:font/woff2;base64,{data}) format('woff2')}}"
            )

html = (SRC / "index.html").read_text()
html = html.replace("/*__FONTS__*/", "\n".join(faces))
html = html.replace("/*__STYLES__*/", (SRC / "styles.css").read_text())
html = html.replace("/*__SCRIPT__*/", (SRC / "model.js").read_text() + "\n" + (SRC / "ui.js").read_text())
out = HERE / "bluebanquise-ui-mockup.html"
out.write_text(html)
print(f"{out} ({out.stat().st_size // 1024} KiB, {len(faces)} font faces)")
