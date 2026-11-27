import pathlib, uuid, datetime as dt, yaml
RULES_PATH = pathlib.Path(__file__).resolve().parents[1] / "contracts" / "rules.yaml"

def load_rules(path=RULES_PATH) -> dict:
    return yaml.safe_load(pathlib.Path(path).read_text(encoding="utf-8"))

# Top-level rules.yaml maps a check may need besides its own entry and the tolerances. run() hands them to every rule
# as rule["settings"]; a check called directly with a bare rule entry falls back to settings_of(load_rules()).
SETTINGS_KEYS = ("reporting_lag_months",)

def settings_of(rules_doc: dict) -> dict:
    return {k: rules_doc.get(k) or {} for k in SETTINGS_KEYS}

class Context:
    """What a rule may look at besides the extraction.

    prior              the deal's last PUBLISHED deal object (extraction.deal shape) for an earlier period, or None.
    master             {"program": {slug, name, partner_slug, currency, limit, warehouse_limit},
                        "deal": {slug, name, program_slug, servicer, template_id},
                        "covenants": [covenant definitions in force at the period end, as the API's covenant_dict]}.
                        ("covenant_definitions" is accepted as an older name for "covenants".)
    published_periods  periods ("YYYY-MM") already published for this deal: a set, or a dict period -> published_at.
    upload             the upload the analyst created (API upload_dict shape: id, deal_slug, program_slug,
                        collection_period, reporting_period, ...).
    """
    def __init__(self, prior: dict | None = None, master: dict | None = None, published_periods: set | dict | None = None, upload: dict | None = None):
        self.prior, self.master, self.published_periods, self.upload = prior, master or {}, published_periods or set(), upload or {}

def finding(rule: dict, extraction_id: str, **kw) -> dict:
    """Build one finding. `message` in kw overrides the rules.yaml template for sub-checks whose wording differs;
    either way the template is filled from context + our_value/report_value/difference."""
    template = kw.pop("message", rule["message"])
    f = {"id": str(uuid.uuid4()), "extraction_id": extraction_id, "rule_id": rule["id"], "layer": rule["layer"], "severity": rule["severity"],
         "message": template, "fields": rule.get("fields", []), "status": "open", "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
         "our_value": None, "report_value": None, "difference": None, "tolerance": None, "unit": None, "source_page": rule.get("source_page_hint"), "context": {},
         "resolution": None}
    f.update(kw)
    try: f["message"] = template.format(**{**f.get("context", {}), **{k: f[k] for k in ("our_value", "report_value", "difference")}})
    except (KeyError, IndexError, ValueError): pass
    return f

def check_failed(rule: dict, extraction: dict, error: Exception) -> dict:
    """Finding for a check that raised on this extraction (a field shape it did not expect). Never weaker than review:
    the reviewer sees the rule was not evaluated, rather than the upload failing or the rule passing silently."""
    uid = ((extraction or {}).get("meta") or {}).get("upload_id")
    sev = rule.get("severity") if rule.get("severity") in ("block", "review") else "review"
    detail = f"{type(error).__name__}: {error}"[:300]
    return finding({**rule, "severity": sev}, uid, context={"error": detail, "title": rule.get("title", rule["id"])},
                   message="{title} could not be checked on this extraction (" + detail.replace("{", "(").replace("}", ")") + "). Re-read the report (pass 2) or check it by hand in review.")

# deal section (first pointer token) -> deal.source_pages key: where that section's heading was found in THIS report
SECTION_PAGE_KEYS = {"tranche_balance": "tranche_balance", "period_history": "tranche_balance", "contracts": "outstanding_contracts",
                     "tranche_amount": "tranche_amounts", "total_enhancement": "enhancement", "top10_obligors": "top10_obligor",
                     "aging_history": "aging_summary", "ratio_history": "aggregate_performance", "cnl_by_period": "cumulative_losses",
                     "covenants": "quantitative_tests", "covenant_summary": "quantitative_tests", "worst_status": "quantitative_tests",
                     "financial_ratios": "financial_ratios"}

def _is_page(v): return isinstance(v, int) and not isinstance(v, bool) and v >= 1

def _src_page(sources: dict, pointer: str):
    src = sources.get(pointer)
    return src["page"] if isinstance(src, dict) and _is_page(src.get("page")) else None

def _majority_page(sources: dict, pointer: str):
    under = [v["page"] for k, v in sources.items() if k.startswith(pointer + "/") and isinstance(v, dict) and _is_page(v.get("page"))]
    # the page most of its leaves sit on (a covenant row: the tests page, not the page of one input); ties: the first
    return max(sorted(set(under)), key=under.count) if under else None

def _section_page(pointer: str, extraction: dict):
    key = SECTION_PAGE_KEYS.get(pointer.split("/")[1]) if len(pointer) > 1 else None
    page = ((extraction.get("deal") or {}).get("source_pages") or {}).get(key) if key else None
    return page if _is_page(page) else None

def page_of(pointer: str, extraction: dict):
    """The page of this report a deal pointer was read from, or None. First the provenance of the leaf itself
    (extraction.sources[pointer].page), then of the leaves under it (a row or a table: "/aging_history/0",
    "/cnl_by_period/3"), then the page the section's heading was found on (deal.source_pages). Pointers into other
    documents (prior:, master:, meta:) have no page here. A template constant has no page (page null)."""
    if not isinstance(pointer, str) or not pointer.startswith("/"): return None
    sources = extraction.get("sources") or {}
    return _src_page(sources, pointer) or _majority_page(sources, pointer) or _section_page(pointer, extraction)

def _deal_value(extraction: dict, pointer: str):
    cur = extraction.get("deal")
    for part in pointer.split("/")[1:]:
        part = part.replace("~1", "/").replace("~0", "~")
        if isinstance(cur, dict) and part in cur: cur = cur[part]
        elif isinstance(cur, list) and part.isdigit() and int(part) < len(cur): cur = cur[int(part)]
        else: return None
    return cur

def _same_value(a, b) -> bool:
    num = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)
    if num(a) and num(b): return abs(a - b) <= max(0.005, 1e-9 * abs(b)) if max(abs(a), abs(b)) >= 1 else abs(a - b) <= 1e-9
    return a is not None and type(a) is type(b) and a == b

def is_fpil(extraction: dict) -> bool:
    """rules.yaml source_page_hint numbers are F-PIL 2.0 page numbers (aging on 11, CNL on 12, tests on 14)."""
    return str(((extraction.get("meta") or {}).get("template_id")) or "").startswith("fpil")

def locate_source_page(f: dict, rule: dict, extraction: dict):
    """(source_page, page_from) for one finding. page_from names the step that chose the page (it is written to
    context.page_from, so a page nothing was read from is visible, not silent):

    check     the check set the page itself (different from the rule's hint);
    leaf      the page of the field that holds the finding's report value (context.pointer, a target or a field, or
              a leaf under one, whose value in the deal is report_value); failing that, of the first of them that is
              a leaf with its own source;
    majority  a target / field is a row or a table: the page most of its leaves sit on;
    section   the page the section's heading was found on (deal.source_pages);
    hint      rules.yaml source_page_hint, an F-PIL 2.0 page number: used on an F-PIL extraction only.
    (None, None) when no step knows a page: the hint never names a page on another template."""
    hint = rule.get("source_page_hint")
    if f.get("source_page") != hint: return f.get("source_page"), "check"
    sources = extraction.get("sources") or {}
    # context.pointer: the one cell a finding is about, where its fields can only name the table (R11 restatements)
    own = (f.get("context") or {}).get("pointer")
    ptrs = [p for p in [own] + list(f.get("targets") or []) + list(f.get("fields") or []) if isinstance(p, str) and p.startswith("/")]
    rv = f.get("report_value")
    if rv is not None and not isinstance(rv, bool):
        holds = lambda q: _src_page(sources, q) and _same_value(_deal_value(extraction, q), rv)
        # a target / field that is the cell itself; then, for a row or a table, a leaf under it (not for a zero:
        # too many cells of a table print one)
        leaves = [p for p in ptrs if holds(p)]
        if not leaves and rv != 0:
            for p in ptrs:
                leaves += [k for k in sources if k.startswith(p + "/") and k not in leaves and holds(k)]
        boxed = [q for q in leaves if sources[q].get("bbox")]
        if boxed or leaves: return _src_page(sources, (boxed or leaves)[0]), "leaf"
    for step, fn in (("leaf", lambda p: _src_page(sources, p)), ("majority", lambda p: _majority_page(sources, p)), ("section", lambda p: _section_page(p, extraction))):
        for p in ptrs:
            page = fn(p)
            if page: return page, step
    if hint is not None and is_fpil(extraction): return hint, "hint"
    return None, None

def resolve_source_page(f: dict, rule: dict, extraction: dict):
    """source_page for one finding (see locate_source_page)."""
    return locate_source_page(f, rule, extraction)[0]

def run(extraction: dict, ctx: Context, phases=(1,), rules_doc: dict | None = None, only: set | None = None) -> list[dict]:
    """Evaluate every enabled rule in the given phases (or just the rule ids in `only`).
    A rule function returns a list of findings (possibly empty). Each finding's source_page is then resolved
    against this extraction (locate_source_page), so the worker and the API's re-run name the same page, and
    context.page_from says which step chose it."""
    from . import checks
    rules_doc = rules_doc or load_rules()
    tol = rules_doc["tolerances"]; settings = settings_of(rules_doc); out = []
    for rule in rules_doc["rules"]:
        if only is not None:
            if rule["id"] not in only: continue
        elif rule.get("phase", 1) not in phases: continue
        fn = getattr(checks, rule.get("fn") or "", None)
        if fn is None: continue   # not implemented: skipped so the pipeline runs (R16, R20-R22 in the POC)
        try: found = fn({**rule, "settings": settings}, extraction, ctx, tol)
        except Exception as e:   # a check must never take the upload down: surface it to the reviewer instead
            found = [check_failed(rule, extraction, e)]
        for f in found:
            try: page, page_from = locate_source_page(f, rule, extraction)
            except Exception: page, page_from = (f.get("source_page") if is_fpil(extraction) or f.get("source_page") != rule.get("source_page_hint") else None), None
            f["source_page"] = page
            f["context"] = {**(f.get("context") or {}), "page_from": page_from}
        out.extend(found)
    return out
