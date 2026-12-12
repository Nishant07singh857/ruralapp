#!/usr/bin/env python3
"""Self-hosted Indic typeface subsets (10/10 GAPS, brand/perf).

Subsets Noto Sans (OFL 1.1) Regular+Bold per Indic script to woff2 in
public/fonts/, @font-face in globals.css with font-display: swap and
per-script unicode-range; layout preloads only latin+devanagari. Only the active
script's subset is downloaded by the browser; Latin is its own subset.

Why self-host: rural users on patchy 4G must not depend on Google Fonts
at runtime, and low-end Androids ship inconsistent Indic coverage
(tofu boxes for Malayalam/Oriya on some OEM builds). Subsets keep each
script ~15-45 KB woff2 instead of ~200 KB+ full TTFs.

Re-run when adding a language/script:
  python3 scripts/subset-fonts.py [--src /usr/share/fonts/truetype/noto]
Requires fonttools (pip install fonttools brotli). Source fonts: Noto
Sans family, SIL Open Font License 1.1 — keep public/fonts/OFL.txt.
"""
import argparse
import os
import subprocess
import sys

# script -> (font file stem, unicode ranges to keep)
SCRIPTS = {
    "latin": ("NotoSans", "U+0000-00FF,U+2000-206F,U+20A0-20BF,U+2190-21FF"),
    "devanagari": ("NotoSansDevanagari", "U+0900-097F,U+A8E0-A8FF,U+1CD0-1CFF"),
    "bengali": ("NotoSansBengali", "U+0980-09FF"),
    "tamil": ("NotoSansTamil", "U+0B80-0BFF"),
    "telugu": ("NotoSansTelugu", "U+0C00-0C7F"),
    "kannada": ("NotoSansKannada", "U+0C80-0CFF"),
    "malayalam": ("NotoSansMalayalam", "U+0D00-0D7F"),
    "gujarati": ("NotoSansGujarati", "U+0A80-0AFF"),
    "gurmukhi": ("NotoSansGurmukhi", "U+0A00-0A7F"),
    "oriya": ("NotoSansOriya", "U+0B00-0B7F"),
}
WEIGHTS = {"Regular": 400, "Bold": 700}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="/usr/share/fonts/truetype/noto")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "public", "fonts"))
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    total = 0
    for script, (stem, unicodes) in SCRIPTS.items():
        for weight_name, weight in WEIGHTS.items():
            src = os.path.join(args.src, f"{stem}-{weight_name}.ttf")
            if not os.path.exists(src):
                print(f"SKIP missing {src}")
                continue
            out = os.path.join(args.out, f"noto-{script}-{weight}.woff2")
            subprocess.run(
                [sys.executable, "-m", "fontTools.subset", src,
                 f"--output-file={out}", "--flavor=woff2",
                 f"--unicodes={unicodes}",
                 "--layout-features=kern,liga,ccmp,locl,mark,mkmk,abvm,blwm,akhn,rphf,half,vatu,cjct,pres,abvs,blws,psts,haln",
                 "--no-hinting", "--desubroutinize"],
                check=True, capture_output=True, text=True,
            )
            size = os.path.getsize(out)
            total += size
            print(f"{os.path.basename(out):28s} {size/1024:6.1f} KB")
    print(f"total {total/1024:.0f} KB across {len(SCRIPTS)*len(WEIGHTS)} subsets (browser downloads only needed scripts)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
