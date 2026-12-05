import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { tmpdir } from "node:os";
import { deployment } from "../../lib/enigma-deployment.mjs";
import { PROGRAM } from "../../lib/constants.mjs";

test("prelaunch site distinguishes compiled rules from public deployment and real activity", {skip: deployment.status !== "built-not-deployed"}, async () => {
  const browser = await chromium.launch({channel: "chrome", chromiumSandbox: true});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}});
    await page.goto("http://127.0.0.1:3143/terminal", {waitUntil: "networkidle"});
    assert.match(await page.locator(".enigma-product-summary").innerText(), /Prelaunch.*deposits are closed/);
    assert.equal(await page.getByRole("region", {name: "Verified protocol activity"}).count(), 0);
    const response = await page.request.get("http://127.0.0.1:3143/api/feed");
    const feed = await response.json();
    assert.equal(feed.protocolStatus.writesEnabled, false);
    assert.equal(feed.protocolStatus.program, PROGRAM);
    assert.deepEqual(feed.offers, []);
    assert.equal(feed.stats.participations, 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({path: `${tmpdir()}/enigma-readiness-mobile.png`, fullPage: true});
    await page.goto("http://127.0.0.1:3143/operations");
    assert.match(await page.locator("#protocol").innerText(), /Intended program address \(not deployed\)/);
    assert.match(await page.locator("#protocol").innerText(), new RegExp(PROGRAM));
    await page.goto("http://127.0.0.1:3143/docs");
    assert.match(await page.locator("#overview").innerText(), /funded acceptance remain outstanding/);
  } finally { await browser.close(); }
});
