"""Read-only analytics API over the DuckDB file built by scripts/build_db.py."""

import tempfile
from datetime import date, timedelta
from pathlib import Path
from typing import Annotated

import duckdb
from fastapi import Depends, FastAPI, HTTPException, Query, Response
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

DB = Path(__file__).resolve().parent.parent / "data" / "sales.duckdb"
DIMENSIONS = ("outlet", "category", "order_type", "payment")
# orders is a distinct count because one order spans several rows.
METRICS = """coalesce(sum(revenue), 0)::double as revenue, count(distinct order_id) as orders,
             coalesce(sum(quantity), 0)::bigint as units, count(*) as line_items"""
# The data only changes with a deployment, which also clears Vercel's CDN cache.
CACHE = {"Cache-Control": "public, max-age=300, s-maxage=31536000"}

app = FastAPI(title="Burger Town Analytics API", docs_url="/api/docs", openapi_url="/api/openapi.json")
db = duckdb.connect(str(DB), read_only=True)
FIRST_DAY, LAST_DAY = db.execute("select min(ordered_at)::date, max(ordered_at)::date from sales").fetchone()


def rows(sql: str, params: list) -> list[dict]:
    # A cursor per query: FastAPI runs requests in threads and a DuckDB connection is not thread-safe.
    with db.cursor() as cur:
        result = cur.execute(sql, params)
        names = [column[0] for column in result.description]
        return [dict(zip(names, row)) for row in result.fetchall()]


class Filters:
    def __init__(
        self,
        start: date = FIRST_DAY,
        end: date = LAST_DAY,
        outlet: Annotated[list[str], Query()] = [],
        category: Annotated[list[str], Query()] = [],
        order_type: Annotated[list[str], Query()] = [],
        payment: Annotated[list[str], Query()] = [],
    ):
        if start > end:
            raise HTTPException(422, "start must not be after end")
        # Clamping also bounds the size of the daily series.
        self.start, self.end = max(start, FIRST_DAY), min(end, LAST_DAY)
        self.chosen = {"outlet": outlet, "category": category, "order_type": order_type, "payment": payment}

    def where(self, start: date | None = None, end: date | None = None) -> tuple[str, list]:
        clauses = ["ordered_at >= ?", "ordered_at < ?"]
        params = [start or self.start, (end or self.end) + timedelta(days=1)]
        for column, values in self.chosen.items():
            if values:
                clauses.append(f"{column} in ({', '.join('?' * len(values))})")
                params += values
        return "where " + " and ".join(clauses), params


@app.get("/api/filters")
def filters(response: Response) -> dict:
    response.headers.update(CACHE)
    options = {
        column: [r["value"] for r in rows(f"select distinct {column} as value from sales order by 1", [])]
        for column in DIMENSIONS
    }
    return {"start": FIRST_DAY, "end": LAST_DAY, "options": options}


@app.get("/api/dashboard")
def dashboard(response: Response, f: Annotated[Filters, Depends()]) -> dict:
    """Everything the page shows, in one response, so all numbers come from the same filters."""
    response.headers.update(CACHE)
    where, params = f.where()

    def by(expression: str, order: str = "revenue desc, name") -> list[dict]:
        return rows(f"select {expression} as name, {METRICS} from sales {where} group by 1 order by {order}", params)

    # Compare with the period of equal length just before, only if the data fully covers it.
    previous = None
    before = f.start - timedelta(days=(f.end - f.start).days + 1)
    if FIRST_DAY <= before < f.start:
        w, p = f.where(before, f.start - timedelta(days=1))
        previous = rows(f"select {METRICS} from sales {w}", p)[0]

    return {
        "start": f.start,
        "end": f.end,
        "totals": rows(f"select {METRICS} from sales {where}", params)[0],
        "previous": previous,
        # Days without a sale must show as zero, not vanish from the line.
        "daily": rows(
            f"""select day::date as name, coalesce(revenue, 0) as revenue, coalesce(orders, 0) as orders
                from generate_series(?::timestamp, ?::timestamp, interval 1 day) as days(day)
                left join (select ordered_at::date as sold_on, {METRICS} from sales {where} group by 1) on sold_on = day
                order by 1""",
            [f.start, f.end, *params],
        ),
        "hourly": by("hour(ordered_at)", "name"),
        "outlets": by("outlet"),
        "categories": by("category"),
        "order_types": by("order_type"),
        "payments": by("payment"),
        "items": by("item"),
    }


@app.get("/api/export.csv")
def export(f: Annotated[Filters, Depends()]) -> FileResponse:
    """The filtered line items. Gzipped because Vercel caps a response at 4.5 MB; browsers unzip it."""
    where, params = f.where()
    folder = tempfile.TemporaryDirectory()
    path = Path(folder.name) / "sales.csv.gz"
    with db.cursor() as cur:
        cur.execute(
            f"copy (select * from sales {where} order by ordered_at, order_id) to '{path.as_posix()}' (header, compression gzip)",
            params,
        )
    return FileResponse(
        path,
        media_type="text/csv",
        filename=f"burger-town_{f.start}_{f.end}.csv",
        headers={"Content-Encoding": "gzip", **CACHE},
        background=BackgroundTask(folder.cleanup),
    )
