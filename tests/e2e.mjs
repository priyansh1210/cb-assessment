// Uses the running app like a person would, in the installed Chrome.
// Usage: BASE_URL=http://localhost:4173 npm run test:e2e   (also works against the live site)
import { AxeBuilder } from "@axe-core/playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:4173").replace(/\/$/, "");
// Without a password the sign-in checks are skipped, so the public parts can still be tested.
const PASSWORD = process.env.DASHBOARD_PASSWORD;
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

  "with animations on, every chart appears and every number ends exact": async (page) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await open(page);
    const invisible = () => page.evaluate(() => [...document.querySelectorAll(".card, .heading h2 > *, .note")].filter((e) => getComputedStyle(e).opacity !== "1").length);
    assert.ok((await invisible()) > 0, "charts further down should wait for the reader");
    for (let i = 0; i < 12; i++) {
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(1500);
    assert.equal(await invisible(), 0);
    assert.equal(await page.locator(".rise:not(.seen)").count(), 0);
    assert.deepEqual(await page.locator(".tile > strong").allInnerTexts(), ["₹6.95 Cr", "1,10,478", "₹629", "3.93", "3,00,000"]);
    // Several quick changes in the middle of the counting must still end on the right numbers.
    for (const days of ["7", "90", "30"]) await page.getByLabel("Period").selectOption(days);
    await settled(page);
    await page.waitForTimeout(1800);
    const { totals } = await (await page.request.get(`${BASE}/api/dashboard?start=2026-05-18`)).json();
    assert.equal(await tile(page, "Orders"), new Intl.NumberFormat("en-IN").format(totals.orders));
    assert.equal(await tile(page, "Records"), new Intl.NumberFormat("en-IN").format(totals.line_items));
  },

  "with reduced motion, everything is visible and still": async (page) => {
    await open(page);
    assert.equal(await page.evaluate(() => [...document.querySelectorAll(".card, .heading h2 > *")].filter((e) => getComputedStyle(e).opacity !== "1").length), 0);
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  },

  "the section links scroll to their section below the fixed header": async (page) => {
    await open(page, "/?payment=Dineout");
    for (const [name, id] of [["Menu", "menu"], ["Trends", "trends"], ["Outlets", "outlets"]]) {
      await page.getByRole("navigation").getByRole("link", { name }).click();
      await page.waitForTimeout(150);
      const { top, header, atEnd } = await page.evaluate((target) => ({
        top: document.getElementById(target).getBoundingClientRect().top,
        header: document.querySelector(".top").getBoundingClientRect().bottom,
        atEnd: scrollY + innerHeight >= document.documentElement.scrollHeight - 2,
      }), id);
      assert.ok(top >= header && (top < header + 60 || atEnd), `${name}: ${top}px, header ends at ${header}px`);
    }
    assert.match(query(page), /payment=Dineout/);
  },

  "the Back button brings back the filters in the address": async (page) => {
    await open(page, "/?outlet=Koramangala");
    const before = await tile(page, "Orders");
    await page.getByRole("link", { name: "Menu" }).click();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await settled(page);
    assert.equal(await tile(page, "Orders"), "1,10,478");
    await page.goBack();
    await page.getByLabel("Outlet: Koramangala").waitFor();
    await settled(page);
    assert.equal(query(page), "?outlet=Koramangala");
    assert.equal(await tile(page, "Orders"), before);
  },

  "a link to a section opens at that section": async (page) => {
    await open(page, "/?payment=Dineout#outlets");
    await page.waitForFunction(() => scrollY > 0);
    const top = await page.locator("#outlets").evaluate((e) => e.getBoundingClientRect().top);
    assert.ok(top >= 72 && top < 140, `${top}px`);
    assert.ok(page.url().endsWith("?payment=Dineout#outlets"), page.url());
  },

  "sign-in features appear even if the first check fails": async (page) => {
    let calls = 0;
    await page.route("**/api/session", (route) => (calls++ ? route.fulfill({ json: { signed_in: false, sign_in_enabled: true, ai_enabled: true } }) : route.abort()));
    await open(page);
    await page.getByRole("button", { name: "Export CSV" }).waitFor();
    await page.getByRole("button", { name: "Ask AI for suggestions" }).waitFor();
  },

  "links with an unknown or late value still work": async (page) => {
    await open(page, "/?outlet=Koramangala&outlet=Closed+Shop");
    await tick(page, "Outlet", "Closed Shop");
    assert.equal(query(page), "?outlet=Koramangala");
    await open(page, "/?start=2027-01-01");
    await page.getByText("No sales match these filters").waitFor();
  },

  "clearing the filters keeps the keyboard position": async (page) => {
    for (const path of ["/?outlet=Koramangala", "/?outlet=Nowhere"]) {
      await open(page, path);
      await page.getByRole("button", { name: "Clear filters" }).last().press("Enter");
      await settled(page);
      assert.equal(await page.getByLabel("Period").evaluate((e) => e === document.activeElement), true, path);
    }
  },

  "a page that is still loading says so": async (page) => {
    let answer;
    await page.route("**/api/dashboard*", async (route) => { await new Promise((go) => (answer = go)); await route.continue(); });
    await page.goto(BASE);
    await page.getByText("Loading sales data").waitFor();
    assert.equal(await page.locator("main").getAttribute("aria-busy"), "true");
    answer();
    await settled(page);
  },

  "the page fits small phones before its fonts arrive": async (page) => {
    await page.route(/woff2/, (route) => route.abort());
    await open(page);
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
  },

  "phones and tablets never zoom out to fit something off screen": async () => {
    // Only a phone-like browser with animations on widens the page for parts that wait outside it.
    await Promise.all([[320, 568], [360, 800], [430, 932], [600, 960], [768, 1024], [844, 390], [1024, 768]].map(async ([width, height]) => {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
      try {
        const phone = await context.newPage();
        await open(phone);
        const widest = await phone.evaluate(async () => {
          let max = innerWidth;
          for (let y = 0; y < document.documentElement.scrollHeight; y += 300) {
            scrollTo({ top: y, behavior: "instant" });
            for (let frame = 0; frame < 8; frame++) {
              await new Promise(requestAnimationFrame);
              max = Math.max(max, innerWidth, document.documentElement.scrollWidth);
            }
          }
          return max;
        });
        assert.equal(widest, width);
      } finally {
        await context.close();
      }
    }));
  },

  "a new order type gets its own colour": async (page) => {
    await page.route("**/api/filters", async (route) => {
      const json = await (await route.fetch()).json();
      json.options.order_type.push("Drive-through");
      await route.fulfill({ json });
    });
    await page.route("**/api/dashboard*", async (route) => {
      const json = await (await route.fetch()).json();
      json.order_types.push({ ...json.order_types[0], name: "Drive-through" });
      await route.fulfill({ json });
    });
    await open(page);
    const fills = await page.locator(".donut .recharts-pie-sector path").evaluateAll((all) => all.map((e) => getComputedStyle(e).fill));
    assert.equal(new Set(fills).size, 4);
    assert.ok(fills.includes("rgb(74, 58, 167)"), fills.join());
  },

  "a failed sign-out is reported and can be repeated": async (page) => {
    let online = false;
    await page.route("**/api/session", (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { signed_in: true, sign_in_enabled: true, ai_enabled: false } });
      return online ? route.fulfill({ status: 204 }) : route.abort();
    });
    await open(page);
    await page.getByRole("button", { name: "Sign out" }).click();
    const retry = page.getByRole("button", { name: "Sign out failed, try again" });
    await retry.waitFor();
    // The two longest labels together must still fit in the header.
    await page.route("**/api/export.csv*", (route) => route.abort());
    await page.getByRole("button", { name: "Export CSV" }).click();
    await page.getByRole("button", { name: "Export failed, try again" }).waitFor();
    for (const width of [320, 768, 1000]) {
      await page.setViewportSize({ width, height: 900 });
      // The charts need a moment to follow a new window size.
      await page.waitForFunction((w) => document.documentElement.scrollWidth <= w, width);
    }
    await page.getByLabel("Period").selectOption("7");
    await page.getByRole("button", { name: "Export CSV" }).waitFor();
    online = true;
    await retry.click();
    await page.getByRole("button", { name: "Sign out" }).waitFor({ state: "detached" });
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
    // A date on the wrong side of the other one moves that one, instead of being refused.
    await open(page, "/?start=2025-07-01&end=2025-07-31");
    await page.getByLabel("From", { exact: true }).fill("2026-01-01");
    await settled(page);
    assert.equal(query(page), "?start=2026-01-01");
    await page.getByLabel("To", { exact: true }).fill("2025-12-31");
    await settled(page);
    assert.equal(query(page), "?end=2025-12-31");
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

  "clicking a bar or a slice filters, and clicking again undoes it": async (page) => {
    await open(page);
    const bar = (title) => page.getByRole("region", { name: title }).locator(".recharts-bar-rectangle").first();
    await bar("Outlets").click();
    await settled(page);
    assert.equal(query(page), "?outlet=Koramangala");
    await bar("Top items").click();
    await settled(page);
    assert.equal(query(page), "?outlet=Koramangala&item=Family Feast Combo");
    assert.equal(await page.getByText("Selected items per order").count(), 1);
    await bar("Outlets").click();
    await settled(page);
    assert.equal(query(page), "?item=Family Feast Combo");
    // On the ring itself, just right of the top. The middle of a slice's bounding box can fall in the hole.
    const { width } = await page.locator(".donut svg.recharts-surface").boundingBox();
    await page.locator(".donut svg.recharts-surface").click({ position: { x: width / 2 + 12, y: 18 } });
    await settled(page);
    assert.match(query(page), /order_type=/);
  },

  "items can be searched": async (page) => {
    await open(page);
    await page.getByLabel(/^Item:/).click();
    await page.getByLabel("Search item options").fill("  FRIES ");
    assert.equal(await page.locator("details[open] input[type=checkbox]").count(), 4);
    await page.getByRole("checkbox", { name: "Peri Peri Fries" }).click();
    await page.getByLabel("Search item options").fill("pizza");
    await page.getByText("Nothing matches “pizza”.").waitFor();
    await settled(page);
    assert.equal(query(page), "?item=Peri Peri Fries");
  },

  "AI suggestions belong to one view, and failures are explained": async (page) => {
    // The AI and the session are replaced here, so this check is free and works everywhere.
    let answer = { status: 502, json: { detail: "The AI service could not be reached. Please try again later." } };
    await page.route("**/api/session", (route) => route.fulfill(route.request().method() === "GET" ? { json: { signed_in: true, sign_in_enabled: true, ai_enabled: true } } : { status: 204 }));
    await page.route("**/api/insights*", (route) => route.fulfill(answer));
    await open(page);
    const ask = page.getByRole("button", { name: "Ask AI for suggestions" });
    await ask.click();
    await page.getByText("The AI service could not be reached").waitFor();
    const insight = (n) => ({ title: `Finding ${n}`, detail: "<b>not bold</b>", action: "Do this" });
    answer = { json: { insights: [insight(1), insight(2), insight(3)] } };
    await ask.click();
    await page.getByText("Finding 3").waitFor();
    assert.equal(await page.getByText("<b>not bold</b>").count(), 3);
    await page.getByLabel("Period").selectOption("7");
    await settled(page);
    assert.equal(await page.getByText("Finding 1").count(), 0);
    await page.getByLabel("Period").selectOption("all");
    await page.getByText("Finding 1").waitFor();
    await page.getByRole("button", { name: "Sign out" }).click();
    await ask.waitFor();
    assert.equal(await page.getByText("Finding 1").count(), 0);
  },

  "the export contains the filtered rows": PASSWORD && (async (page) => {
    await open(page, "/?start=2026-06-16&outlet=MG+Road");
    const button = page.getByRole("button", { name: "Export CSV" });
    await button.click();
    await page.getByLabel("Password").fill("wrong");
    await page.keyboard.press("Enter");
    await page.getByText("That password is not correct.").waitFor();
    const { violations } = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(violations.map((v) => v.id), []);
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").count(), 0);
    await button.click();
    await page.getByLabel("Password").fill(PASSWORD);
    const records = Number((await tile(page, "Records")).replaceAll(",", ""));
    const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
    assert.equal(download.suggestedFilename(), "burger-town_2026-06-16_2026-06-16.csv");
    const lines = (await readFile(await download.path(), "utf8")).trim().split(/\r?\n/);
    assert.equal(lines.length - 1, records);
    assert.ok(lines.slice(1).every((line) => line.includes("MG Road") && line.includes("2026-06-16")));

    // A session that ends while the page is open asks for the password again, then carries on.
    await page.context().clearCookies();
    await button.click();
    await page.getByLabel("Password").fill(PASSWORD);
    await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("button", { name: "Sign out" }).waitFor({ state: "detached" });
    assert.equal((await page.request.get(`${BASE}/api/export.csv`)).status(), 401);
  }),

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

  ...Object.fromEntries(["light", "dark"].map((colorScheme) => [`accessible and nothing overflows (${colorScheme})`, async (page) => {
    // The fullest header and filter row: signed in, with long names selected.
    await page.route("**/api/session", (route) => route.fulfill({ json: { signed_in: true, sign_in_enabled: true, ai_enabled: true } }));
    await page.emulateMedia({ colorScheme });
    await open(page, "/?start=2026-05-18&payment=Cash%2FCard%2FCoupon&item=Burger+%2B+Fries+%2B+Coke+Combo");
    for (const width of [320, 375, 768, 1000, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      const problems = await page.evaluate(() => {
        const screen = document.documentElement.clientWidth;
        const controls = [...document.querySelectorAll(".top button, .filters > *, .filters summary, .filters select, .filters input[type=date]")];
        const box = (e) => e.getBoundingClientRect();
        const overlap = (a, b) => box(a).left < box(b).right - 1 && box(b).left < box(a).right - 1 && box(a).top < box(b).bottom - 1 && box(b).top < box(a).bottom - 1;
        return [
          ...(document.documentElement.scrollWidth > screen ? [`page is ${document.documentElement.scrollWidth}px wide`] : []),
          ...controls.filter((e) => box(e).right > screen).map((e) => `off screen: ${e.textContent.slice(0, 20)}`),
          ...controls.flatMap((a, i) => controls.slice(i + 1).filter((b) => !a.contains(b) && overlap(a, b)).map((b) => `overlap: ${a.textContent.slice(0, 20)} / ${b.textContent.slice(0, 20)}`)),
        ];
      });
      for (const name of ["Outlet", "Category", "Item", "Order type", "Payment"]) {
        const menu = page.locator("details", { has: page.locator(`summary[aria-label^="${name}:"]`) });
        await menu.locator("summary").click();
        await page.waitForTimeout(50);
        const { left, right } = await menu.locator("fieldset").evaluate((e) => e.getBoundingClientRect().toJSON());
        if (left < 0 || right > width) problems.push(`${name} menu covers ${left} to ${right}`);
        await page.keyboard.press("Escape");
      }
      assert.deepEqual(problems, [], `at ${width}px`);
      if (width === 375 || width === 1280) {
        const { violations } = await new AxeBuilder({ page }).analyze();
        assert.deepEqual(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`), [], `at ${width}px`);
      }
    }
  }])),
};

const results = await Promise.all(
  Object.entries(checks).filter(([name, check]) => check || console.log(`- skipped, no password: ${name}`)).map(async ([name, check]) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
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
