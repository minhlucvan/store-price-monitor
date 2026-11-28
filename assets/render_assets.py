"""Render Store assets: 5 actor icons, 5 README hero banners and an output preview, from AI art + code-rendered text.
Art (no text in it) lives in assets/src/: hero-art.png (16:9, subject right) and icon-art.png (1:1, centered).
Falls back to *-gemini.png versions if the Topview renders are missing.
Run: python assets/render_assets.py   (needs: pip install playwright && playwright install chromium)
Output: assets/out/icon-<name>.png (512x512), hero-<name>.png (1600x560), output-preview.png (1600x800)
"""
import asyncio
import base64
import html
import json
from pathlib import Path

HERE = Path(__file__).parent
SRC, OUT = HERE / "src", HERE / "out"

# name, icon tint (None = keep multicolor art), headline, sub, accent
VARIANTS = [
    ("store-price-monitor", None, "Store Price Monitor", "Any Shopify or WooCommerce store", "#7df0c0"),
    ("shopify-scraper", "#22d36a", "Shopify Price & Stock Feed", "Every product and variant, any Shopify store", "#5ff0a0"),
    ("woocommerce-scraper", "#8f6bff", "WooCommerce Price & Stock Feed", "Any store with the public Store API", "#b59bff"),
]


def art(name: str) -> str:
    for cand in (SRC / f"{name}.png", SRC / f"{name}-gemini.png"):
        if cand.exists():
            return base64.b64encode(cand.read_bytes()).decode()
    raise SystemExit(f"missing art: {name}.png")


BASE_CSS = """*{box-sizing:border-box;margin:0;padding:0}
body{background:#040918;color:#f4f7fc;font-family:-apple-system,"SF Pro Display","Inter","Helvetica Neue",Arial,sans-serif;overflow:hidden}"""


def icon_html(img: str, tint) -> str:
    # Crop to the centered subject. Variants: one-color tint via blend mode (keeps luminance, so the navy stays navy).
    overlay = f".t{{position:absolute;inset:0;background:{tint};mix-blend-mode:color}}" if tint else ""
    return f"""<!doctype html><meta charset=utf-8><style>{BASE_CSS}
body{{width:512px;height:512px;position:relative}}
.a{{position:absolute;inset:0;background:url(data:image/png;base64,{img}) 50% 47%/112% auto no-repeat}}
{overlay}
.v{{position:absolute;inset:0;background:radial-gradient(circle at 50% 48%,transparent 52%,rgba(4,9,24,.55) 100%)}}
</style><div class=a></div>{'<div class=t></div>' if tint else ''}<div class=v></div>"""


def hero_html(img: str, title: str, sub: str, accent: str) -> str:
    chips = "".join(f"<span>{c}</span>" for c in ["price drop", "back in stock", "new"])
    return f"""<!doctype html><meta charset=utf-8><style>{BASE_CSS}
body{{width:1600px;height:560px;position:relative}}
.bg{{position:absolute;right:-30px;top:-14px;width:1060px;height:596px;background:url(data:image/png;base64,{img}) center/cover no-repeat;
-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 30%);mask-image:linear-gradient(90deg,transparent 0,#000 30%)}}
.shade{{position:absolute;inset:0;background:linear-gradient(90deg,rgba(4,9,24,.92) 0%,rgba(4,9,24,.6) 42%,rgba(4,9,24,0) 64%)}}
.t{{position:absolute;left:96px;top:0;bottom:0;width:760px;display:flex;flex-direction:column;justify-content:center}}
.eb{{font-size:17px;letter-spacing:4px;text-transform:uppercase;color:{accent};font-weight:650}}
h1{{margin-top:18px;font-size:76px;line-height:1.0;letter-spacing:-2px;font-weight:750}}
.sub{{margin-top:20px;font-size:26px;color:#c3cee2}}
.chips{{margin-top:34px;display:flex;gap:12px}}
.chips span{{font-size:18px;font-weight:600;padding:9px 18px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06)}}
.chips span:nth-child(1){{color:#7df0a8;border-color:rgba(125,240,168,.45)}}
.chips span:nth-child(2){{color:#8fc3ff;border-color:rgba(143,195,255,.45)}}
.chips span:nth-child(3){{color:#c9b6ff;border-color:rgba(201,182,255,.45)}}
.foot{{margin-top:30px;font-size:18px;color:#7f8ba3}}
</style><div class=bg></div><div class=shade></div>
<div class=t><div class=eb>Apify actor · ecommerce data API</div><h1>{html.escape(title)}</h1><div class=sub>{html.escape(sub)}</div>
<div class=chips>{chips}</div><div class=foot>Public catalog JSON · no login · pay per product</div></div>"""


def preview_html(rows: list) -> str:
    def cell(v):
        return html.escape("" if v is None else str(v))
    def money(v, cur):
        return "—" if v is None else f"{cur or ''} {v:,.2f}"
    trs = []
    for r in rows:
        ct = r["changeType"]
        pct = r.get("priceChangePct")
        trs.append(f"<tr><td><b class='c {ct}'>{ct.replace('_', ' ')}</b></td><td>{cell(r['platform'])}</td><td>{cell(r['store'])}</td>"
                   f"<td class=title>{cell(r['title'])}</td><td>{money(r.get('previousPrice'), r.get('currency')) if r.get('previousPrice') is not None else ''}</td>"
                   f"<td><b>{money(r.get('price'), r.get('currency'))}</b></td><td class={'down' if (pct or 0) < 0 else 'up'}>{'' if pct is None else f'{pct:+.1f}%'}</td>"
                   f"<td>{'yes' if r.get('available') else 'no'}</td></tr>")
    return f"""<!doctype html><meta charset=utf-8><style>{BASE_CSS}
body{{width:1600px;height:800px;padding:56px 64px;background:radial-gradient(1200px 600px at 85% 0%,#14204a 0%,#040918 60%)}}
h2{{font-size:34px;font-weight:700;letter-spacing:-.5px}} p{{margin-top:8px;color:#9aa7c0;font-size:19px}}
table{{margin-top:30px;width:100%;border-collapse:collapse;font-size:18px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08);border-radius:14px;overflow:hidden}}
th{{text-align:left;font-weight:600;color:#8d9ab4;font-size:15px;letter-spacing:.6px;text-transform:uppercase;padding:14px 16px;border-bottom:1px solid rgba(255,255,255,.08)}}
td{{padding:13px 16px;border-bottom:1px solid rgba(255,255,255,.05);color:#dbe3f2;white-space:nowrap;max-width:420px;overflow:hidden;text-overflow:ellipsis}}
td.title{{color:#fff;font-weight:600}} td.down{{color:#7df0a8}} td.up{{color:#ff9b8f}}
.c{{font-size:14px;padding:4px 10px;border-radius:999px;font-weight:650}}
.price_drop,.back_in_stock{{color:#7df0a8;background:rgba(125,240,168,.12)}} .new{{color:#c9b6ff;background:rgba(201,182,255,.12)}}
.price_increase,.out_of_stock{{color:#ff9b8f;background:rgba(255,155,143,.12)}}
</style><h2>One feed across Shopify and WooCommerce stores</h2><p>Real products and current prices from live stores; change labels and previous prices show what a scheduled run in changes mode returns.</p>
<table><tr><th>change</th><th>platform</th><th>store</th><th>product</th><th>was</th><th>price</th><th>change</th><th>in stock</th></tr>{''.join(trs)}</table>"""


async def shoot(page, content: str, w: int, h: int, path: Path):
    await page.set_viewport_size({"width": w, "height": h})
    await page.set_content(content)
    await page.wait_for_timeout(150)
    await page.screenshot(path=str(path))
    print(path.relative_to(HERE.parent))


async def main():
    from playwright.async_api import async_playwright
    OUT.mkdir(exist_ok=True)
    hero, icon = art("hero-art"), art("icon-art")
    rows = json.loads((HERE / "preview_rows.json").read_text())
    async with async_playwright() as p:
        try:
            b = await p.chromium.launch(channel="chrome")  # system Chrome if present
        except Exception:
            b = await p.chromium.launch()
        pg = await b.new_page()
        for name, hue, title, sub, accent in VARIANTS:
            await shoot(pg, icon_html(icon, hue), 512, 512, OUT / f"icon-{name}.png")
            await shoot(pg, hero_html(hero, title, sub, accent), 1600, 560, OUT / f"hero-{name}.png")
        await shoot(pg, preview_html(rows), 1600, 800, OUT / "output-preview.png")
        await b.close()


if __name__ == "__main__":
    asyncio.run(main())
