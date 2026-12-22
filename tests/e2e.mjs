// Uses the running app like a person would, in the installed Chrome.
// Usage: BASE_URL=http://localhost:4173 npm run test:e2e   (also works against the live site)
import { AxeBuilder } from "@axe-core/playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:4173").replace(/\/$/, "");
const browser = await chromium.launch({ channel: "chrome" });

const tile = (page, label) => page.locator(".tile", { hasText: label }).locator("strong").innerText();
const query = (page) => decodeURIComponent(new URL(page.url()).search.replaceAll("+", " "));
const settled = async (page) => {
  await page.waitForSelector("main[aria-busy=false]");
  await page.waitForSelector(".tiles, .message h2");
};
const open = async (page, path = "/") => {
  await page.goto(BASE + path);
  await settled(page);
};
const tick = async (page, filter, option) => {
  await page.locator("summary", { hasText: "" }).and(page.getByLabel(new RegExp(`^${filter}:`))).click();
  await page.getByRole("checkbox", { name: option, exact: true }).click();
  await page.keyboard.press("Escape");
  await settled(page);
};

const checks = {
  "first view shows the whole dataset": async (page) => {
    await open(page);
    assert.equal(await tile(page, "Revenue"), "₹6.95 Cr");
    assert.equal(await tile(page, "Orders"), "1,10,478");
    assert.equal(await tile(page, "Records"), "3,00,000");
    assert.equal(await page.locator(".card svg.recharts-surface").count(), 7);
    assert.equal(query(page), "");
  },

  "filters combine, reach the URL, survive a reload and can be cleared": async (page) => {
    await open(page);
    await tick(page, "Outlet", "MG Road");
    await tick(page, "Outlet", "JP Nagar");
    await tick(page, "Order type", "Delivery");
    assert.equal(query(page), "?outlet=JP Nagar&outlet=MG Road&order_type=Delivery");
    const orders = await tile(page, "Orders");
    assert.notEqual(orders, "1,10,478");
    await page.reload();
    await settled(page);
    assert.equal(await tile(page, "Orders"), orders);
    await page.getByRole("button", { name: "Clear filters" }).click();
    await settled(page);
    assert.equal(await tile(page, "Orders"), "1,10,478");
    assert.equal(query(page), "");
  },

  "periods and typed dates work, and impossible dates are ignored": async (page) => {
    await open(page);
    await page.getByLabel("Period").selectOption("30");
    await settled(page);
    assert.equal(query(page), "?start=2026-05-18");
    assert.match(await page.locator(".tile").first().innerText(), /vs previous 30 days/);
    await page.getByLabel("From", { exact: true }).fill("2026-06-16");
    await settled(page);
    assert.match(await page.locator(".tile").first().innerText(), /vs previous day/);
    assert.equal(await page.getByLabel("Period").inputValue(), "custom");
    for (const bad of ["2027-01-01", "2020-01-01", ""]) {
      await page.getByLabel("To", { exact: true }).fill(bad);
      await page.getByLabel("To", { exact: true }).blur();
      assert.equal(await page.getByLabel("To", { exact: true }).inputValue(), "2026-06-16");
    }
    assert.equal(query(page), "?start=2026-06-16");
    await page.getByLabel("Period").selectOption("all");
    await settled(page);
    assert.equal(query(page), "");
  },

  "a menu closes with Escape and with a click outside": async (page) => {
    await open(page);
    const menu = page.locator("details").first();
    const summary = menu.locator("summary");
    await summary.press("Enter");
    assert.equal(await menu.evaluate((d) => d.open), true);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await page.keyboard.press("Escape");
    assert.equal(await menu.evaluate((d) => d.open), false);
    assert.equal(await summary.evaluate((s) => s === document.activeElement), true);
    await settled(page);
    assert.equal(query(page), "?outlet=HSR Layout");
    await summary.click();
    await page.locator("h1").click();
    assert.equal(await menu.evaluate((d) => d.open), false);
  },

  "every chart has a table with the same data": async (page) => {
    await open(page);
    const buttons = page.getByRole("button", { name: "Show table" });
    while (await buttons.count()) await buttons.first().click();
    assert.equal(await page.locator("table").count(), 7);
    assert.equal(await page.getByRole("group", { name: "Top items, table" }).locator("tbody tr").count(), 45);
    assert.match(await page.getByRole("group", { name: "Outlets, table" }).innerText(), /Koramangala\s+₹1,66,94,474\s+24%\s+26,619/);
  },

  "hovering shows exact values": async (page) => {
    await open(page);
    await page.locator(".trend svg.recharts-surface").hover();
    assert.match(await page.locator(".trend .tip").innerText(), /₹[\d,]+ revenue per day/);
    await page.locator(".recharts-bar-rectangle").last().hover();
    assert.match(await page.locator(".tip").last().innerText(), /revenue \(\d+%\)[\s\S]*orders[\s\S]*units/);
  },

  "the export contains the filtered rows": async (page) => {
    await open(page, "/?start=2026-06-16&outlet=MG+Road");
    const records = Number((await tile(page, "Records")).replaceAll(",", ""));
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export CSV" }).click()]);
    assert.equal(download.suggestedFilename(), "burger-town_2026-06-16_2026-06-16.csv");
    const lines = (await readFile(await download.path(), "utf8")).trim().split(/\r?\n/);
    assert.equal(lines.length - 1, records);
    assert.ok(lines.slice(1).every((line) => line.includes("MG Road") && line.includes("2026-06-16")));
  },

  "an empty result explains itself": async (page) => {
    await open(page, "/?order_type=Dine-In&payment=SwiggyPay");
    await page.getByRole("heading", { name: "No sales match these filters" }).waitFor();
    await page.locator("main").getByRole("button", { name: "Clear filters" }).click();
    await settled(page);
    assert.equal(await tile(page, "Orders"), "1,10,478");
  },

  "a failed request can be retried": async (page) => {
    let broken = true;
    await page.route("**/api/dashboard*", (route) => (broken ? route.fulfill({ status: 500 }) : route.continue()));
    await open(page);
    assert.match(await page.getByRole("alert").innerText(), /could not be loaded[\s\S]*status 500/);
    broken = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.waitForSelector(".tiles");
    assert.equal(await tile(page, "Orders"), "1,10,478");
  },

  "a broken link can be recovered": async (page) => {
    await open(page, "/?start=2026-02-31");
    await page.getByRole("alert").waitFor();
    await page.locator("main").getByRole("button", { name: "Clear filters" }).click();
    await page.waitForSelector(".tiles");
  },

  "quick clicks always end on the last choice": async (page) => {
    // The first answer is held back so that it would arrive after the second.
    await page.route("**/api/dashboard?start=2026-06-10", async (route) => {
      await new Promise((done) => setTimeout(done, 700));
      await route.continue().catch(() => {});
    });
    await open(page);
    await page.getByLabel("Period").selectOption("7");
    await page.getByLabel("Period").selectOption("90");
    await page.waitForTimeout(1200);
    assert.equal(query(page), "?start=2026-03-19");
    assert.match(await page.locator(".tile").first().innerText(), /vs previous 90 days/);
  },

  "accessible and never wider than the screen": async (page) => {
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      for (const width of [320, 375, 768, 1000, 1280, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await open(page, "/?start=2026-05-18&category=Burgers");
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.equal(extra, 0, `${extra}px too wide at ${width}px`);
        if (width === 375 || width === 1280) {
          const { violations } = await new AxeBuilder({ page }).analyze();
          const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`);
          assert.deepEqual(found, [], `${colorScheme} ${width}px`);
        }
      }
    }
  },
};

const results = await Promise.all(
  Object.entries(checks).map(async ([name, check]) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const crashes = [];
    page.on("pageerror", (error) => crashes.push(String(error)));
    try {
      await check(page);
      assert.deepEqual(crashes, []);
      console.log(`✔ ${name}`);
      return true;
    } catch (error) {
      console.log(`✖ ${name}\n  ${String(error.message).slice(0, 900)}`);
      return false;
    } finally {
      await context.close();
    }
  }),
);
await browser.close();
console.log(`${results.filter(Boolean).length} of ${results.length} passed`);
process.exitCode = results.every(Boolean) ? 0 : 1;
