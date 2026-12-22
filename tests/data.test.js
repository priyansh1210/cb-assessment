import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NO_FILTERS, addDays, axisTicks, change, compactMoney, daysBetween, formatDate, formatHour, insights, parseFilters, percent, toQuery, trendPoints,
} from "../src/data.js";

test("money is shortened to thousand, lakh and crore, including at the edges", () => {
  const cases = { 0: "₹0", 999: "₹999", 1000: "₹1K", 99949: "₹99.9K", 99950: "₹1 L", 5882908: "₹58.8 L", 9994999: "₹99.9 L", 9995000: "₹1 Cr", 69480952: "₹6.95 Cr" };
  for (const [n, text] of Object.entries(cases)) assert.equal(compactMoney(Number(n)), text);
});

test("dates do not shift with the time zone, a leap day or a year end", () => {
  assert.equal(formatDate("2026-06-16"), "16 Jun 2026");
  assert.equal(addDays("2025-12-31", 1), "2026-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(daysBetween("2025-06-17", "2026-06-16"), 365);
  assert.equal(daysBetween("2026-06-16", "2026-06-16"), 1);
});

test("hours read naturally", () => {
  assert.deepEqual([0, 11, 12, 13, 23, 24].map(formatHour), ["12 am", "11 am", "12 pm", "1 pm", "11 pm", "12 am"]);
});

test("filters survive a round trip through the URL, in one fixed order", () => {
  const filters = { ...NO_FILTERS, start: "2026-01-01", outlet: ["MG Road", "JP Nagar"], payment: ["Cash/Card/Coupon"] };
  const query = toQuery(filters);
  assert.equal(query, "start=2026-01-01&outlet=JP+Nagar&outlet=MG+Road&payment=Cash%2FCard%2FCoupon");
  assert.equal(toQuery(parseFilters(`?${query}`)), query);
  assert.equal(toQuery(parseFilters("?outlet=MG+Road&junk=1&outlet=JP+Nagar&outlet=MG+Road")), "outlet=JP+Nagar&outlet=MG+Road");
  assert.equal(toQuery(NO_FILTERS), "");
});

const days = (n) => Array.from({ length: n }, (_, i) => ({ name: addDays("2025-06-17", i), revenue: 70, orders: 7 }));

test("the trend is daily up to 92 days, then weekly with no part-week dip", () => {
  assert.equal(trendPoints(days(92)).points.length, 92);
  const { weekly, points } = trendPoints(days(365));
  assert.equal(weekly, true);
  assert.equal(points.length, 52);
  assert.deepEqual(points.at(-1), { start: "2026-06-09", end: "2026-06-16", revenue: 70, orders: 7 });
  assert.deepEqual(trendPoints([]).points, []);
});

test("axis ticks are round, start at zero and cover the highest value", () => {
  assert.deepEqual(axisTicks(205000), [0, 50000, 100000, 150000, 200000, 250000]);
  assert.deepEqual(axisTicks(14163), [0, 5000, 10000, 15000]);
  assert.deepEqual(axisTicks(1), [0, 1]);
  assert.deepEqual(axisTicks(0), [0, 1]);
  for (let max = 1; max < 3e5; max = Math.ceil(max * 1.07)) {
    const ticks = axisTicks(max);
    assert.ok(ticks.at(-1) >= max && ticks.at(-2) < max && ticks.length <= 6, `${max}: ${ticks}`);
    assert.equal(new Set(ticks.map(compactMoney)).size, ticks.length);
  }
});

test("change handles rises, falls, no change and nothing to compare with", () => {
  assert.deepEqual(change(110, 100), { rounded: "10.0", direction: "up" });
  assert.deepEqual(change(90, 100), { rounded: "10.0", direction: "down" });
  assert.deepEqual(change(100.01, 100), { rounded: "0.0", direction: "flat" });
  for (const before of [0, null, undefined]) assert.equal(change(5, before), null);
  assert.equal(percent(1, 0), "0%");
});

test("insights are correct and disappear when there is nothing to compare", () => {
  const row = (name, revenue, line_items) => ({ name, revenue, line_items, orders: 1, units: 1 });
  const data = {
    totals: { revenue: 100, orders: 10, line_items: 10 },
    hourly: [[11, 1], [12, 2], [21, 1], [22, 3], [23, 3]].map(([name, orders]) => ({ name, orders })),
    outlets: [row("A", 60, 5), row("B", 40, 5)],
    categories: [row("Burgers", 70, 9), row("Combos", 30, 1)],
    items: [row("Whopper", 70, 9), row("Meal", 30, 1)],
  };
  assert.deepEqual(insights(data), [
    "The busiest three hours, 9 pm to 12 am, bring in 70% of orders.",
    "A earns the most of 2 outlets, with 60% of revenue.",
    "Combos earn the most per line sold: 10% of lines but 30% of revenue.",
    "Whopper is the top item, with ₹70 in revenue.",
  ]);
  const one = [row("Only", 0, 1)];
  assert.deepEqual(insights({ totals: { revenue: 0, orders: 1, line_items: 1 }, hourly: [{ name: 12, orders: 1 }], outlets: one, categories: one, items: one }), []);
});
