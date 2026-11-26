import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";

test("public CA is selectable, copies exactly, reports failures and fits a phone", async () => {
  const browser = await chromium.launch({channel: "chrome", chromiumSandbox: true});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}});
    await page.route("**/api/**", route => route.fulfill({status: 503, contentType: "application/json", body: "{}"}));
    await page.addInitScript(() => {
      window.copiedAddress = null;
      window.rejectCopy = false;
      Object.defineProperty(navigator, "clipboard", {value: {
        writeText: async value => {
          if (window.rejectCopy) throw Error("Clipboard denied");
          window.copiedAddress = value;
        },
      }});
    });
    await page.goto("http://127.0.0.1:3143", {waitUntil: "domcontentloaded"});
    const row = page.getByRole("complementary", {name: "Enigma token address"});
    const mint = process.env.ENIGMA_TOKEN_MINT;
    if (!mint) {
      assert.equal(await row.count(), 0);
      return;
    }
    await row.waitFor();
    assert.equal(await row.locator("code").textContent(), mint);
    assert.equal(await row.getByRole("link", {name: "Explorer"}).getAttribute("href"), `https://solscan.io/token/${mint}`);
    const copy = row.getByRole("button", {name: "Copy Enigma contract address"});
    await copy.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.copiedAddress !== null);
    assert.equal(await page.evaluate(() => window.copiedAddress), mint);
    assert.equal(await row.getByRole("status").textContent(), "Copied");
    await page.evaluate(() => { window.rejectCopy = true; });
    await copy.click();
    await page.waitForFunction(() => document.querySelector(".token-copy-status").textContent.includes("manually"));
    assert.equal(await row.locator("code").textContent(), mint);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({path: "/private/tmp/enigma-ca-mobile.png", fullPage: true});
  } finally { await browser.close(); }
});
