// Pure helpers: formatting, filter <-> URL conversion and the calculations done in the browser.

export const DIMENSIONS = { outlet: "Outlet", category: "Category", item: "Item", order_type: "Order type", payment: "Payment" };

const number = new Intl.NumberFormat("en-IN");
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export const count = (n) => number.format(n);
export const money = (n) => rupees.format(n);
export const percent = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "0%");

// Intl's compact form writes thousands as "T" in Indian English, which reads as trillion.
export function compactMoney(n) {
  const [divisor, unit] = n >= 99.95e5 ? [1e7, " Cr"] : n >= 99950 ? [1e5, " L"] : n >= 1000 ? [1e3, "K"] : [1, ""];
  return `₹${number.format(Number((n / divisor).toFixed(divisor === 1 ? 0 : divisor === 1e7 ? 2 : 1)))}${unit}`;
}

// Dates stay "YYYY-MM-DD" strings and are only read as UTC, so the viewer's time zone cannot shift a day.
const utc = (day) => new Date(`${day}T00:00:00Z`);
const longDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const formatDate = (day) => longDate.format(utc(day));
export const formatShortDate = (day) => shortDate.format(utc(day));
export const addDays = (day, n) => new Date(utc(day).getTime() + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (start, end) => Math.round((utc(end) - utc(start)) / 864e5) + 1;

export const formatHour = (h) => `${h % 12 || 12} ${h < 12 || h === 24 ? "am" : "pm"}`;

// The query string is the single source of truth: it is the page URL, the API request and the cache key.
export const NO_FILTERS = { start: "", end: "", outlet: [], category: [], item: [], order_type: [], payment: [] };

export function parseFilters(search) {
  const params = new URLSearchParams(search);
  return {
    start: params.get("start") ?? "",
    end: params.get("end") ?? "",
    ...Object.fromEntries(Object.keys(DIMENSIONS).map((key) => [key, [...new Set(params.getAll(key))].sort()])),
  };
}

export function toQuery(filters) {
  const params = new URLSearchParams();
  for (const key of ["start", "end"]) if (filters[key]) params.set(key, filters[key]);
  for (const key of Object.keys(DIMENSIONS)) for (const value of [...filters[key]].sort()) params.append(key, value);
  return params.toString();
}

// Long ranges are averaged per week. A leftover part-week joins the last bucket, and using a daily
// average instead of a sum means a bucket's length never looks like a rise or a fall.
export function trendPoints(daily) {
  const weekly = daily.length > 92;
  const size = weekly ? 7 : 1;
  const buckets = Math.floor(daily.length / size);
  const points = Array.from({ length: buckets }, (_, i) => {
    const days = daily.slice(i * size, i === buckets - 1 ? undefined : (i + 1) * size);
    const average = (key) => days.reduce((sum, day) => sum + day[key], 0) / days.length;
    return { start: days[0].name, end: days.at(-1).name, revenue: average("revenue"), orders: average("orders") };
  });
  return { weekly, points };
}

// Round steps only, so a rounded label never sits on a gridline of a different value.
export function axisTicks(max) {
  if (!(max > 0)) return [0, 1];
  const power = 10 ** Math.floor(Math.log10(max / 4));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s * 5 >= max));
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

export function change(now, before) {
  if (!before) return null;
  const value = ((now - before) / before) * 100;
  const rounded = Math.abs(value).toFixed(1);
  return { rounded, direction: rounded === "0.0" ? "flat" : value > 0 ? "up" : "down" };
}

// Plain calculations, worded as sentences. Each one is skipped when the filters make it meaningless.
export function insights({ totals, hourly, outlets, categories, items }) {
  const found = [];
  if (hourly.length > 3) {
    const orders = Array(24).fill(0);
    for (const h of hourly) orders[h.name] = h.orders;
    const window = (h) => orders[h] + orders[h + 1] + orders[h + 2];
    const start = [...Array(22).keys()].reduce((best, h) => (window(h) > window(best) ? h : best), 0);
    found.push(`The busiest three hours, ${formatHour(start)} to ${formatHour(start + 3)}, bring in ${percent(window(start), totals.orders)} of orders.`);
  }
  if (outlets.length > 1 && totals.revenue)
    found.push(`${outlets[0].name} earns the most of ${outlets.length} outlets, with ${percent(outlets[0].revenue, totals.revenue)} of revenue.`);
  if (categories.length > 1 && totals.revenue) {
    const lift = (c) => c.revenue / c.line_items;
    const best = categories.reduce((a, b) => (lift(b) > lift(a) ? b : a));
    found.push(`${best.name} earn the most per line sold: ${percent(best.line_items, totals.line_items)} of lines but ${percent(best.revenue, totals.revenue)} of revenue.`);
  }
  if (items.length > 1 && totals.revenue)
    found.push(`${items[0].name} is the top item, with ${compactMoney(items[0].revenue)} in revenue.`);
  return found;
}
