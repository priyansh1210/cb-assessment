<div align="center">

# 🍔 Burger Town sales dashboard

**One year of restaurant sales, 300,000 rows, answered in a fraction of a second.**

[![Tests](https://github.com/priyansh1210/cb-assessment/actions/workflows/test.yml/badge.svg)](https://github.com/priyansh1210/cb-assessment/actions/workflows/test.yml) ![React 19](https://img.shields.io/badge/React-19-265238) ![FastAPI](https://img.shields.io/badge/FastAPI-Python-265238) ![DuckDB](https://img.shields.io/badge/DuckDB-4.5_MB-e8a200) ![Vercel](https://img.shields.io/badge/Hosting-Vercel-d01b28)

### 🚀 [Open the live dashboard](https://cb-assessment-three.vercel.app/)

https://cb-assessment-three.vercel.app/

[Try it](#try-it) · [Features](#features) · [Screenshots](#screenshots) · [How it works](#how-it-works) · [Why DuckDB](#why-a-database-and-why-duckdb) · [Trade-offs](#trade-offs) · [Run it](#run-it-locally) · [Tests](#tests) · [Deploy](#deploy)

<img src="docs/dashboard.png" alt="The dashboard with filters, five key figures and the main findings" width="900">

</div>

## Try it

Open the [live dashboard](https://cb-assessment-three.vercel.app/). It is open to everyone. Only **Export CSV** and **Ask AI for suggestions** ask for a password:

> **Reviewer password:** `admin123`

1. Pick **Last 30 days** under Period. The key figures now show the change from the 30 days before.
2. Click an outlet's bar. The whole page filters by it, and the address changes, so the view can be shared.
3. Press **Show table** on any chart to see its exact figures.
4. Press **Ask AI for suggestions** and enter the password. An answer usually takes 2 to 4 seconds.
5. Press **Export CSV** to download the rows behind the current view.

## What the brief asked for

This is my submission for a Software Developer Intern technical assessment.

| Requirement | Where it is |
|---|---|
| Handle about 300,000 rows, with reasoning | [How it works](#how-it-works) and [Why DuckDB](#why-a-database-and-why-duckdb) |
| Summary metrics | Five key figures, compared with the period before |
| At least two chart types | Line, column, bar and donut charts |
| Relevant filters | Dates and five other filters, which can be combined |
| Performance | [Performance](#performance) |
| **Extra:** advanced filtering | Several values per filter, item search, filtering by clicking a chart, shareable links |
| **Extra:** data export | CSV of the filtered rows |
| **Extra:** authentication | Sign-in with a signed cookie, see [Security](#security) |
| **Extra:** responsive design | Tested at six widths, from 320 to 1920 pixels |
| **Extra:** AI insights | [AI suggestions](#ai-suggestions) |
| **Extra:** caching | CDN, browser and AI answer caches |
| **Extra:** infrastructure automation | Tests on every push, automatic deployment, and a check of the live site |

## What the data shows

- 🕗 **Evenings matter most.** 7 pm to 10 pm brings in 36% of orders, with a second peak around lunch.
- 🍟 **Combos earn more than their share.** They are 14% of the lines sold but 29% of revenue.
- 📍 **Outlets differ by number of orders, not by spend.** Average order value is ₹625 to ₹632 everywhere.
- 📈 **Sales are steady.** Days of the week differ by less than 3%, and there is no clear growth or decline over the year.

## Features

| Feature | What it does |
|---|---|
| 📊 **Key figures** | Revenue, orders, average order value, units per order and record count, compared with the period just before |
| 📉 **Seven charts** | Revenue trend, orders by hour, and revenue by outlet, category, item, order type and payment. Each one can be shown as a table |
| 🔎 **Filters** | Dates, outlet, category, item (searchable), order type and payment. They combine, and clicking a value in a chart, such as an outlet or an item, filters by it |
| 🔗 **Shareable views** | The filters are stored in the address, so any view can be sent as a link |
| ⬇️ **CSV export** | The filtered rows, after signing in |
| 🤖 **AI suggestions** | Three findings with a next step each, written from the totals on screen, after signing in |
| 📱 **Any device** | Works on phones, in dark mode and with a keyboard. Animations are off for people whose device asks for reduced motion |

## Screenshots

**When the kitchen gets busy:** revenue over the year and orders by hour

<img src="docs/trends.png" alt="Revenue trend line and orders by hour columns">

**Where the orders come from:** outlets, order types and payments

<img src="docs/outlets.png" alt="Revenue by outlet, order type and payment">

**What people are really eating:** categories and the ten items that earn the most

<img src="docs/menu.png" alt="Revenue by category and the top ten items">

**Filtered view:** one outlet over the last 30 days, compared with the 30 days before

<img src="docs/filtered.png" alt="Key figures for Koramangala with changes from the previous 30 days">

**AI suggestions:** three findings, each with a next step

<img src="docs/ai.png" alt="Three AI suggestions below the calculated findings">

**Dark mode:** follows the device's setting

<img src="docs/dark.png" alt="The trend, hour, outlet, order type and payment charts in dark mode">

**On a phone**

<table>
  <tr valign="top">
    <td width="33%"><img src="docs/phone-top.png" alt="Filters and key figures on a phone"></td>
    <td width="33%"><img src="docs/phone-trends.png" alt="Revenue trend and orders by hour on a phone"></td>
    <td width="33%"><img src="docs/phone-outlets.png" alt="Outlets and order types on a phone"></td>
  </tr>
</table>

## Tech stack

| Part | Technology | Why |
|---|---|---|
| Website | React 19, Vite 8, plain CSS | Small and fast, with no UI framework to work around |
| Charts | Recharts 3 | Charts are React components, so filters and clicks connect easily |
| API | Python, FastAPI | Checks the inputs and writes its own documentation |
| Database | DuckDB | Built for totals over many rows, see [the comparison](#why-a-database-and-why-duckdb) |
| AI | GPT-OSS 120B on Groq | Free, quick, and it keeps to a fixed answer format |
| Hosting | Vercel, Mumbai region | Website, API and CDN in one place, close to the outlets |
| Tests | pytest, Node's test runner, Playwright, axe, GitHub Actions | Cover the data, the API and the real page |

## The dataset

Each row of the Excel file is one item on a bill.

| | |
|---|---|
| Rows | 300,000 |
| Orders | 110,478 |
| Units sold | 434,448 |
| Revenue | ₹6.95 crore (₹69.5 million) |
| Period | 17 June 2025 to 16 June 2026 |
| Variety | 6 outlets, 7 categories, 45 items, 3 order types, 4 payment methods |

**How the key figures are calculated**

| Figure | Calculation |
|---|---|
| Revenue | Sum of `Price × Quantity` |
| Orders | Number of different `BillNo` values, not the number of rows |
| Average order value | Revenue ÷ orders |
| Units per order | Units ÷ orders |
| Change from the period before | Compared with the same number of days just before. It is left out when the data does not cover all of them |

## How it works

```mermaid
flowchart LR
  X[data.xlsx] -->|checked and converted once<br>scripts/build_db.py| D[(sales.duckdb<br>4.5 MB, read-only)]
  D --> A[FastAPI on Vercel<br>api/index.py]
  A -->|totals only, on request| C[Groq AI]
  A --> E[Vercel CDN cache] --> R[React + Recharts]
```

1. **Convert once.** `scripts/build_db.py` loads the Excel file into DuckDB. It stops, and keeps the old database, if it finds missing values, bad prices or quantities, duplicate items in an order, or an order that spans several outlets or times.
2. **Summarise on the server.** The browser never receives the 300,000 rows. One request returns every total the page needs (about 26 KB before compression), so all charts always describe the same filters.
3. **Cache.** The data only changes with a deployment, so the CDN keeps each answer until the next one. The browser also remembers views it has already loaded.

| Path | Contents |
|---|---|
| `scripts/build_db.py` | Excel to DuckDB conversion and data checks |
| `api/index.py` | API: filters, totals, export, sign-in, AI suggestions |
| `src/` | React app. `data.js` holds the calculations, `charts.jsx` the charts, `motion.js` the animations |
| `tests/` | Python, JavaScript and browser tests |
| `.github/workflows/` | Tests on every push, and a check of the live site after each deployment |

## Why a database, and why DuckDB

Reading the Excel file takes seconds, far too slow to do per request, so the data needed a queryable form. I measured the eight queries behind the dashboard on this dataset (one laptop, median of five runs):

| | File size | No filter | One outlet | One month |
|---|---|---|---|---|
| **DuckDB**, one thread | 3.4 MB | **263 ms** | **132 ms** | **59 ms** |
| SQLite, indexed on date and outlet | 46.1 MB | 3,563 ms | 1,299 ms | 193 ms |

DuckDB stores data by column, which suits totals over many rows. The file is small enough to ship with the code, so there is no database server to run, pay for or connect to. SQLite could be made faster with pre-calculated summary tables, but those cannot count distinct orders for every filter combination.

The finished API uses several threads and answers in about 90 to 165 ms, depending on the filters (same laptop, before any caching).

## Performance

- **Small answers.** The server sends about 26 KB of totals instead of 300,000 rows.
- **Sorted storage.** Rows are stored in time order, so DuckDB skips the blocks outside the chosen dates.
- **Three caches.** The CDN keeps public answers until the next deployment, the browser remembers the views it has loaded, and the server remembers AI answers.
- **No flicker.** The last figures stay on screen while new ones load, and quick clicks always end on the last choice.
- **Compressed export.** All 300,000 rows fit within Vercel's 4.5 MB limit for one response.

## AI suggestions

1. The server calculates the totals for the current filters and writes the amounts out, such as "₹89.4 lakh".
2. It sends only those totals to the model. Rows and the text of filters in a link are never sent.
3. The model must answer in a fixed format: a title, the figures behind it and a next step.
4. An answer in any other shape is refused, and the page explains what went wrong and how to try again.

The instructions tell the model not to calculate, not to guess about profit or costs, and not to build a finding on small differences. The four findings under "At a glance" are ordinary calculations, so they work without AI.

## Security

- **Session cookie:** signed (HMAC-SHA256), valid for 12 hours, hidden from scripts, and not sent with requests from other sites.
- **Closed by default:** if the password or the session secret is missing, export and AI stay locked.
- **Database:** opened read-only, and every filter value is passed as a parameter, so it cannot change the query.
- **Browser rules:** a content security policy allows only the site's own files and blocks other sites from embedding the page.
- **Secrets:** the Groq key and the session secret exist only as environment variables.
- **The password above is public on purpose**, for reviewers. A real deployment would have individual accounts instead.

## API

| Request | Returns | Sign-in |
|---|---|---|
| `GET /api/filters` | Date range and filter options | No |
| `GET /api/dashboard` | All totals for the chosen filters | No |
| `GET /api/session` | Whether the visitor is signed in | No |
| `POST /api/session`, `DELETE /api/session` | Signs in or out | No |
| `POST /api/insights` | Three AI suggestions | **Yes** |
| `GET /api/export.csv` | The filtered rows | **Yes** |

The filters are the same everywhere, for example `/api/dashboard?start=2026-05-01&outlet=Koramangala&category=Combos`. Interactive documentation is at [/api/docs](https://cb-assessment-three.vercel.app/api/docs).

## Trade-offs

| Decision | Benefit | Cost |
|---|---|---|
| Database file inside the repository | One deployment, nothing to connect to | New data needs a rebuild and a deployment. For live orders I would move to PostgreSQL or a hosted DuckDB |
| All figures in one response | One round trip, consistent numbers | A filter change recalculates every chart |
| Public dashboard, sign-in for export and AI | Anyone can view it without an account, and automated visitors cannot use up the free AI quota | One shared password, published here for reviewers, and no individual accounts. The database file is in this public repository, so here the export sign-in shows the pattern rather than hiding the data. With private data, the file would live in private storage |
| Signed cookie instead of stored sessions | No session database | A single session cannot be revoked. Changing `SESSION_SECRET` ends all of them |
| Sign-in attempts are not rate limited | No shared storage needed | A private password would have to be long and random |
| AI runs on Groq's free plan (GPT-OSS 120B) | No cost, and the answer format is enforced | 100 requests a day and one or two a minute. Each server asks about the same view only once, and the page says so when the limit is reached |
| AI gets totals, never rows or typed text | Private, and a crafted link cannot inject instructions | It can only comment on what the totals show |
| AI gets amounts already written out ("₹89.4 lakh") | It quotes figures instead of converting them, which caused mistakes | It can still word things badly, so the page asks readers to check the figures |

## Assumptions about the data

- **Each row is an item, not an order.** Orders are counted by distinct `BillNo`. I checked that no `BillNo` is shared between outlets, times, order types or payments.
- **Revenue is `Price × Quantity`.** There are no discount, tax or refund columns.
- **Amounts are Indian rupees**, because the outlets are in Bengaluru. Large amounts use lakh (L, 100 thousand) and crore (Cr, 10 million).
- **Filtering by category or item** counts only the matching items, so "average order value" is relabelled in that view.
- **Zero-price items** (two dips) are real sales and count towards orders and units.
- `Brand` has a single value, so it is not offered as a filter. The brief also suggests region and status, which the data does not have.
- "Last 30 days" counts back from the last day in the data, 16 June 2026.
- For ranges over 92 days, the trend shows the **average per day for each week**, so an incomplete week does not look like a fall in sales.

## Run it locally

You need Python 3.12 or newer and Node.js 22 or newer. The database is included, so the Excel file is optional.

```bash
git clone https://github.com/priyansh1210/cb-assessment.git
cd cb-assessment

python -m venv .venv
source .venv/bin/activate        # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
npm install
```

Start the API and the website in two terminals (activate `.venv` in the first):

```bash
python -m uvicorn api.index:app --port 8000
npm run dev                      # open http://localhost:5173
```

**Optional: export and AI suggestions.** Copy `.env.example` to `.env`, fill in the values and start the API with `python -m uvicorn api.index:app --port 8000 --env-file .env`. Without them, those two features stay hidden and everything else works.

| Setting | Purpose |
|---|---|
| `DASHBOARD_PASSWORD` | Password for the export and the AI suggestions |
| `SESSION_SECRET` | Signs the session cookie, at least 32 characters |
| `GROQ_API_KEY` | AI suggestions, with a [free Groq key](https://console.groq.com/keys) |

**Optional: rebuild the database.** Put `data.xlsx` in the project folder and run `python scripts/build_db.py`.

The API documentation is at `http://localhost:8000/api/docs`.

## Tests

[![Tests](https://github.com/priyansh1210/cb-assessment/actions/workflows/test.yml/badge.svg)](https://github.com/priyansh1210/cb-assessment/actions/workflows/test.yml)

128 automated tests run on every push: 92 for the data and API, 8 for the calculations in the browser, and 28 in a real browser.

```bash
python -m pytest                 # data checks, API, sign-in, AI error handling
npm test                         # calculations and formatting
npm run build && npm run preview # then, with the API running:
npm run test:e2e                 # real browser, needs Google Chrome
```

- **The API tests compare every figure** with a separate plain-Python recalculation from the rows.
- **The browser tests** cover filters, sharing by URL, tables, export, sign-in, failures, animations, accessibility (axe) and six screen widths. Set `DASHBOARD_PASSWORD` to the server's password to include the real sign-in and export.
- **AI tests** use a stand-in, so they need no key and use no quota.

## Deploy

1. Import the repository in [Vercel](https://vercel.com/new). `vercel.json` already contains the settings.
2. Add the three settings from the table above as environment variables.
3. In the GitHub repository, set the Actions variable `LIVE_URL` to the site's address to test it after each deployment.

Vercel then deploys every push to `main`, and GitHub tests the live site after each deployment.

## With more time

Individual accounts with roles, rate limiting on sign-in, scheduled data imports, and comparing any two periods or outlets side by side.

---

<sub>The drawings are original. Fonts: Gabarito (OFL 1.1) and Yellowtail (Apache 2.0).</sub>
