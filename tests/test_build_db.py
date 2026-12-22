"""The ETL must accept good data and refuse bad data without touching the existing database."""

import duckdb
import pytest

from scripts.build_db import build

GOOD = {
    "BillNo": "1", "Outlet_Name": "'MG Road'", "Order_Datetime": "timestamp '2026-04-03 13:05:09'",
    "Group": "'Sides'", "Order_Type": "'Dine-In'", "Item": "'Fries'", "Price": "99.5", "Quantity": "2",
    "Settlement": "'Cash'", "Brand": "'Burger Town'",
}


@pytest.fixture
def run(tmp_path):
    def run(*changes):
        source, target = tmp_path / "in.xlsx", tmp_path / "out.duckdb"
        selects = " union all ".join(
            "select " + ", ".join(f'{value} as "{name}"' for name, value in {**GOOD, **change}.items())
            for change in changes
        )
        duckdb.sql(f"install excel; load excel; copy ({selects}) to '{source.as_posix()}' (format xlsx, header true)")
        build(source, target)
        with duckdb.connect(str(target), read_only=True) as con:
            return con.execute("select order_id, strftime(ordered_at, '%d %b %Y %H:%M:%S'), revenue::double from sales order by all").fetchall()

    return run


def test_good_rows_are_loaded_with_day_and_month_the_right_way_round(run):
    assert run({}, {"Item": "'Coke'", "Price": "0"}) == [(1, "03 Apr 2026 13:05:09", 0), (1, "03 Apr 2026 13:05:09", 199)]


@pytest.mark.parametrize(
    "second_row, reason",
    [
        ({"Quantity": "null"}, "missing or blank"),
        ({"Outlet_Name": "null"}, "missing or blank"),
        ({"Order_Datetime": "null"}, "missing or blank"),
        ({"Settlement": "'  '"}, "missing or blank"),
        ({"Price": "-5"}, "negative price"),
        ({"Quantity": "0"}, "non-positive quantity"),
        ({"Outlet_Name": "'JP Nagar'"}, "several outlets"),
        ({"Order_Datetime": "timestamp '2026-04-03 13:05:10'"}, "several outlets"),
        ({"Settlement": "'Card'"}, "several outlets"),
        ({"Item": "'Fries'"}, "duplicate line items"),
    ],
    ids=str,
)
def test_bad_rows_stop_the_build_and_keep_the_old_database(run, tmp_path, second_row, reason):
    run({})
    before = (tmp_path / "out.duckdb").read_bytes()
    with pytest.raises(SystemExit, match=reason):
        run({}, {"Item": "'Coke'", **second_row})
    assert (tmp_path / "out.duckdb").read_bytes() == before
    assert not (tmp_path / "out.tmp").exists()
