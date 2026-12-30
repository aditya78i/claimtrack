"""Run against a fresh, local demo instance. See README for environment variables."""

from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect

docs = Path(__file__).resolve().parents[1] / "docs"
url = os.getenv("APP_URL", "http://127.0.0.1:8000")
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
    page = browser.new_page(viewport={"width": 1366, "height": 960})
    page.set_default_timeout(9000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def click(text):
        page.get_by_role("button", name=text, exact=True).click()

    def login(alias):
        click(alias)
        page.get_by_label("Password").fill(os.environ["DEMO_PASSWORD"])
        click("Sign in")
        page.locator(".item").first.wait_for()

    page.goto(url)
    login("employee")
    click("New claim")
    page.get_by_label("Upload receipt").set_input_files(docs / "sample-receipt.jpg")
    expect(page.get_by_label("Merchant")).to_have_value("Harbour Cafe")
    expect(page.get_by_label("Amount (₹)")).to_have_value("1560.50")
    page.get_by_label("Category").select_option("Meals")
    click("Submit claim")
    page.locator(".item").filter(has_text="Harbour Cafe").first.wait_for()
    click("Sign out")
    login("manager")
    if os.getenv("CAPTURE"):
        page.screenshot(path=docs / "dashboard.png", full_page=True)
    page.get_by_label("Search claims").fill("Harbour Cafe")
    page.locator(".item").first.click()
    click("Approve")
    expect(page.locator(".item").first.locator(".pill")).to_have_text("approved")
    click("Sign out")
    page.set_viewport_size({"width": 390, "height": 844})
    login("employee")
    page.locator(".item").first.click()
    page.get_by_text("Maya Shah").first.wait_for()
    assert page.evaluate("document.body.scrollWidth<=window.innerWidth")
    assert not errors, errors
    print(
        "Employee OCR → manager approval → employee history passed on desktop and mobile widths."
    )
    browser.close()
