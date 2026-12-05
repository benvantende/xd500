# Makes xd500's brand pictures for places outside the app (README, manual). The parts of the brand:
#   wordmark  the name "xd500" in Montserrat, "500" in amber: the logo itself
#   logomark  the program-slots icon (icons/logomark.svg); the app header shows it next to the wordmark
#   tagline   "Korg Minilogue XD Library Manager"
# Writes:
#   icons/wordmark-dark.png   wordmark for dark backgrounds ("xd" light), as in the app
#   icons/wordmark-light.png  wordmark for light backgrounds ("xd" dark), e.g. the printed manual
#   icons/lockup-light.png    logomark + wordmark for light backgrounds: the manual's cover
#   icons/lockup-dark.png     the same for dark backgrounds
# Needs Playwright with Chrome. Run it from anywhere: python3 tools/make_logo.py
import asyncio, os, base64
from playwright.async_api import async_playwright

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AMBER = "#f2a93b"    # the accent of the wordmark (see manual/DESIGN.md)
TEXT = "#e9e7e2"     # --text in css/style.css: the ink on dark backgrounds
PAGE = """<!doctype html><html><head><style>
@font-face { font-family: "Montserrat"; src: url("data:font/woff;base64,%(font)s") format("woff"); font-weight: 100 900; }
html, body { margin: 0; background: transparent; }
.wordmark { display: inline-block; padding: 2px 4px; font: 800 48px "Montserrat", sans-serif; letter-spacing: -.7px; color: %(ink)s; }
.wordmark b { color: %(amber)s; font-weight: 700; }
.lockup { display: inline-flex; align-items: center; gap: 14px; padding: 2px 4px; }
.lockup img { width: 58px; height: 58px; }
.lockup .wordmark { padding: 0; }
</style></head><body>%(body)s</body></html>"""
WORDMARK = '<span class="wordmark">xd<b>500</b></span>'
LOCKUP = '<span class="lockup"><img src="data:image/svg+xml;base64,%s">' + WORDMARK + '</span>'

async def main():
    font = base64.b64encode(open(os.path.join(APP, "fonts", "montserrat.woff"), "rb").read()).decode()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        pg = await b.new_page(device_scale_factor=3)
        mark = base64.b64encode(open(os.path.join(APP, "icons", "logomark.svg"), "rb").read()).decode()
        for name, ink, body, sel in (("wordmark-dark", TEXT, WORDMARK, ".wordmark"), ("wordmark-light", "#1d2126", WORDMARK, ".wordmark"),
                                     ("lockup-dark", TEXT, LOCKUP % mark, ".lockup"), ("lockup-light", "#1d2126", LOCKUP % mark, ".lockup")):
            await pg.set_content(PAGE % {"font": font, "ink": ink, "amber": AMBER, "body": body})
            await pg.evaluate("document.fonts.ready"); await pg.wait_for_timeout(300)
            await pg.locator(sel).screenshot(path=os.path.join(APP, "icons", name + ".png"), omit_background=True)
            print("wrote icons/%s.png" % name)
        await b.close()

asyncio.run(main())
