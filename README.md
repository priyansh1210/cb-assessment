# Burger Town sales dashboard

A web dashboard over one year of restaurant sales: 300,000 line items, 110,478 orders and six outlets.

**Live app:** _added after the first deployment_

![The dashboard with filters, key figures, main findings, a revenue trend and orders by hour](docs/dashboard.png)

## What it does

- **Key figures:** revenue, orders, average order value, units per order and record count, compared with the previous period of the same length.
- **Charts:** revenue trend, orders by hour, and revenue by outlet, category, item, order type and payment. Every chart can be shown as a table.
- **Filters:** dates, outlet, category, item (searchable), order type and payment. They combine, a click on a bar or slice sets them, and they are stored in the URL, so any view can be shared as a link.
- **CSV export** of the filtered rows, after signing in.
- **AI suggestions:** after signing in, an AI model reads the totals on screen and proposes three findings with next steps.
- Works on phones, in dark mode and with a keyboard. Animations are switched off for people whose device asks for reduced motion.

## Architecture

```mermaid
flowchart LR
  X[data.xlsx] -->|scripts/build_db.py<br>checks and converts, run once| D[(sales.duckdb<br>4.5 MB, read-only)]
  D --> A[FastAPI on Vercel<br>api/index.py]
  A -->|totals only, on request| C[Groq AI API]
  A --> E[Vercel CDN cache] --> R[React + Recharts]
```

1. **Convert once.** `scripts/build_db.py` loads the Excel file into DuckDB. It stops, and keeps the old database, if it finds missing values, bad prices or quantities, duplicate items in an order, or an order that spans several outlets or times.
2. **Summarise on the server.** The browser never receives the 300,000 rows. One request returns every total the page needs (about 26 KB before compression), so all charts always describe the same filters.
3. **Cache.** The data only changes with a deployment, so the CDN keeps each answer until the next one. The browser also remembers views it has already loaded.

| Path | Contents |
|---|---|
| `scripts/build_db.py` | Excel to DuckDB conversion and data checks |
| `api/index.py` | API: filters, totals, export, sign-in, AI suggestions |
| `src/` | React app. `data.js` holds the calculations, `charts.jsx` the charts |
| `tests/` | Python, JavaScript and browser tests |
| `.github/workflows/` | Tests on every push, and a check of the live site after each deployment |

## Why a database, and why DuckDB

Reading the Excel file takes seconds, far too slow to do per request, so the data needed a queryable form. I measured the eight queries behind the dashboard on this dataset (one laptop, median of five runs):

| | File size | No filter | One outlet | One month |
|---|---|---|---|---|
| **DuckDB**, one thread | 3.4 MB | 263 ms | 132 ms | 59 ms |
| SQLite, indexed on date and outlet | 46.1 MB | 3,563 ms | 1,299 ms | 193 ms |

DuckDB stores data by column, which suits totals over many rows. The file is small enough to ship with the code, so there is no database server to run, pay for or connect to. SQLite could be made faster with pre-calculated summary tables, but those cannot count distinct orders for every filter combination.

The finished API answers in about 130 ms without filters and 70 to 95 ms with them (local, before any caching).

## Trade-offs

| Decision | Benefit | Cost |
|---|---|---|
| Database file inside the repository | One deployment, nothing to connect to | New data needs a rebuild and a deployment. For live orders I would move to PostgreSQL or a hosted DuckDB |
| All figures in one response | One round trip, consistent numbers | A filter change recalculates every chart |
| Public dashboard, sign-in for export and AI | Anyone can review it without an account, and strangers cannot run up AI costs | One shared password, no individual accounts. The database file is in this public repository, so here the export sign-in shows the pattern rather than hiding the data. With private data, the file would live in private storage |
| Signed cookie instead of stored sessions | No session database | A single session cannot be revoked. Changing `SESSION_SECRET` ends all of them |
| Sign-in attempts are not rate limited | No shared storage needed | The password must be long and random |
| AI runs on Groq's free plan (GPT-OSS 120B) | No cost, and the answer format is enforced | 100 requests a day and one or two a minute. The same view is only asked once per server, and the page says so when the limit is reached |
| AI gets totals, never rows or typed text | Low cost, private, and a crafted link cannot inject instructions | It can only comment on what the totals show |

## Assumptions about the data

- **Each row is an item, not an order.** Orders are counted by distinct `BillNo`. I checked that no `BillNo` is shared between outlets, times, order types or payments.
- **Revenue is `Price × Quantity`.** There are no discount, tax or refund columns.
- **Amounts are Indian rupees**, because the outlets are in Bengaluru. Large amounts use lakh (L) and crore (Cr).
- **Filtering by category or item** counts only the matching items, so "average order value" is relabelled in that view.
- **Zero-price items** (two dips) are real sales and count towards orders and units.
- `Brand` has a single value, so it is not offered as a filter. The brief also suggests region and status, which the data does not have.
- "Last 30 days" counts back from the last day in the data, 16 June 2026.
- For ranges over 92 days, the trend shows the **average per day for each week**, so an incomplete week does not look like a fall in sales.

## What the data shows

- 7 pm to 10 pm brings in 36% of orders, with a second peak around lunch.
- Combos are 14% of the lines sold but 29% of revenue.
- Average order value is almost the same everywhere (₹625 to ₹632), so outlets differ by number of orders, not by spend per order.
- Days of the week differ by less than 3%, and there is no clear growth or decline over the year.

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

**Optional: rebuild the database.** Put `data.xlsx` in the project folder and run `python scripts/build_db.py`.

The API documentation is at `/api/docs`.

## Tests

```bash
python -m pytest                 # data checks, API, sign-in, AI error handling
npm test                         # calculations and formatting
npm run build && npm run preview # then, with the API running:
npm run test:e2e                 # real browser, needs Google Chrome
```

- The API tests compare every figure with a separate plain-Python recalculation from the rows.
- The browser tests cover filters, sharing by URL, tables, export, sign-in, failures, animations, accessibility (axe) and six screen widths. Set `DASHBOARD_PASSWORD` to the server's password to include sign-in.
- AI tests use a stand-in, so they need no key and cost nothing.

## Deploy

1. Import the repository in [Vercel](https://vercel.com/new). `vercel.json` already contains the settings.
2. Add `DASHBOARD_PASSWORD`, `SESSION_SECRET` and, for AI, `GROQ_API_KEY` ([free key](https://console.groq.com/keys)) as environment variables.
3. In the GitHub repository, set the Actions variable `LIVE_URL` to the site's address to test it after each deployment.

Every push to `main` is then deployed and checked automatically.

## With more time

Individual accounts with roles, rate limiting on sign-in, scheduled data imports, and comparing any two periods or outlets side by side.

Built with the help of Claude Code.
