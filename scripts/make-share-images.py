# Draws the 1200x630 share image of each public page into public/og (run: python3 scripts/make-share-images.py).
# Text must match the page it stands for; the paths are listed in src/content/routes.ts.
import asyncio, base64, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
MASK = base64.b64encode((ROOT / 'src/assets/logo-mask.png').read_bytes()).decode()
from playwright.async_api import async_playwright
CARDS = {
 "home": ("Synthesis intelligence", "Compare synthesis routes by chemistry, cost, supply and risk.", "Route planning, reagent sourcing and risk checks in one place."),
 "team": ("The people", "Meet the team", "The people behind Chemtraceit."),
 "request-access": ("Invite-only platform", "Request access", "Tell us who you are and what you want to use it for."),
 "terms": ("Legal", "Terms of Use and Confidentiality Agreement", "The terms for using the Chemtraceit platform."),
 "privacy": ("Legal", "Privacy notice", "How Chemtraceit handles account, saved-run, usage and visitor data."),
}
HTML = """<!doctype html><html><head><meta charset=utf-8>
<link rel=stylesheet href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Libre+Baskerville:wght@400;700&family=Source+Sans+3:wght@400&display=swap">
<style>
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;background:#1C1F22;color:#F6F4EE;padding:72px 84px;display:flex;flex-direction:column;border-bottom:10px solid #2C5959}
.lock{display:flex;align-items:center;gap:20px}
.mark{width:70px;height:64px;background:#F6F4EE;-webkit-mask:url(data:image/png;base64,%(mask)s) center/contain no-repeat;mask:url(data:image/png;base64,%(mask)s) center/contain no-repeat}
.name{font:700 38px 'Libre Baskerville',serif}
.mid{flex:1;display:flex;flex-direction:column;justify-content:center}
.label{font:500 20px 'IBM Plex Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:#C6BAA9}
h1{font:400 %(size)spx/1.2 'Libre Baskerville',serif;margin-top:22px;max-width:980px}
.rule{width:64px;height:2px;background:#3E7474;margin:30px 0 24px}
p{font:400 28px/1.35 'Source Sans 3',sans-serif;color:#C6BAA9;max-width:900px}
.foot{font:400 20px 'IBM Plex Mono',monospace;color:#C6BAA9}
</style></head><body>
<div class=lock><div class=mark></div><div class=name>Chemtraceit</div></div>
<div class=mid><div class=label>%(label)s</div><h1>%(title)s</h1><div class=rule></div><p>%(sub)s</p></div>
<div class=foot>chemtraceit.com</div></body></html>"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        page = await b.new_page(viewport={"width":1200,"height":630})
        for name,(label,title,sub) in CARDS.items():
            f = pathlib.Path(f"/tmp/share-{name}.html"); f.write_text(HTML % dict(mask=MASK,label=label,title=title,sub=sub,size=52 if len(title)>30 else 64))
            await page.goto(f.resolve().as_uri()); await page.evaluate("document.fonts.ready")
            await page.screenshot(path=str(ROOT / f"public/og/{name}.png"))
        await b.close()
asyncio.run(main())
