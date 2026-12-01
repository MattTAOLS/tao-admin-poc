"""Wave F (docs/feedback/tao-admin-poc-tester-feedback_Brief_v2.md section 8).

R23 "Source links verified": one review finding listing the links the extraction's read-back failed.
V-04: a finding's page is the page of the field that holds its report value; the step that chose the page is on the
      finding (context.page_from); the rules.yaml page hint (an F-PIL 2.0 page number) never names a page on
      another template.
V-05: over the sample SetReps, every finding with a report value has a field with a box on its page, so the card
      can outline what it reports. Needs the PDFs (EXTRACT_SAMPLES_DIR, as worker/extract/tests); the newest two
      reports of each deal, chained as the worker chains them; EXTRACT_ALL=1 runs all four months.
"""
import copy, functools, glob, json, os, pathlib, re
import jsonschema, pytest
from rules import load_rules, run
from rules.engine import Context, locate_source_page, page_of, resolve_source_page
from rules.tests.fixtures import make_fixtures as mf

ROOT = pathlib.Path(__file__).resolve().parents[2]
FIX = ROOT / "rules/tests/fixtures"
FINDING_SCHEMA = json.loads((ROOT / "contracts/finding.schema.json").read_text(encoding="utf-8"))
MOVE_META = {**mf.META, "template_id": "move-trust-settrep-v1", "layout": "move-trust-settrep-standard-v1"}
STEPS = {"leaf", "majority", "section", "hint", "check", None}

def load(name): return json.loads((FIX / name).read_text(encoding="utf-8"))

def r23(fx, rules_doc=None):
    return run({"meta": fx["meta"], "deal": fx["deal"], "sources": fx["sources"]}, Context(), only={"R23"}, rules_doc=rules_doc)

# ---------------------------------------------------------------- R23
def test_r23_nothing_when_every_link_verified():
    fx = load("r23-pass.json")
    assert {s["verified"] for s in fx["sources"].values()} == {True, None}     # None: the template value
    assert r23(fx) == []

def test_r23_one_review_finding_lists_the_failures():
    fx = load("r23-fail.json")
    [f] = r23(fx)
    jsonschema.validate(f, FINDING_SCHEMA)
    assert (f["rule_id"], f["severity"], f["layer"]) == ("R23", "review", "reasonableness")
    assert f["fields"] == ["meta:/source_links"] and f["source_page"] == 2 and f["context"]["page_from"] == "check"
    assert f["context"]["failed"] == 1 and f["context"]["checked"] == 3 and f["context"]["not_listed"] == 0
    assert f["context"]["failures"] == [{"pointer": "/tranche_balance/closing", "page": 2, "stored_value": 15019971.52, "read_back": "15,792,784.34",
                                         "note": "box reads '15,792,784.34', stored value is 15019971.52"}]
    assert f["message"].startswith("1 of 3 source links do not land on their value on the page; first: /tranche_balance/closing on page 2")
    assert f["our_value"] is None and f["report_value"] is None and "targets" not in f      # nothing for "use ours / use report" to write

def test_r23_counts_come_from_meta_source_links_when_the_extraction_wrote_them():
    fx = load("r23-fail.json")
    fx["meta"]["source_links"] = {"checked": 573, "verified": 572, "failed": 1, "not_verifiable": 0, "template": 51}
    [f] = r23(fx)
    assert f["context"]["checked"] == 573 and f["message"].startswith("1 of 573 source links")

def test_r23_silent_on_an_extraction_from_before_wave_f():
    """No source carries `verified` (the extraction predates the read-back): nothing was checked, so nothing is
    raised, whatever else the sources say."""
    fx = load("r23-fail.json")
    for s in fx["sources"].values():
        for k in ("verified", "read_back", "verify_note", "kind", "derived_from", "column_header"): s.pop(k, None)
    assert r23(fx) == []
    assert run({"meta": fx["meta"], "deal": fx["deal"], "sources": {}}, Context(), only={"R23"}) == []
    assert run({"meta": fx["meta"], "deal": fx["deal"]}, Context(), only={"R23"}) == []

def test_r23_not_verifiable_links_are_not_failures():
    fx = load("r23-pass.json")
    fx["sources"]["/tranche_balance/closing"].update(verified=None, verify_note="no text layer", read_back=None)
    fx["sources"]["/tranche_balance/change_abs"].update(verified=None, verify_note="input /tranche_balance/closing is not verifiable")
    assert r23(fx) == []

def test_r23_lists_at_most_max_listed_and_says_how_many_it_left_out():
    fx = load("r23-fail.json")
    # a second failing link: the opening balance's link on the closing cell (the same two real cells, swapped)
    fx["sources"]["/tranche_balance/opening"].update(bbox=[1206.42, 582.84, 1264.71, 592.84], read_back="15,019,971.52", verified=False,
                                                    verify_note="box reads '15,019,971.52', stored value is 15792784.34")
    doc = copy.deepcopy(load_rules())
    rule = next(r for r in doc["rules"] if r["id"] == "R23")
    assert rule["params"]["max_listed"] == 20 and rule["severity"] == "review" and rule["fn"] == "source_links_verified"
    [f] = r23(fx, doc)
    assert f["context"]["failed"] == 2 and len(f["context"]["failures"]) == 2 and f["context"]["not_listed"] == 0
    assert f["fields"] == ["meta:/source_links"]
    rule["params"]["max_listed"] = 1
    [f] = r23(fx, doc)
    assert f["fields"] == ["meta:/source_links"] and [x["pointer"] for x in f["context"]["failures"]] == ["/tranche_balance/opening"]
    assert f["context"]["failed"] == 2 and f["context"]["not_listed"] == 1 and f["message"].startswith("2 of 3 source links")
    assert f["source_page"] == 2

def test_r23_is_the_same_finding_whichever_links_fail():
    """Identity across re-runs is (rule_id, fields, identity context keys) (api/app/review.finding_key,
    worker/validate/adapter._key): a re-extract that changes WHICH links fail must still be the same R23 finding, so
    the reviewer's decision on it is found again. The failing pointers are in context.failures only."""
    from worker.validate.adapter import _key
    one = load("r23-fail.json")
    [f1] = r23(one)
    other = load("r23-pass.json")       # a different link fails: the opening balance's, on the closing cell
    other["sources"]["/tranche_balance/opening"].update(bbox=[1206.42, 582.84, 1264.71, 592.84], read_back="15,019,971.52", verified=False,
                                                       verify_note="box reads '15,019,971.52', stored value is 15792784.34")
    [f2] = r23(other)
    both = load("r23-fail.json"); both["sources"]["/tranche_balance/opening"].update(other["sources"]["/tranche_balance/opening"])
    [f3] = r23(both)
    assert [x["pointer"] for x in f1["context"]["failures"]] == ["/tranche_balance/closing"]
    assert [x["pointer"] for x in f2["context"]["failures"]] == ["/tranche_balance/opening"]
    assert len(f3["context"]["failures"]) == 2
    rule = next(r for r in load_rules()["rules"] if r["id"] == "R23")
    assert f1["fields"] == f2["fields"] == f3["fields"] == rule["fields"] == ["meta:/source_links"]
    assert _key(f1) == _key(f2) == _key(f3)

def test_r23_runs_in_phase_1_with_the_other_rules_and_does_not_block():
    fx = load("r23-fail.json")
    fs = run({"meta": fx["meta"], "deal": fx["deal"], "sources": fx["sources"]}, Context(), phases=(1,))
    assert [f["severity"] for f in fs if f["rule_id"] == "R23"] == ["review"]

# ---------------------------------------------------------------- V-04: which page a finding names
RULE = {"source_page_hint": 12}
EX = {"meta": {"template_id": "move-trust-settrep-v1"},
      "deal": {"source_pages": {"tranche_balance": 2, "quantitative_tests": 18}, "tranche_balance": {"opening": 100.0, "closing": 90.0},
               "period_history": [{"opening_balance": 100.0, "closing_balance": 90.0, "principal": 10.0}], "watch_buffer_pct": 0.1},
      "sources": {"/tranche_balance/opening": {"page": 2, "bbox": [1, 2, 3, 4], "raw_text": "100.00"},
                  "/tranche_balance/closing": {"page": 3, "bbox": [5, 6, 7, 8], "raw_text": "90.00"},
                  "/period_history/0/opening_balance": {"page": 2, "bbox": [1, 2, 3, 4], "raw_text": "100.00"},
                  "/period_history/0/principal": {"page": 2, "bbox": [1, 2, 3, 4], "raw_text": "10.00"},
                  "/period_history/0/closing_balance": {"page": 5, "bbox": None, "raw_text": "90.00"},
                  "/watch_buffer_pct": {"page": None, "bbox": None, "raw_text": "template: derived.watch_buffer_pct", "kind": "template"}}}

def test_page_is_the_page_of_the_field_holding_the_report_value():
    # the first field is on page 2; the report value (90.0, the closing) is the second field, on page 3
    f = {"source_page": 12, "report_value": 90.0, "fields": ["/tranche_balance/opening", "/tranche_balance/closing"]}
    assert locate_source_page(f, RULE, EX) == (3, "leaf")
    # ... also when the field is a table and the value is one of its leaves; a leaf with a box is preferred
    f = {"source_page": 12, "report_value": 90.0, "fields": ["/period_history", "/tranche_balance/closing"]}
    assert locate_source_page(f, RULE, EX) == (3, "leaf")
    f = {"source_page": 12, "report_value": 90.0, "fields": ["/period_history"]}
    assert locate_source_page(f, RULE, EX) == (5, "leaf")
    # targets come before fields
    f = {"source_page": 12, "report_value": 100.0, "targets": ["/period_history/0/opening_balance"], "fields": ["/tranche_balance/closing"]}
    assert locate_source_page(f, RULE, EX) == (2, "leaf")

def test_a_restatement_names_the_restated_cell_not_the_first_table():
    """R11 restatement findings list the tables as fields (their identity across re-runs); the cell is in
    context.pointer and gives the page. TLFC LP June 2026: an RVL ratio restatement used to name page 2."""
    ex = copy.deepcopy(EX); ex["meta"]["upload_id"] = mf.META["upload_id"]
    ex["deal"]["ratio_history"] = [{"month": "May-26", "loss_ratio_pct": 0.0}, {"month": "Jun-26", "loss_ratio_pct": 0.004}]
    ex["sources"]["/ratio_history/0/loss_ratio_pct"] = {"page": 14, "bbox": [1, 2, 3, 4], "raw_text": "0.00%"}
    ex["sources"]["/ratio_history/1/loss_ratio_pct"] = {"page": 14, "bbox": [1, 9, 3, 11], "raw_text": "0.40%"}
    prior = {"collection_period": "May 2026", "ratio_history": [{"month": "May-26", "loss_ratio_pct": 0.002}]}
    from rules import checks
    rule = next(r for r in load_rules()["rules"] if r["id"] == "R11")
    f = checks._restatement(rule, ex, "2026-05", "ratio_history.loss_ratio_pct", 0.002, 0.0, 0.0001, "percent_points", prior, "/ratio_history/0/loss_ratio_pct")
    assert f["fields"] == ["/period_history", "/ratio_history", "prior:/period_history"] and f["context"]["pointer"] == "/ratio_history/0/loss_ratio_pct"
    assert locate_source_page(f, rule, ex) == (14, "leaf")          # a zero: found by its own pointer, not by matching the table
    del f["context"]["pointer"]
    assert locate_source_page(f, rule, ex) == (2, "majority")       # what it was: the first table's page

def test_page_steps_are_named_in_order():
    no_value = {"source_page": 12, "report_value": None}
    assert locate_source_page({**no_value, "fields": ["prior:/x", "/tranche_balance/closing"]}, RULE, EX) == (3, "leaf")
    assert locate_source_page({**no_value, "fields": ["/period_history/0"]}, RULE, EX) == (2, "majority")
    assert locate_source_page({**no_value, "fields": ["/covenants/4"]}, RULE, EX) == (18, "section")
    assert locate_source_page({"source_page": 7, "report_value": 90.0, "fields": ["/tranche_balance/closing"]}, RULE, EX) == (7, "check")
    # a report value no field holds: the fields' own pages, as before
    assert locate_source_page({"source_page": 12, "report_value": 1.23, "fields": ["/tranche_balance/opening"]}, RULE, EX) == (2, "leaf")
    # a template constant has no page: it never supplies one
    assert page_of("/watch_buffer_pct", EX) is None
    assert locate_source_page({**no_value, "fields": ["/watch_buffer_pct"]}, RULE, EX) == (None, None)
    assert resolve_source_page({**no_value, "fields": ["/period_history/0"]}, RULE, EX) == 2

def test_hint_is_an_fpil_page_number_and_is_never_used_on_a_move_trust_template():
    f = {"source_page": 12, "report_value": None, "fields": ["master:/x", "/deal_name"]}
    for tid in ("move-trust-settrep-v1", "move-trust-servicer-report-v1", "", None):
        assert locate_source_page(f, RULE, {**EX, "meta": {"template_id": tid}}) == (None, None), tid
    assert locate_source_page(f, RULE, {"deal": {}, "sources": {}}) == (None, None)             # no meta: not known to be F-PIL
    assert locate_source_page(f, RULE, {**EX, "meta": {"template_id": "fpil-2.0-settrep-v1"}}) == (12, "hint")
    assert locate_source_page({**f, "source_page": None}, {}, {**EX, "meta": {"template_id": "fpil-2.0-settrep-v1"}}) == (None, None)   # a rule without a hint

FAIL_FIXTURES = sorted(p.name for p in FIX.glob("*-fail.json"))

@pytest.mark.parametrize("name", FAIL_FIXTURES)
def test_no_fixture_finding_takes_the_hint_on_a_move_trust_template(name):
    """Every failing fixture, run as a MOVE Trust extraction with nothing to place it by (no sources, no
    source_pages): a rule with a hint must name no page, where it used to name the F-PIL one."""
    fx = load(name)
    deal = {k: v for k, v in fx["deal"].items() if k != "source_pages"}
    rule = next(r for r in load_rules()["rules"] if r["id"] == fx["rule_id"])
    for meta, fpil in ((MOVE_META, False), ({**mf.META, **{k: v for k, v in fx["meta"].items() if k != "template_id"}}, True)):
        fs = run({"meta": {**fx["meta"], "template_id": meta["template_id"]}, "deal": deal, "sources": {}}, mf.context_of(fx), only={fx["rule_id"]})
        for f in fs:
            jsonschema.validate(f, FINDING_SCHEMA)
            assert f["context"]["page_from"] in STEPS
            if f["context"]["page_from"] == "check": continue          # the check named a page it read (R01 pages without text, R23)
            if fpil and rule.get("source_page_hint") is not None:
                assert (f["source_page"], f["context"]["page_from"]) == (rule["source_page_hint"], "hint"), f["message"]
            else:
                assert (f["source_page"], f["context"]["page_from"]) == (None, None), f["message"]

@pytest.mark.parametrize("name", FAIL_FIXTURES)
def test_every_finding_says_which_step_chose_its_page(name):
    fx = load(name)
    fs = mf.evaluate(fx)
    assert fs and all(f["context"].get("page_from") in STEPS and "page_from" in f["context"] for f in fs)
    assert all((f["source_page"] is None) == (f["context"]["page_from"] is None) for f in fs)

def test_a_check_that_raises_still_gets_a_page_step():
    from rules import checks
    doc = copy.deepcopy(load_rules())
    fx = load("r05-fail.json"); fx["deal"]["period_history"] = "not a list"
    [f] = [x for x in run({"meta": fx["meta"], "deal": fx["deal"], "sources": {}}, Context(), only={"R05"}, rules_doc=doc)]
    assert "could not be checked" in f["message"] and "page_from" in f["context"] and f["context"]["page_from"] in STEPS
    assert hasattr(checks, "source_links_verified")

# ---------------------------------------------------------------- V-05 over the sample SetReps
SAMPLES = pathlib.Path(os.environ.get("EXTRACT_SAMPLES_DIR") or ROOT / "data" / "samples")
ALL = os.environ.get("EXTRACT_ALL") == "1"

def _deal_reports() -> dict:
    """deal file stem -> its reports, oldest first: [(pdf, template_id)]."""
    by: dict = {}
    for tid, pattern in (("fpil-2.0-settrep-v1", "*.pdf"), ("move-trust-settrep-v1", "move-trust/*.pdf")):
        for p in sorted(glob.glob(str(SAMPLES / pattern))):
            by.setdefault(re.sub(r"20\d{4}", "", os.path.basename(p)), []).append((p, tid))
    return {k: v if ALL else v[-2:] for k, v in by.items()}

REPORTS = _deal_reports()
needs_samples = pytest.mark.skipif(not REPORTS, reason="sample SetReps not present (EXTRACT_SAMPLES_DIR / data/samples)")

@functools.lru_cache(maxsize=None)
def _extract(pdf, tid):
    from worker.extract import extract
    return extract(pdf, tid, upload_id=mf.META["upload_id"])

def _master(slug):
    try: return mf.master_for(slug)
    except StopIteration: return {}

def _chained_findings(reports):
    """Each report validated as the worker validates it: chained onto the deal as it stood after the report
    before (history.extend), with that deal as ctx.prior and the seed master data."""
    from worker.extract.history import extend
    prior, out = None, []
    for pdf, tid in reports:
        ex = extend(prior, _extract(pdf, tid))
        ctx = Context(prior=prior, master=_master(ex["deal"].get("deal_slug")),
                      published_periods={r["period"]: "2026-01-01T00:00:00Z" for r in (prior or {}).get("period_history", [])})
        out.append((pdf, ex, run(ex, ctx, phases=(1, 2))))
        prior = ex["deal"]
    return out

def _boxed_fields_on_page(f, ex):
    ptrs = [p for p in (f.get("targets") or []) + (f.get("fields") or []) if isinstance(p, str) and p.startswith("/")]
    return [k for k, s in ex["sources"].items() if s.get("bbox") and s.get("page") == f["source_page"]
            and any(k == p or k.startswith(p + "/") for p in ptrs)]

@needs_samples
@pytest.mark.parametrize("stem", sorted(REPORTS))
def test_v05_findings_on_the_samples_can_show_what_they_report(stem):
    seen = 0
    for pdf, ex, fs in _chained_findings(REPORTS[stem]):
        name = os.path.basename(pdf)
        assert [f["message"] for f in fs if f["rule_id"] == "R23"] == [], name       # every link of a fresh upload verifies
        for f in fs:
            jsonschema.validate(f, FINDING_SCHEMA)
            seen += 1
            step = f["context"]["page_from"]
            assert step in STEPS and step != "hint", (name, f["rule_id"], f["message"])          # V-04: never the fixed hint
            if f["source_page"] is not None and step != "check":
                # V-04: the page is the page of one of the finding's own fields
                assert any(page_of(p, ex) == f["source_page"] or f["source_page"] in
                           {s.get("page") for k, s in ex["sources"].items() if k == p or k.startswith(p + "/")}
                           for p in (f.get("targets") or []) + (f.get("fields") or [])), (name, f["rule_id"], f["source_page"], f["fields"])
            if f["report_value"] is not None:
                # V-05: something on that page can be outlined
                assert f["source_page"] is not None and _boxed_fields_on_page(f, ex), (name, f["rule_id"], f["source_page"], step, f["fields"], f["message"])
    assert seen >= 0
