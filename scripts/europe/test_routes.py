"""Public console browser regression. Run after npm run local has collected feeds.

    python3 scripts/europe/test_routes.py --base-url http://127.0.0.1:4193 \
        --chromium /usr/bin/chromium --artifacts .tmp/route-evidence

Requires Playwright for Python. No mocked feeds, synthetic incident or demo session.
"""

import argparse
import os
import re
import shutil
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROUTES = (
    "command-overview",
    "europe",
    "incidents",
    "incident-detail",
    "fire-activity",
    "response-access",
    "national-awareness",
    "reports-analytics",
)
SIZES = (
    (1672, 941),
    (1440, 900),
    (1280, 800),
    (1024, 768),
    (768, 1024),
    (430, 932),
    (390, 844),
    (320, 568),
)
FEED = "/backend/api/europe/reports"


def snapshot(response):
    assert response.ok, (
        f"Feed endpoint returned {response.status}. Wait for the first collection."
    )
    data = response.json()
    items = [item for source in data["sources"] for item in source["items"]]
    assert items, "No public reports available to test"
    assert all(r.get("id") for r in items), "Feed lacks public report IDs"
    print(f"{data['time']} • {len(items)} reports • {len(data['sources'])} sources")
    return {str(item["id"]): item for item in items}


def check_route(page, route, items):
    from playwright.sync_api import expect

    page.wait_for_url(re.compile(r"#/" + route + r"(?:\?|$)"))
    if route == "europe":
        root = page.locator("vigia-europe")
        expect(root.locator("#count")).to_contain_text(
            re.compile(r"[1-9][0-9,]* records?")
        )
        expect(root.locator(".row").first).to_be_visible()
    else:
        root = page.locator(f'[data-public-route="{route}"]')
        expect(root).to_be_visible()
        rows = page.locator("[data-report-id]")
        if route in ("incidents", "fire-activity", "incident-detail"):
            expect(rows.first).to_be_visible()
        ids = rows.evaluate_all("nodes => nodes.map(n=>n.dataset.reportId)")
        missing = set(ids) - items.keys()
        assert not missing, f"{route} rendered unknown IDs {list(missing)[:3]}"
        text = root.inner_text().strip()
        assert len(text) > 80, f"{route} lacks meaningful data: {text}"
        if route == "fire-activity":
            assert any(items[i]["cat"] == "Fire" for i in ids), "No sourced fires"
        if route == "national-awareness":
            assert "Portugal" in text, "National scope missing"
        if route == "incidents":
            assert any(items[i]["title"] in text for i in ids), (
                "No incident title matched the snapshot"
            )
        print(f"{route} • {len(ids)} references • {len(text)} visible characters")
    body = page.locator("body").inner_text()
    assert not re.search(
        "portfolio demo observer|synthetic scenario|demo:pedrogao|PT-2026-5440CF7B01",
        body + page.url,
        re.IGNORECASE,
    ), f"Exercise leakage on {route}"


def check_size(page, route, artifacts):
    for w, h in SIZES:
        page.set_viewport_size({"width": w, "height": h})
        page.evaluate(
            "async () => {await document.fonts.ready; await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))}"
        )
        width = page.evaluate(
            "Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)"
        )
        assert width <= w + 1, f"{route} overflows horizontally at {w} ({width})"
        if artifacts:
            page.screenshot(
                path=artifacts / f"{route}-{w}.png", animations="disabled", caret="hide"
            )
    page.set_viewport_size({"width": 1440, "height": 900})


def check_selection(page, items):
    from playwright.sync_api import expect

    links = page.locator(
        '[data-public-route="incidents"] a[href*="incident-detail?report="]'
    )
    link = links.first
    expect(link).to_be_visible()
    key = parse_qs(urlsplit(link.get_attribute("href")).fragment.split("?", 1)[1])[
        "report"
    ][0]
    record = items[key]
    link.focus()
    page.keyboard.press("Enter")
    for step in ("open", "reload", "forward"):
        if step == "reload":
            with page.expect_response(lambda r: r.url.endswith(FEED)) as refresh:
                page.reload()
            items.clear()
            items.update(snapshot(refresh.value))
        if step == "forward":
            page.go_back()
            check_route(page, "incidents", items)
            page.go_forward()
        check_route(page, "incident-detail", items)
        assert parse_qs(urlsplit(page.url).fragment.partition("?")[2]).get(
            "report"
        ) == [key], step
        detail = page.locator('[data-public-route="incident-detail"]')
        expect(detail).to_contain_text(record["title"])
        expect(detail).to_contain_text(record["source"])
        assert key in page.locator("[data-report-id]").evaluate_all(
            "nodes=>nodes.map(n=>n.dataset.reportId)"
        ), step


def run(args):
    from playwright.sync_api import expect, sync_playwright

    base = args.base_url.rstrip("/")
    if args.artifacts:
        args.artifacts.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium)
        page = browser.new_page(
            viewport={"width": 1440, "height": 900},
            reduced_motion="reduce",
            locale="en-GB",
            timezone_id="UTC",
        )
        errors = []
        page.on("pageerror", lambda e: errors.append(e.stack or str(e)))
        page.on(
            "response",
            lambda r: (
                errors.append(f"{r.status} {r.url}")
                if r.status >= 400 and r.url.startswith(base + "/")
                else None
            ),
        )
        print(f"Chromium {browser.version} • UTC • en-GB • reduced motion")
        with page.expect_response(base + FEED) as first_load:
            page.goto(base + "/#/command-overview")
        items = snapshot(first_load.value)
        for route in ROUTES:
            if route != "command-overview":
                nav = page.locator(f'nav a[href^="#/{route}"]').first
                if route == "reports-analytics" and not nav.count():
                    page.goto(base + "/#/" + route)
                else:
                    expect(nav).to_be_visible()
                    nav.click()
            check_route(page, route, items)
            check_size(page, route, args.artifacts)
        page.goto(base + "/#/incidents")
        check_route(page, "incidents", items)
        check_selection(page, items)
        page.goto(base + "/#/reports-analytics")
        expect(page.locator(".p-stats strong").first).to_have_text(f"{len(items):,}")
        page.locator('a[href*="scope=all&source=IPMA"]').first.click()
        expect(page.locator('select[name="source"]')).to_have_value("IPMA")
        rows = page.locator(".p-register [data-report-id]")
        expect(rows.first).to_be_visible()
        assert all(
            items[k]["source"] == "IPMA"
            for k in rows.evaluate_all("a=>a.map(n=>n.dataset.reportId)")
        )
        key = rows.first.get_attribute("data-report-id")
        rows.first.click()
        page.locator('a[href^="#/response-access?report="]').click()
        expect(page.locator("a[data-report-id]").first).to_have_attribute(
            "data-report-id", key
        )
        expect(page.locator("#facility")).to_be_visible()
        page.locator("#facility select").select_option("hospital")
        expect(page.locator("#facility select")).to_have_value("hospital")
        page.goto(base + "/#/europe")
        monitor = page.locator("vigia-europe")
        first = monitor.locator(".row").first
        picked = first.get_attribute("data-report-id")
        first.click()
        monitor.get_by_text("Open detail", exact=False).click()
        expect(page.locator("section[data-report-id]")).to_have_attribute(
            "data-report-id", picked
        )
        page.goto(base + "/#/incident-detail?report=definitely-unknown")
        expect(page.get_by_text("Report unavailable")).to_be_visible()
        page.goto(base + "/#/incidents")
        page.set_viewport_size({"width": 390, "height": 844})
        skip = page.locator(".skip-link")
        skip.focus()
        page.keyboard.press("Enter")
        expect(page.locator("#main-content")).to_be_focused()
        assert page.url.endswith("#/incidents")
        expect(page.locator("#primary-navigation")).to_have_attribute("inert", "")
        page.locator(".mobile-menu").click()
        expect(page.locator("nav .active")).to_be_focused()
        page.keyboard.press("Escape")
        expect(page.locator(".mobile-menu")).to_be_focused()
        assert not errors, errors[:5]
        print(
            "PASS • all routes, viewport widths, report selection, reload and browser history"
        )
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--base-url", default=os.getenv("VIGIA_BASE_URL", "http://127.0.0.1:4193")
    )
    parser.add_argument(
        "--chromium", default=os.getenv("CHROMIUM_PATH") or shutil.which("chromium")
    )
    parser.add_argument("--artifacts", type=Path)
    run(parser.parse_args())
