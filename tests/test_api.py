"""Every number is compared with a plain-Python recalculation of the rows, not with another SQL query."""

import csv
import io
import os
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from api.index import app, db

# The export needs a session, so most tests use a signed-in client.
os.environ.update(DASHBOARD_PASSWORD="correct horse battery", SESSION_SECRET="s" * 32, GROQ_API_KEY="test-key")
client = TestClient(app)
assert client.post("/api/session", json={"password": "correct horse battery"}).status_code == 204
SALES = db.execute(
    "select order_id, ordered_at, outlet, category, item, order_type, payment, price::double, quantity from sales"
).fetchall()
COLUMN = {"outlet": 2, "category": 3, "item": 4, "order_type": 5, "payment": 6}
FIRST, LAST = date(2025, 6, 17), date(2026, 6, 16)


def pick(start=FIRST, end=LAST, **chosen):
    return [
        r for r in SALES
        if start <= r[1].date() <= end and all(r[COLUMN[k]] in v for k, v in chosen.items())
    ]


def totals(sales):
    return {
        "revenue": sum(r[7] * r[8] for r in sales),
        "orders": len({r[0] for r in sales}),
        "units": sum(r[8] for r in sales),
        "line_items": len(sales),
    }


def grouped(sales, key):
    groups = defaultdict(list)
    for r in sales:
        groups[key(r)].append(r)
    return {name: totals(group) for name, group in groups.items()}


def named(result):
    return {r["name"]: {k: v for k, v in r.items() if k != "name"} for r in result}


def get(**params):
    response = client.get("/api/dashboard", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_full_dataset_matches_the_source_file():
    # Figures read straight from data.xlsx with pandas, before any of this code existed.
    assert get()["totals"] == {"revenue": 69480952, "orders": 110478, "units": 434448, "line_items": 300000}


@pytest.mark.parametrize(
    "filters",
    [
        {},
        {"outlet": ["Koramangala"]},
        {"outlet": ["MG Road", "JP Nagar"], "order_type": ["Delivery"]},
        {"category": ["Burgers"]},
        {"category": ["Extras"], "payment": ["Dineout"]},
        {"start": date(2026, 1, 1), "end": date(2026, 1, 31)},
        {"start": date(2026, 2, 28), "end": date(2026, 2, 28), "outlet": ["Whitefield"], "category": ["Desserts"]},
        {"item": ["Coke", "Dip - Mayo"]},
        {"category": ["Drinks"], "item": ["Coke", "Coleslaw"]},
        {"item": ["Dip - Mayo"]},  # sold, but free
        {"order_type": ["Dine-In"], "payment": ["SwiggyPay"]},  # never happens in the data
    ],
    ids=str,
)
def test_every_section_matches_a_manual_recalculation(filters):
    data, sales = get(**filters), pick(**filters)
    assert data["totals"] == totals(sales)
    for section, column in [
        ("outlets", "outlet"), ("categories", "category"), ("order_types", "order_type"),
        ("payments", "payment"), ("items", "item"),
    ]:
        assert named(data[section]) == grouped(sales, lambda r: r[COLUMN[column]]), section
        assert [r["revenue"] for r in data[section]] == sorted((r["revenue"] for r in data[section]), reverse=True)
    assert named(data["hourly"]) == grouped(sales, lambda r: r[1].hour)

    start, end = filters.get("start", FIRST), filters.get("end", LAST)
    days = grouped(sales, lambda r: r[1].date())
    zero = {"revenue": 0, "orders": 0}
    assert data["daily"] == [
        {"name": str(day), **{k: days.get(day, zero)[k] for k in zero}}
        for day in (start + timedelta(n) for n in range((end - start).days + 1))
    ]


def test_previous_period_is_the_same_length_and_just_before():
    january = get(start="2026-01-01", end="2026-01-31", outlet="HSR Layout")
    assert january["previous"] == totals(pick(date(2025, 12, 1), date(2025, 12, 31), outlet=["HSR Layout"]))


def test_previous_period_boundaries():
    assert get(start="2025-06-18", end="2025-06-18")["previous"] == totals(pick(FIRST, FIRST))
    assert get(start="2025-06-18", end="2025-06-19")["previous"] is None  # only one earlier day exists
    assert get()["previous"] is None


def test_both_ends_of_the_date_range_are_included():
    # The last sale is at 23:48 on the last day, so a midnight cut-off would lose it.
    assert get(start=LAST, end=LAST)["totals"] == totals(pick(LAST, LAST))
    assert get(start=FIRST, end=FIRST)["totals"] == totals(pick(FIRST, FIRST))


def test_dates_outside_the_data_are_clamped():
    wide = get(start="0001-01-01", end="9999-12-31")
    assert (wide["start"], wide["end"], len(wide["daily"])) == ("2025-06-17", "2026-06-16", 365)
    for start, end in [("2026-06-17", "2026-06-17"), ("2030-01-01", "2030-02-01"), ("2020-01-01", "2020-02-01"), ("9999-12-31", "9999-12-31")]:
        data = get(start=start, end=end)
        assert data["totals"] == {"revenue": 0, "orders": 0, "units": 0, "line_items": 0}
        assert (data["daily"], data["previous"]) == ([], None)


@pytest.mark.parametrize("query", ["start=2026-02-30", "end=31-01-2026", "start=abc", "start=2026-02-01&end=2026-01-01"])
@pytest.mark.parametrize("path", ["/api/dashboard", "/api/export.csv"])
def test_bad_dates_are_rejected_and_not_cached(path, query):
    response = client.get(f"{path}?{query}")
    assert response.status_code == 422
    assert "cache-control" not in response.headers


@pytest.mark.parametrize("value", ["Nowhere", "", "' or 1=1 --", "x'); drop table sales; --", "दुकान"])
def test_unknown_or_hostile_values_match_nothing(value):
    assert get(outlet=value)["totals"]["line_items"] == 0
    assert get()["totals"]["line_items"] == 300000


def test_one_date_outside_the_data_finds_nothing():
    for outside in ({"start": "2027-01-01"}, {"end": "2020-01-01"}):
        assert get(**outside)["totals"]["line_items"] == 0


def test_filter_options():
    data = client.get("/api/filters").json()
    assert (data["start"], data["end"]) == (str(FIRST), str(LAST))
    assert data["options"] == {k: sorted({r[COLUMN[k]] for r in SALES}) for k in COLUMN}


@pytest.mark.parametrize("path", ["/api/filters", "/api/dashboard"])
def test_public_responses_are_cacheable(path):
    assert "s-maxage" in client.get(path).headers["cache-control"]


def test_export_contains_exactly_the_filtered_rows():
    response = client.get("/api/export.csv", params={"start": "2026-01-01", "end": "2026-01-31", "outlet": "MG Road"})
    assert 'filename="burger-town_2026-01-01_2026-01-31.csv"' in response.headers["content-disposition"]
    exported = list(csv.DictReader(io.StringIO(response.text)))
    assert [r["ordered_at"] for r in exported] == sorted(r["ordered_at"] for r in exported)
    expected = pick(date(2026, 1, 1), date(2026, 1, 31), outlet=["MG Road"])
    assert sorted((int(r["order_id"]), r["item"], float(r["revenue"])) for r in exported) == sorted(
        (r[0], r[4], r[7] * r[8]) for r in expected
    )


def test_empty_export_still_has_a_header():
    assert client.get("/api/export.csv?outlet=Nowhere").text.strip().startswith("order_id,ordered_at,outlet")


def test_full_export_fits_vercels_response_limit():
    with client.stream("GET", "/api/export.csv") as response:
        assert sum(len(chunk) for chunk in response.iter_raw()) < 4_500_000


def test_parallel_requests_do_not_mix_results():
    outlets = client.get("/api/filters").json()["options"]["outlet"] * 5
    expected = {name: totals(pick(outlet=[name])) for name in set(outlets)}
    with ThreadPoolExecutor(10) as pool:
        for name, data in zip(outlets, pool.map(lambda o: get(outlet=o), outlets)):
            assert data["totals"] == expected[name]
