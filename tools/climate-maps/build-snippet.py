"""Write the Squarespace Code Block and a local preview for <climate-compare>.

Usage: python3 tools/climate-maps/build-snippet.py <version>
The copy lives in private/climate-copy.json (git-ignored: it is the reasoning
shown on the password-protected Planet A page), so both outputs go in private/.
"""
import html
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VERSION = sys.argv[1] if len(sys.argv) > 1 else "1.5.0"
CDN = f"https://cdn.jsdelivr.net/gh/Hark-A-Clark/portfolio-cards@{VERSION}"
copy = json.loads((ROOT / "private" / "climate-copy.json").read_text())


def e(text):
    # Accented letters (ö, í) are written as HTML character codes so the snippet
    # is plain ASCII: a clipboard or editor that guesses the wrong encoding
    # can't turn "Köppen" into "K√∂ppen" (this happened with 1.5.0).
    return html.escape(text).encode('ascii', 'xmlcharrefreplace').decode('ascii')


def slots(region, prefix=""):
    c = copy[region]
    parts = [f'  <h3 slot="{prefix}title">{e(c["title"])}</h3>',
             f'  <p slot="{prefix}intro">{e(c["intro"])}</p>']
    for key in ("caption-a", "caption-b"):
        if key in c:
            parts.append(f'  <p slot="{prefix}{key}">{e(c[key])}</p>')
    return parts


def element(src_base):
    """One card: United States / World tabs and a USDA / Köppen / Compare picker."""
    parts = [f'<climate-compare region="both" src-base="{src_base}">']
    parts += slots("us", "us-") + slots("world", "world-")
    parts.append("</climate-compare>")
    return "\n".join(parts)


STYLE = """<style>
  climate-compare { margin: 0 0 32px; }
  climate-compare:not(:defined) { display: block; min-height: 520px; border-radius: 20px; background: #fff; border: 1px solid rgba(24,42,57,.12); }
  climate-compare:not(:defined) > * { visibility: hidden; }
</style>"""

block = "\n".join([STYLE, f'<script src="{CDN}/climate-compare.min.js" defer></script>',
                   element(f"{CDN}/media/climate/")]) + "\n"
(ROOT / "private" / "squarespace-climate-compare.html").write_text(block)

preview = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Climate compare (private preview)</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Young+Serif&family=Roboto:wght@400;500;600;700&display=swap">
<style>
  :root {{ --heading-font-font-family: "Young Serif", Georgia, serif; --body-font-font-family: Roboto, system-ui, sans-serif;
    --paragraphMediumColor: #182a39; --siteBackgroundColor: hsla(186.67, 36%, 95.1%, 1); --primary-button-rounded-border-top-left-radius: 45px; }}
  body {{ margin: 0; background: var(--siteBackgroundColor); color: #182a39; font-family: var(--body-font-font-family); }}
  .page {{ max-width: 1180px; margin: 0 auto; padding: 40px clamp(16px, 4vw, 40px) 80px; }}
</style>
{STYLE}
<script src="/climate-compare.js" defer></script>
</head><body><main class="page">
{element("/media/climate/")}
</main></body></html>
"""
(ROOT / "private" / "climate-preview.html").write_text(preview)
print("wrote private/squarespace-climate-compare.html and private/climate-preview.html for", VERSION)
