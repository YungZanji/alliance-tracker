"""Run against a locally served 36C build with the seven German warehouse JPEGs."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

expected = {
    "orange-fragments": 555 + 140 + 12 + 57 + 30 + 38 + 54 + 5 + 38 + 12 + 5 + 1,
    "purple-fragments": 3860 + 198 + 85 + 114 + 161 + 151 + 95 + 91 + 57 + 71,
    "blue-fragments": 1516 + 172 + 497 + 459 + 503 + 218 + 213,
    "exclusive-fragments": 369 + 20 + 20 + 10,
    "awakening-badges": 187 + 45, "prime-recruits": 604, "orange-skill-books": 131700,
    "power-cores": 19579, "forging-stones": 332, "enhancement-alloys": 42900000,
    "green-plugin": 124, "purple-plugin": 3, "vehicle-module-1": 205,
    "vehicle-module-3": 92, "vehicle-module-4": 2, "badges": 81287,
    "fuel": 322 * 50 + 10 * 10, "wrenches": 136, "blueprints": 61267,
    "general-minutes": 165 * 60 + 1432 * 5 + 86,
    "training-minutes": 4 * 60 + 32 * 15 + 36 * 5 + 329,
    "healing-minutes": 15 * 60 + 676 * 5 + 11379,
    "research-minutes": 2 * 480 + 92 * 60 + 506 * 15 + 2736 * 5,
    "construction-minutes": 160 * 60 + 355 * 15 + 862 * 5,
}

def check(browser, files, port):
    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.route(f"http://127.0.0.1:{port}/fixture", lambda route: route.fulfill(
        content_type="text/html", body="<main></main>"))
    page.goto(f"http://127.0.0.1:{port}/fixture")
    page.evaluate("""async () => {
        const {mountWarehouseImport} = await import('/warehouse-import.mjs');
        mountWarehouseImport(document.querySelector('main'), counts => { window.draft = counts });
    }""")
    page.locator("input[type=file]").set_input_files(files)
    page.locator("[data-scan]").click()
    page.locator("[data-apply]").wait_for(timeout=120000)
    assert not page.locator("[data-review]").inner_text().strip(), page.locator("[data-review]").inner_text()
    page.locator("[data-apply]").click()
    page.wait_for_function("() => !!window.draft", timeout=5000)
    actual = page.evaluate("window.draft")
    assert actual == expected, {k: (expected.get(k), actual.get(k)) for k in expected.keys() | actual.keys()
                                if expected.get(k) != actual.get(k)}
    print(browser.browser_type.name, len(actual), "totals verified", flush=True)
    page.close()

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--port", type=int, default=8764)
    parser.add_argument("--edge", action="store_true")
    args = parser.parse_args()
    files = []
    for stamp in ("220805", "220801", "220756", "220751", "220747", "220742", "220735"):
        path = args.directory / f"Screenshot_20261219_{stamp}_Last_Z.jpg"
        files.append(dict(name=path.name, mimeType="image/jpeg", buffer=path.read_bytes()))
    with sync_playwright() as p:
        for engine in (p.chromium, p.firefox, p.webkit):
            browser = engine.launch(channel="msedge" if args.edge and engine == p.chromium else None)
            check(browser, files, args.port)
            check(browser, files[::-1], args.port)
            browser.close()
