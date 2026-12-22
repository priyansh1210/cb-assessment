"""ETL: turn the raw Excel file into the DuckDB file the API reads.

Usage: python scripts/build_db.py [data.xlsx]
"""

import sys
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "data" / "sales.duckdb"

# Each query counts rows that break a rule the dashboard relies on. All must be 0.
CHECKS = {
    "missing or blank values": """
        select (select count(*) from sales)
             - (select count(*) from sales where trim(columns(*)::varchar) <> '')""",
    "negative price or non-positive quantity": "select count(*) from sales where price < 0 or quantity <= 0",
    "orders spanning several outlets, times, types or payments": """
        select count(*) from (
            select order_id from sales group by order_id
            having count(distinct (outlet, ordered_at, order_type, payment)) > 1)""",
    "duplicate line items": """
        select count(*) from (select 1 from sales group by order_id, item having count(*) > 1)""",
}


def build(source: Path, target: Path = DB) -> None:
    # Build beside the live file and swap at the end, so a failed run never leaves a broken database.
    temp = target.with_suffix(".tmp")
    temp.unlink(missing_ok=True)
    try:
        with duckdb.connect(str(temp)) as con:
            con.execute("install excel; load excel")
            # Sorted by time so DuckDB can skip whole blocks when a date range is selected.
            con.execute(
                """
                create table sales as
                select BillNo::integer            as order_id,
                       Order_Datetime::timestamp  as ordered_at,
                       Outlet_Name                as outlet,
                       Brand                      as brand,
                       "Group"                    as category,
                       Item                       as item,
                       Order_Type                 as order_type,
                       Settlement                 as payment,
                       Price::decimal(10, 2)      as price,
                       Quantity::integer          as quantity,
                       (Price * Quantity)::decimal(12, 2) as revenue
                from read_xlsx(?, header = true)
                order by ordered_at, order_id
                """,
                [str(source)],
            )
            for rule, query in CHECKS.items():
                if bad := con.execute(query).fetchone()[0]:
                    raise SystemExit(f"Refusing to build: {bad:,} cases of {rule}")
            rows, orders, revenue, first, last = con.execute(
                "select count(*), count(distinct order_id), sum(revenue), min(ordered_at), max(ordered_at) from sales"
            ).fetchone()
        temp.replace(target)
    finally:
        temp.unlink(missing_ok=True)
    print(f"{rows:,} rows, {orders:,} orders, revenue {revenue:,}, {first} to {last}")
    print(f"Wrote {target} ({target.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    build(Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "data.xlsx"))
