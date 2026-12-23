"""Read-only analytics API over the DuckDB file built by scripts/build_db.py.

Aggregates are public and cached. Raw-data export and AI insights need a sign-in.
"""

import hashlib
import hmac
import json
import logging
import os
import tempfile
import time
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Annotated

import duckdb
import httpx2
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.background import BackgroundTask

DB = Path(__file__).resolve().parent.parent / "data" / "sales.duckdb"
DIMENSIONS = ("outlet", "category", "item", "order_type", "payment")
# orders is a distinct count because one order spans several rows.
METRICS = """coalesce(sum(revenue), 0)::double as revenue, count(distinct order_id) as orders,
             coalesce(sum(quantity), 0)::bigint as units, count(*) as line_items"""
# The data only changes with a deployment, which also clears Vercel's CDN cache.
CACHE = {"Cache-Control": "public, max-age=300, s-maxage=31536000"}
PRIVATE = {"Cache-Control": "private, no-store"}
SESSION_SECONDS = 12 * 60 * 60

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
        start: date | None = None,
        end: date | None = None,
        outlet: Annotated[list[str], Query()] = [],
        category: Annotated[list[str], Query()] = [],
        item: Annotated[list[str], Query()] = [],
        order_type: Annotated[list[str], Query()] = [],
        payment: Annotated[list[str], Query()] = [],
    ):
        if start and end and start > end:
            raise HTTPException(422, "start must not be after end")
        # Clamping also bounds the size of the daily series.
        self.start, self.end = max(start or FIRST_DAY, FIRST_DAY), min(end or LAST_DAY, LAST_DAY)
        self.chosen = {"outlet": outlet, "category": category, "item": item, "order_type": order_type, "payment": payment}

    def where(self, start: date | None = None, end: date | None = None) -> tuple[str, list]:
        clauses = ["ordered_at >= ?", "ordered_at < ?"]
        params = [start or self.start, (end or self.end) + timedelta(days=1)]
        for column, values in self.chosen.items():
            if values:
                clauses.append(f"{column} in ({', '.join('?' * len(values))})")
                params += values
        return "where " + " and ".join(clauses), params

    def by(self, expression: str, order: str = "revenue desc, name") -> list[dict]:
        where, params = self.where()
        return rows(f"select {expression} as name, {METRICS} from sales {where} group by 1 order by {order}", params)

    def totals(self) -> dict:
        where, params = self.where()
        return rows(f"select {METRICS} from sales {where}", params)[0]

    def previous(self) -> dict | None:
        """The period of equal length just before, only if the data fully covers it."""
        days = (self.end - self.start).days + 1
        if not 1 <= days <= (self.start - FIRST_DAY).days:
            return None
        where, params = self.where(self.start - timedelta(days=days), self.start - timedelta(days=1))
        return rows(f"select {METRICS} from sales {where}", params)[0]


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
    return {
        "start": f.start,
        "end": f.end,
        "totals": f.totals(),
        "previous": f.previous(),
        # Days without a sale must show as zero, not vanish from the line.
        "daily": rows(
            f"""select day::date as name, coalesce(revenue, 0) as revenue, coalesce(orders, 0) as orders
                from generate_series(?::timestamp, ?::timestamp, interval 1 day) as days(day)
                left join (select ordered_at::date as sold_on, {METRICS} from sales {where} group by 1) on sold_on = day
                order by 1""",
            [f.start, f.end, *params],
        ),
        "hourly": f.by("hour(ordered_at)", "name"),
        "outlets": f.by("outlet"),
        "categories": f.by("category"),
        "order_types": f.by("order_type"),
        "payments": f.by("payment"),
        "items": f.by("item"),
    }


def session_signature(expires: str) -> str:
    return hmac.new(os.environ["SESSION_SECRET"].encode(), expires.encode(), hashlib.sha256).hexdigest()


def auth_ready() -> bool:
    # Without a password and a proper secret nobody can sign in, so the protected routes stay shut.
    return bool(os.getenv("DASHBOARD_PASSWORD")) and len(os.getenv("SESSION_SECRET", "")) >= 32


def signed_in(request: Request) -> bool:
    expires, _, signature = request.cookies.get("session", "").partition(".")
    return (
        auth_ready()
        and hmac.compare_digest(signature.encode(), session_signature(expires).encode())
        and int(expires) > time.time()
    )


def require_sign_in(request: Request) -> None:
    if not signed_in(request):
        raise HTTPException(401, "Please sign in.")


class Credentials(BaseModel):
    password: str = Field(max_length=200)


@app.get("/api/session")
def session(request: Request, response: Response) -> dict:
    response.headers.update(PRIVATE)
    return {"signed_in": signed_in(request), "sign_in_enabled": auth_ready(), "ai_enabled": bool(os.getenv("GROQ_API_KEY"))}


# shortcut: attempts are not rate limited, which needs shared storage; until then the password must be long.
@app.post("/api/session", status_code=204)
def sign_in(credentials: Credentials, response: Response) -> None:
    if not auth_ready():
        raise HTTPException(503, "Sign-in is not set up on this server.")
    if not hmac.compare_digest(credentials.password.encode(), os.environ["DASHBOARD_PASSWORD"].encode()):
        raise HTTPException(401, "That password is not correct.")
    expires = str(int(time.time()) + SESSION_SECONDS)
    response.headers.update(PRIVATE)
    # Strict same-site cookies are not sent with requests that other websites trigger.
    response.set_cookie(
        "session",
        f"{expires}.{session_signature(expires)}",
        max_age=SESSION_SECONDS,
        httponly=True,
        samesite="strict",
        secure=bool(os.getenv("VERCEL")),
    )


@app.delete("/api/session", status_code=204)
def sign_out(response: Response) -> None:
    response.headers.update(PRIVATE)
    response.delete_cookie("session")


class Insight(BaseModel):
    model_config = ConfigDict(extra="forbid")  # Groq's strict mode requires closed objects.
    title: str = Field(description="The finding in at most 8 words")
    detail: str = Field(description="One or two sentences with the figures behind it")
    action: str = Field(description="One concrete step the owner could take")


class Insights(BaseModel):
    model_config = ConfigDict(extra="forbid")
    insights: list[Insight]


# Each model has its own free limit, so the second one steps in when the first is used up.
AI_MODELS = ("openai/gpt-oss-120b", "openai/gpt-oss-20b")
AI_PROMPT = """You advise the owner of a burger chain in Bengaluru. You get sales totals as JSON.
Give the three findings most useful for running the business, most important first.
- Quote amounts, percentages and times exactly as they are written in the data. Never add up, average or convert figures.
- Prefer findings that combine two parts of the data over restating the largest number.
- Figures within 10% of each other are the same for this purpose. Never build a finding on such a difference.
- Profit, margins, costs, stock and customer opinions are not in the data. Never state or hint at them, not even in the next step.
- spent_on_this_per_order is only the part of an order spent on that category or item, never the value of the whole order.
- If only_part_of_each_order is true, no figure describes whole orders.
- Each next step must be one specific action that follows from the finding.
- Write short, plain English for a busy owner. Never use the field names from the data."""


def rupees(amount: float) -> str:
    if amount >= 1e7:
        return f"₹{amount / 1e7:.2f} crore"
    return f"₹{amount / 1e5:.1f} lakh" if amount >= 1e5 else f"₹{amount:,.0f}"


def summary_for_ai(f: Filters) -> dict:
    """Amounts and times are written out as the page shows them, so the AI only has to quote them."""
    totals, previous = f.totals(), f.previous()
    where, params = f.where()

    def written(group: dict) -> dict:
        return {**group, "revenue": rupees(group["revenue"])}

    def clock(hour: int) -> str:
        return f"{hour % 12 or 12} {'am' if hour % 24 < 12 else 'pm'}"

    # Spend per order barely differs between outlets, hours or payments, so sending it there invites false findings.
    def shares(groups: list[dict], spend: bool = False) -> list[dict]:
        return [
            {
                "name": g["name"],
                "revenue": rupees(g["revenue"]),
                "revenue_share_percent": round(100 * g["revenue"] / totals["revenue"], 1) if totals["revenue"] else 0,
                "orders": g["orders"],
                "order_share_percent": round(100 * g["orders"] / totals["orders"], 1),
                **({"spent_on_this_per_order": rupees(g["revenue"] / g["orders"])} if spend else {}),
            }
            for g in groups
        ]

    months = rows(
        f"""select strftime(day, '%Y-%m') as month, count(*) as days, round(avg(revenue)) as average_revenue_per_day
           from (select ordered_at::date as day, sum(revenue)::double as revenue from sales {where} group by 1) group by 1 order by 1""",
        params,
    )
    return {
        "from": str(f.start),
        "to": str(f.end),
        # Only the fact that a filter is set, never its text, so a crafted link cannot slip instructions in.
        "only_part_of_each_order": bool(f.chosen["category"] or f.chosen["item"]),
        "totals": written(totals),
        "same_length_period_before": previous and written(previous),
        "months": [{**m, "average_revenue_per_day": rupees(m["average_revenue_per_day"])} for m in months],
        "hours": shares([{**h, "name": f"{clock(h['name'])} to {clock(h['name'] + 1)}"} for h in f.by("hour(ordered_at)", "name")]),
        "outlets": shares(f.by("outlet")),
        "categories": shares(f.by("category"), spend=True),
        "order_types": shares(f.by("order_type")),
        "payments": shares(f.by("payment")),
        "top_items": shares(f.by("item")[:15], spend=True),
    }


@lru_cache(maxsize=256)
def ask_ai(summary: str) -> list[dict]:
    """Cached by its input, so the same view uses the free daily quota once per server. Failures are not cached."""
    try:
        for model in AI_MODELS:
            response = httpx2.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {os.environ['GROQ_API_KEY']}"},
                json={
                    "model": model,
                    "reasoning_effort": "medium",
                    # The free plan allows 8,000 tokens a minute, and the question takes up to 3,600 of them.
                    "max_completion_tokens": 3000,
                    "messages": [
                        {"role": "system", "content": AI_PROMPT},
                        {"role": "user", "content": summary},
                        # Without a last instruction the model sometimes repeats the data instead of answering.
                        {"role": "user", "content": "Write the three findings now. Do not repeat the data."},
                    ],
                    "response_format": {
                        "type": "json_schema",
                        "json_schema": {"name": "insights", "strict": True, "schema": Insights.model_json_schema()},
                    },
                },
                timeout=50,
            )
            if response.status_code != 429:
                break
        response.raise_for_status()
        insights = Insights.model_validate_json(response.json()["choices"][0]["message"]["content"]).insights
    except httpx2.HTTPStatusError as error:
        logging.error("AI request refused: %s %s", error.response.status_code, error.response.text[:500])
        if error.response.status_code == 429:
            raise HTTPException(503, "The AI service is busy or has reached its free limit. Please try again in a minute.")
        raise HTTPException(502, "The AI service could not answer. Please try again in a minute.")
    except httpx2.HTTPError as error:
        logging.error("AI service not reached: %s: %s", type(error).__name__, error)
        raise HTTPException(502, "The AI service could not be reached. Please try again later.")
    except (ValueError, LookupError, TypeError) as error:  # cut-off JSON, or a reply in another shape
        logging.error("AI reply not usable: %s: %s", type(error).__name__, error)
        raise HTTPException(502, "The AI did not return a usable answer. Please try again.")
    if not insights:
        raise HTTPException(502, "The AI did not return a usable answer. Please try again.")
    return [insight.model_dump() for insight in insights]


@app.post("/api/insights", dependencies=[Depends(require_sign_in)])
def ai_insights(response: Response, f: Annotated[Filters, Depends()]) -> dict:
    response.headers.update(PRIVATE)
    if not os.getenv("GROQ_API_KEY"):
        raise HTTPException(503, "AI insights are not set up on this server.")
    if not f.totals()["line_items"]:
        raise HTTPException(422, "No sales match these filters.")
    return {"insights": ask_ai(json.dumps(summary_for_ai(f), ensure_ascii=False))}


@app.get("/api/export.csv", dependencies=[Depends(require_sign_in)])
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
        headers={"Content-Encoding": "gzip", **PRIVATE},
        background=BackgroundTask(folder.cleanup),
    )
