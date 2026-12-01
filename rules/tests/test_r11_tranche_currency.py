"""R11 tranche continuity on a multi-currency deal.

Finloc (layout move-trust-settrep-multicurrency-v1) lists a tranche once per currency page in all_tranches, CAD page
first; a row carries tranche / opening / closing only. Keyed by tranche number alone, the USD row for tranche 13
(closing 0) replaced the CAD row, so tranche 13 looked new every month and its opening (80,889.73 in May 2026,
74,396.61 in June, 67,882.87 in July) was "explained by new tranches": enough to excuse a contract-count increase, or
a break of that amount on one currency. Rows are now keyed by (tranche number, which listing of that number).

In the repo: the Finloc July reference (its all_tranches is the July extraction's) against the June extraction's
all_tranches as written (fixtures/extractions/move-trust-finloc-2026-06.all-tranches.json). The last tests run the
real reports chained; they need the PDFs (EXTRACT_SAMPLES_DIR, as worker/extract/tests)."""
import copy, functools, glob, json, os, pathlib
import pytest
from rules import checks, run
from rules.engine import Context
from rules.tests.fixtures import make_fixtures as mf

ROOT = pathlib.Path(__file__).resolve().parents[2]
JUNE_TRANCHES = json.loads((ROOT / "rules/tests/fixtures/extractions/move-trust-finloc-2026-06.all-tranches.json").read_text(encoding="utf-8"))
SPURIOUS = 67882.87     # tranche 13's CAD opening in July 2026: what the number-only key called a new tranche

def finloc():
    """(July 2026 reference deal, June as its prior: the reference's own June rows plus June's tranche list)."""
    d = mf.load_deal(mf.FINLOC)
    p = mf.prior_from_history(d); p["tranche_balance"]["all_tranches"] = copy.deepcopy(JUNE_TRANCHES)
    return d, p

def r11(d, p): return run({"meta": {**mf.META, "template_id": "move-trust-settrep-v1"}, "deal": d, "sources": {}}, Context(prior=p), only={"R11"})

def test_the_tranche_is_listed_once_per_currency_page():
    d, p = finloc()
    for rows in (d["tranche_balance"]["all_tranches"], p["tranche_balance"]["all_tranches"]):
        t13 = [r for r in rows if r["tranche"] == 13]
        assert len(t13) == 2 and t13[0]["closing"] > 0 and t13[1] == {"tranche": 13, "opening": 0.0, "closing": 0.0}
    assert [r["opening"] for r in d["tranche_balance"]["all_tranches"] if r["tranche"] == 13][0] == SPURIOUS
    # what the number-only key did: the USD row's zero closing stood for tranche 13
    by_number = {t["tranche"]: t["closing"] or 0 for t in p["tranche_balance"]["all_tranches"]}
    assert by_number[13] == 0

def test_finloc_has_no_new_tranche_and_no_finding():
    d, p = finloc()
    prior_open, new = checks._new_tranches(d, p)
    assert new == [] and prior_open[(13, 0)] == SPURIOUS and prior_open[(13, 1)] == 0
    assert r11(d, p) == []

def test_a_break_on_one_currency_equal_to_the_old_spurious_amount_raises():
    """One change: the CAD opening 48,017,884.01 read 67,882.87 higher. It used to equal "explained by new tranches"
    and pass."""
    d, p = finloc()
    d["tranche_balance"]["by_currency"]["cad_opening"] = round(d["tranche_balance"]["by_currency"]["cad_opening"] + SPURIOUS, 2)
    [f] = r11(d, p)
    assert f["severity"] == "block" and f["context"]["currency"] == "CAD" and f["difference"] == SPURIOUS
    assert f["context"]["explained_by_new_tranches"] == 0 and f["context"]["new_tranches"] == []
    assert "CAD opening 48085766.88" in f["message"]

def test_a_contract_count_increase_is_no_longer_excused():
    """One change: opening contracts 344 read as 345 (June closed on 344). No tranche is new, so nothing excuses it."""
    d, p = finloc()
    assert d["contracts"]["opening"] == p["contracts"]["closing"] == 344.0
    d["contracts"]["opening"] = 345.0
    [f] = r11(d, p)
    assert f["unit"] == "count" and (f["our_value"], f["report_value"], f["difference"]) == (344.0, 345.0, 1.0)
    assert f["context"]["explained_by_new_tranches"] == 0 and f["context"]["new_tranches"] == []

def test_a_tranche_new_on_one_currency_page_only_is_still_new():
    """The second listing of a number opening where it was zero before is a new tranche, whatever the first holds."""
    d, p = finloc()
    usd = next(r for r in p["tranche_balance"]["all_tranches"][::-1] if r["tranche"] == 23)     # a real USD row, as if not yet funded in June
    usd["closing"] = 0.0
    _, new = checks._new_tranches(d, p)
    assert [(t["tranche"], t["opening"]) for t in new] == [(23, 2965018.35)]

def test_rows_that_name_their_currency_are_keyed_by_it():
    rows = [{"tranche": 13, "currency": "USD", "opening": 0.0, "closing": 0.0}, {"tranche": 13, "currency": "cad", "opening": SPURIOUS, "closing": 61322.93}]
    assert [k for k, _ in checks._tranche_rows(rows)] == [(13, "USD"), (13, "CAD")]          # the order of the pages does not matter then
    assert checks._tranche_rows(None) == [] and checks._tranche_rows("x") == [] and checks._tranche_rows([None, 3]) == []

@pytest.mark.parametrize("name", sorted(p.name for p in (ROOT / "docs/dashboard-json").glob("[fm]*.dashboard.json") if "finloc" not in p.name))
def test_single_currency_lists_key_as_the_number_alone_did(name):
    rows = mf.load_deal(name)["tranche_balance"].get("all_tranches") or []
    keyed = checks._tranche_rows(rows)
    assert [k for k, _ in keyed] == [(r["tranche"], 0) for r in rows] and len({k for k, _ in keyed}) == len(rows)
    assert {k[0]: t.get("closing") or 0 for k, t in keyed} == {t["tranche"]: t.get("closing") or 0 for t in rows}

# ---------------------------------------------------------------- the real reports, chained
SAMPLES = pathlib.Path(os.environ.get("EXTRACT_SAMPLES_DIR") or ROOT / "data" / "samples") / "move-trust"
needs_samples = pytest.mark.skipif(not glob.glob(str(SAMPLES / "*.pdf")), reason="sample SetReps not present (EXTRACT_SAMPLES_DIR / data/samples)")

@functools.lru_cache(maxsize=None)
def _extract(name):
    from worker.extract import extract
    return extract(str(SAMPLES / name), "move-trust-settrep-v1", upload_id=mf.META["upload_id"])

@needs_samples
@pytest.mark.parametrize("prior,report,old_spurious", [("04", "05", 80889.73), ("05", "06", 74396.61), ("06", "07", 67882.87)])
def test_finloc_reports_have_no_new_tranche(prior, report, old_spurious):
    p, ex = _extract(f"Finloc-2026{prior}-SETTREP.pdf")["deal"], _extract(f"Finloc-2026{report}-SETTREP.pdf")
    d = ex["deal"]
    by_number = {t["tranche"]: t["closing"] or 0 for t in p["tranche_balance"]["all_tranches"]}
    assert sum(t["opening"] for t in d["tranche_balance"]["all_tranches"] if t["opening"] and not by_number.get(t["tranche"])) == old_spurious
    assert checks._new_tranches(d, p)[1] == []
    assert run(ex, Context(prior=p), only={"R11"}) == []
    broken = copy.deepcopy(ex)      # one change: a CAD break of exactly the old spurious amount
    bc = broken["deal"]["tranche_balance"]["by_currency"]; bc["cad_opening"] = round(bc["cad_opening"] + old_spurious, 2)
    [f] = run(broken, Context(prior=p), only={"R11"})
    assert f["context"]["currency"] == "CAD" and f["difference"] == old_spurious and f["context"]["explained_by_new_tranches"] == 0

@needs_samples
@pytest.mark.parametrize("prior,report,tranche,opening", [("04", "05", 156, 6901965.07), ("06", "07", 157, 4464050.18)])
def test_tlfc_lp_opening_gap_is_still_explained_by_its_new_tranche(prior, report, tranche, opening):
    p, ex = _extract(f"TLFC_LP-2026{prior}-SETTREP.pdf")["deal"], _extract(f"TLFC_LP-2026{report}-SETTREP.pdf")
    d = ex["deal"]
    assert [(t["tranche"], t["opening"]) for t in checks._new_tranches(d, p)[1]] == [(tranche, opening)]
    assert round(d["tranche_balance"]["opening"] - p["tranche_balance"]["closing"], 2) == opening
    assert d["contracts"]["opening"] > p["contracts"]["closing"]
    assert run(ex, Context(prior=p), only={"R11"}) == []
    gone = copy.deepcopy(ex)        # without the new tranche's row the same gap blocks, with nothing explained
    gone["deal"]["tranche_balance"]["all_tranches"] = [t for t in d["tranche_balance"]["all_tranches"] if t["tranche"] != tranche]
    [f] = run(gone, Context(prior=p), only={"R11"})
    assert f["difference"] == opening and f["context"]["explained_by_new_tranches"] == 0
