"""Run with Python Playwright and installed browsers. All traffic is intercepted."""

from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "deployments" / "36c"
URL = "https://warehouse.test"
HTML = """<!doctype html><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/duel-calculator.css">
<style>*{box-sizing:border-box}</style><main class="duel-calc"></main>
<script type="module">
import { mountWarehouseSubmissions } from './warehouse-submissions.mjs'
import { renderCanyonGuide } from './canyon-guide.js'
const main=document.querySelector('main')
mountWarehouseSubmissions(main,()=>{}).load()
window.onhashchange=()=>renderCanyonGuide(main)
</script>"""


def serve(route):
    path = route.request.url.removeprefix(URL + "/")
    if not path:
        return route.fulfill(content_type="text/html", body=HTML)
    if "/" not in path and path.endswith((".js", ".mjs", ".css")):
        return route.fulfill(path=ROOT / path)
    route.fulfill(status=404)


def test(pw, engine):
    browser = getattr(pw, engine).launch(
        **({"channel": "msedge"} if engine == "chromium" else {})
    )
    page = browser.new_page(
        viewport={"width": 320, "height": 740},
        has_touch=True,
        is_mobile=engine != "firefox",
    )
    page.set_default_timeout(5000)
    page.route("**/*", serve)
    page.on('dialog',lambda d:d.accept())
    page.route("**/warehouse-gallery.mjs",lambda r:r.fulfill(content_type="text/javascript",body="export function gallery(){} export async function photoForm(files,member,data){return data}"))
    state = {}
    tries = []
    page.route(
        "**/warehouse-grid.mjs",
        lambda r: r.fulfill(
            content_type="text/javascript",
            body="""export async function scanWarehouse(){
  return {results:[10,20].map(count=>({
    key:'badges',file:'badge.png',minutes:1,location:'tile',
    reading:{count},review:[],uncertain:true,preview:new Blob()
  }))}
}""",
        ),
    )

    def warehouse(r):
        tries.append(r.request.method)
        if len(tries) == 1:
            return r.abort()
        if r.request.method == "PUT" and tries.count("PUT") == 1:
            state.update(
                {
                    "revision": 2,
                    "items": {"badges": 25},
                    "updatedAt": "2026-01-01T00:00:00Z",
                }
            )
            return r.fulfill(status=409, json={"error": "stale"})
        if r.request.method == "PUT":
            payload = r.request.post_data_json
            assert payload["items"]["badges"] == 10 and payload["revision"] == 2
            state.update(
                {
                    "revision": 3,
                    "items": payload["items"],
                    "updatedAt": "2026-01-01T00:00:00Z",
                }
            )
        r.fulfill(json={"submission": state or None, "memberId": "mobile-fixture"})

    page.route("**/api/warehouse", warehouse)
    page.goto(URL)
    page.locator("[data-retry]").tap()
    page.locator("input[type=file]").set_input_files(
        dict(name="photo.jpg", mimeType="image/jpg", buffer=b"fixture")
    )
    page.locator("[data-scan]").tap()
    buttons = page.locator(".warehouse-confirm")
    buttons.first.tap()
    buttons.last.tap()
    page.locator("[data-apply]").tap()
    expect(page.locator("[data-issue]").last).to_contain_text("different counts")
    page.locator("dialog[open] button").first.tap()
    buttons.last.tap()
    page.locator("[data-apply]").tap()
    submit = page.locator("[data-warehouse] button[type=submit]")
    expect(submit).to_be_enabled()
    page.locator("[data-draft-list] li:visible button").first.tap()
    field = page.get_by_label("New count")
    field.fill("-2")
    page.get_by_text("Save count",exact=True).tap()
    expect(field).to_be_focused()
    assert "PUT" not in tries
    field.fill("10")
    page.get_by_text("Save count",exact=True).tap()
    submit.tap()
    page.locator("[data-compare]").tap()
    expect(page.locator(".warehouse-mobile-action button")).to_contain_text("Replace latest")
    expect(page.locator("[data-saved]")).to_contain_text("25")
    submit.tap()
    expect(page.get_by_text("Warehouse submitted to leaders.")).to_be_visible()
    assert state["items"]["badges"] == 10
    page.evaluate("location.hash='canyon'")
    picker = page.locator("#cc-location")
    picker.select_option("captain")
    expect(page.locator("#map-title")).to_have_text("Canyon Captain")
    page.locator("[data-phase=core]").tap()
    expect(picker).to_have_value("captain")
    assert page.evaluate("document.documentElement.scrollWidth") <= 320
    print(engine, "recovery and map OK", tries)
    browser.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        for engine in ("chromium", "firefox", "webkit"):
            test(playwright, engine)
