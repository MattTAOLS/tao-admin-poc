"""Wave G. R24 "Income parts add up to interest" (contracts/rules.yaml, fn income_parts_sum).

Where the extraction wrote `interest` as the sum of the income parts the layout counts (sources[.../interest] has
kind "derived" and names the parts in derived_from), the parts must add up to it within the money tolerance. Checked
on /tranche_balance/interest and on the current period_history row. No finding where interest is a plain read, where
the source is missing, or where it names no parts.

The fixture is a real extraction (TLFC_Leases-202607: all three parts counted, 54,780.62 + 0 + 208.91). The last
test runs the rule over real extractions of one report per layout; it needs the PDFs (EXTRACT_SAMPLES_DIR, as
worker/extract/tests)."""
import copy, glob, json, os, pathlib
import jsonschema, pytest
from rules import load_rules, run
from rules.engine import Context
from rules.tests.fixtures import make_fixtures as mf

ROOT = pathlib.Path(__file__).resolve().parents[2]
FIX = ROOT / "rules/tests/fixtures"
FINDING_SCHEMA = json.loads((ROOT / "contracts/finding.schema.json").read_text(encoding="utf-8"))
RULE = next(r for r in load_rules()["rules"] if r["id"] == "R24")
TB, ROW = "/tranche_balance", "/period_history/0"

def load(name): return json.loads((FIX / name).read_text(encoding="utf-8"))
def r24(fx): return run({"meta": fx["meta"], "deal": fx["deal"], "sources": fx.get("sources", {})}, Context(), only={"R24"})

def test_contract_entry():
    assert (RULE["fn"], RULE["severity"], RULE["layer"], RULE["phase"]) == ("income_parts_sum", "review", "arithmetic", 1)

def test_derived_and_correct_raises_nothing():
    fx = load("r24-pass.json")
    src = fx["sources"][f"{TB}/interest"]
    assert src["kind"] == "derived" and len(src["derived_from"]) == 3            # the rule applies, and all three parts count
    assert fx["sources"][f"{ROW}/interest"]["derived_from"] == [f"{TB}/interest"]
    assert r24(fx) == []

def test_derived_and_off_by_more_than_tolerance_is_one_review_finding():
    fx = load("r24-fail.json")                                                  # other interest (208.91) not read
    [f] = r24(fx)
    jsonschema.validate(f, FINDING_SCHEMA)
    assert (f["rule_id"], f["severity"], f["layer"], f["status"]) == ("R24", "review", "arithmetic", "open")
    assert f["fields"] == [f"{TB}/interest", f"{TB}/interest_collections", f"{TB}/prepayment_penalties", f"{TB}/other_interest"]
    assert (f["our_value"], f["report_value"], f["difference"], f["unit"]) == (54780.62, fx["deal"]["tranche_balance"]["interest"], 208.91, "currency")
    assert f["tolerance"] == load_rules()["tolerances"]["currency"] and f["targets"] == [f"{TB}/interest"]
    c = f["context"]
    assert (c["computed"], c["interest"]) == (54780.62, 54989.53)
    assert c["parts"] == [{"pointer": f"{TB}/interest_collections", "value": 54780.62}, {"pointer": f"{TB}/prepayment_penalties", "value": 0.0},
                          {"pointer": f"{TB}/other_interest", "value": None}]
    assert (c["interest_collections"], c["prepayment_penalties"], c["other_interest"]) == (54780.62, 0.0, None)
    assert f["message"] == "Income parts add up to 54780.62, the object says interest 54989.53; difference 208.91"
    assert f["source_page"] == 2 and c["page_from"] == "leaf"                    # the page of the interest cell

def test_a_null_part_counts_as_zero():
    """A part the layout counts but the object holds as null is 0, not a missing term."""
    fx = load("r24-pass.json")
    fx["deal"]["tranche_balance"]["prepayment_penalties"] = None                # printed "-", stored 0.0: the sum is unchanged
    assert r24(fx) == []
    fx = load("r24-fail.json")                                                  # ... and in a failing sum the null part is listed with its null
    [f] = r24(fx)
    assert {"pointer": f"{TB}/other_interest", "value": None} in f["context"]["parts"] and f["our_value"] == 54780.62

def test_within_the_money_tolerance_raises_nothing():
    tol = load_rules()["tolerances"]["currency"]
    fx = load("r24-pass.json")
    fx["deal"]["tranche_balance"]["other_interest"] -= tol / 2
    assert r24(fx) == []
    fx["deal"]["tranche_balance"]["other_interest"] -= tol
    assert len(r24(fx)) == 1

def test_plain_read_is_skipped():
    """F-PIL 2.0 and the servicer report: interest is read from the page, not summed. Whatever the parts say."""
    fx = load("r24-fail.json")
    for ptr in (f"{TB}/interest", f"{ROW}/interest"):
        fx["sources"][ptr].update(kind="read", derived_from=None)
    assert r24(fx) == []
    fx["sources"][f"{TB}/interest"]["derived_from"] = [f"{TB}/interest_collections"]     # parts named, but the kind is a read
    assert r24(fx) == []

def test_missing_source_is_skipped():
    """An extraction from before the income parts: no source for interest, or no sources at all."""
    fx = load("r24-fail.json")
    del fx["sources"][f"{TB}/interest"]; del fx["sources"][f"{ROW}/interest"]
    assert r24(fx) == []
    assert run({"meta": fx["meta"], "deal": fx["deal"], "sources": {}}, Context(), only={"R24"}) == []
    assert run({"meta": fx["meta"], "deal": fx["deal"]}, Context(), only={"R24"}) == []

@pytest.mark.parametrize("parts", [None, [], "not a list"])
def test_derived_without_parts_is_skipped(parts):
    fx = load("r24-fail.json")
    fx["sources"][f"{TB}/interest"]["derived_from"] = parts
    assert r24(fx) == []
    fx["sources"][f"{TB}/interest"].pop("derived_from")
    assert r24(fx) == []

def test_only_the_parts_named_are_added():
    """Finloc, TLFC LP and TLFC Loans print other interest without counting it: derived_from names two parts, so the
    third is neither added nor listed."""
    fx = load("r24-pass.json")
    tb = fx["deal"]["tranche_balance"]
    fx["sources"][f"{TB}/interest"]["derived_from"] = [f"{TB}/interest_collections", f"{TB}/prepayment_penalties"]
    [f] = r24(fx)                                                               # interest still carries the 208.91
    assert f["our_value"] == 54780.62 and f["fields"] == [f"{TB}/interest", f"{TB}/interest_collections", f"{TB}/prepayment_penalties"]
    assert "other_interest" not in f["context"] and len(f["context"]["parts"]) == 2
    tb["interest"] = tb["interest_collections"] + tb["prepayment_penalties"]
    fx["deal"]["period_history"][0]["interest"] = tb["interest"]
    assert r24(fx) == []

def test_the_current_period_row_is_checked_when_its_source_is_derived():
    fx = load("r24-pass.json")
    row = fx["deal"]["period_history"][0]
    row["interest"] = row["interest_collections"]                               # the row no longer carries what /tranche_balance/interest holds
    [f] = r24(fx)
    jsonschema.validate(f, FINDING_SCHEMA)
    assert f["fields"] == [f"{ROW}/interest", f"{TB}/interest"] and f["targets"] == [f"{ROW}/interest"]
    assert f["context"]["parts"] == [{"pointer": f"{TB}/interest", "value": fx["deal"]["tranche_balance"]["interest"]}]
    assert (f["our_value"], f["report_value"], f["difference"]) == (54989.53, 54780.62, -208.91)
    assert (f["context"]["computed"], f["context"]["interest"]) == (54989.53, 54780.62)
    fx["sources"][f"{ROW}/interest"].update(kind="read", derived_from=None)     # a plain read on the row: skipped
    assert r24(fx) == []

def test_both_places_are_separate_findings_with_separate_identities():
    from worker.validate.adapter import _key
    fx = load("r24-fail.json")
    fx["deal"]["period_history"][0]["interest"] = 54780.62
    fs = r24(fx)
    assert len(fs) == 2 and len({_key(f) for f in fs}) == 2

def test_interest_that_is_not_a_number_is_named_not_raised():
    fx = load("r24-pass.json")
    fx["deal"]["tranche_balance"]["interest"] = None
    fs = r24(fx)
    assert fs and all(f["rule_id"] == "R24" and f["severity"] == "review" for f in fs)
    assert fs[0]["message"].startswith("Cannot check: interest missing or not a number")
    for f in fs: jsonschema.validate(f, FINDING_SCHEMA)

def test_runs_in_phase_1_and_does_not_block():
    fx = load("r24-fail.json")
    fs = run({"meta": fx["meta"], "deal": fx["deal"], "sources": fx["sources"]}, Context(), phases=(1,))
    assert [f["severity"] for f in fs if f["rule_id"] == "R24"] == ["review"]

def test_fixture_deal_is_the_extraction_as_written():
    fx = load("r24-pass.json")
    assert fx["source"] == mf.TLFC_LEASES_EXTRACTED and fx["deal"] == json.loads((ROOT / fx["source"]).read_text(encoding="utf-8"))
    tb = fx["deal"]["tranche_balance"]
    assert abs(tb["interest_collections"] + tb["prepayment_penalties"] + tb["other_interest"] - tb["interest"]) < 0.005

# ---------------------------------------------------------------- real extractions, one report per layout
SAMPLES = pathlib.Path(os.environ.get("EXTRACT_SAMPLES_DIR") or ROOT / "data" / "samples")
# (file, template id, layout the extraction reports (None: F-PIL has one), parts counted (0: interest is a plain read))
LAYOUTS = [
    ("move-trust/TLFC_Leases-202607-SETTREP.pdf", "move-trust-settrep-v1", "move-trust-settrep-guarantor-v1", 3),
    ("move-trust/TLFC_LP-202607-SETTREP.pdf", "move-trust-settrep-v1", "move-trust-settrep-guarantor-v1", 2),
    ("move-trust/Finloc-202607-SETTREP.pdf", "move-trust-settrep-v1", "move-trust-settrep-multicurrency-v1", 2),
    ("move-trust/Essex - 202607 - SETTREP.pdf", "move-trust-settrep-v1", "move-trust-settrep-standard-v1", 2),
    ("move-trust/MOCLP - 202607 - Servicer Report.pdf", "move-trust-settrep-v1", "move-trust-servicer-report-v1", 0),
    ("Moneda-202608 -SETTREP.pdf", "fpil-2.0-settrep-v1", None, 0),
]

@pytest.mark.skipif(not glob.glob(str(SAMPLES / "move-trust" / "*.pdf")), reason="sample SetReps not present (EXTRACT_SAMPLES_DIR / data/samples)")
@pytest.mark.parametrize("name,tid,layout,counted", LAYOUTS, ids=[x[0].split("/")[-1] for x in LAYOUTS])
def test_real_extractions_raise_nothing(name, tid, layout, counted):
    from worker.extract import extract
    ex = extract(str(SAMPLES / name), tid, upload_id=mf.META["upload_id"])
    assert ex["meta"].get("layout") == layout
    src = ex["sources"]["/tranche_balance/interest"]
    assert (src["kind"], len(src.get("derived_from") or [])) == (("derived", counted) if counted else ("read", 0))
    assert [f["message"] for f in run(ex, Context(), only={"R24"})] == []
    if counted:   # the rule did run: the same object with one counted part dropped fires
        broken = copy.deepcopy(ex)
        part = next(p for p in src["derived_from"] if ex["deal"]["tranche_balance"][p.rsplit("/", 1)[-1]])
        broken["deal"]["tranche_balance"][part.rsplit("/", 1)[-1]] = None
        assert [f["fields"][0] for f in run(broken, Context(), only={"R24"})] == ["/tranche_balance/interest"]
