"""Source-link checks (wave F, docs/feedback/tao-admin-poc-tester-feedback_Brief_v2.md section 8).

A source link is believed today because the extraction wrote it. `verify()` proves each one against the PDF and
writes the result onto the source itself (contracts/extraction.schema.json: kind, verified, read_back,
column_header, verify_note) and the totals into meta.source_links. Rule R23 reports what failed.

V-01 read-back   every `read` source: the text inside its bbox on its page, parsed with the extraction's own
                 number parser, equals the value stored at that pointer. No bbox or no text layer: verified null
                 (not verifiable), never true.
V-02 sections    a `read` value of a deal section (first pointer token) must sit on a page that section may come
                 from: a page that prints the heading of one of the template sections the token is read from,
                 or one of the pages after it the template allows (`search_pages_after_heading`). Anything
                 else is verified false.
V-03 derived     a `derived` source names its inputs (derived_from, primary first) and carries the primary input's
                 page and bbox. verified true only when every input is verified true and, where the Recorder was
                 told the arithmetic (`op`), the recompute equals the stored value. A recompute that differs is
                 false; an unverified input makes it null.
V-06 headers     numeric cells get `column_header`: the text printed above the cell. Recorded, not judged.
Template constants: kind template, page null, verified null.

`verify()` also runs on an extraction written before wave F (no `kind`: told from raw_text, as the contract
says), which is how the "before" list of this wave was produced.
"""
from __future__ import annotations

import bisect
import re
from typing import Any, Optional

from .parse import parse_number
from .text import _fix_cids, norm, read_pdf

PAD = 0.75            # points added round a bbox before reading it back (bboxes are rounded to 2 decimals)
LINE_TOL = 2.0        # points: glyphs whose tops differ by less are on one line
INPUTS = "/_inputs/"  # sources of cells that were read as an input of a derived value but are not deal leaves

# deal section (first pointer token) -> the template sections (templates/*.yaml `sections`) its values are read
# from. The templates name the same section differently by layout, so each token lists every name; a template may
# override or extend this under `link_sections`. A token that is not listed (deal_name, settlement_date, ...) has
# no section page to be held to. deal.source_pages is not used here: it is a published field with its own
# conventions (F-PIL files the CNL table under the aging page), not a statement of where a table is printed.
SECTION_NAMES = {
    "tranche_balance": ["funded_contracts", "tranche_balance", "tranche_balances"],
    "period_history": ["funded_contracts", "tranche_balance", "tranche_balances"],
    "contracts": ["outstanding_contracts"],
    "tranche_amount": ["principal_balances", "tranche_amounts", "outstanding_balances"],
    "program": ["principal_balances", "program", "funding_costs"],
    "warehouse": ["warehouse", "principal_balances", "program"],
    "total_enhancement": ["enhancement"],
    "top10_obligors": ["top10_obligor", "concentration"],
    "aging_history": ["aging"],
    "ratio_history": ["aggregate_performance", "borrower_ratios", "rvl"],
    "financial_ratios": ["aggregate_performance", "borrower_ratios", "rvl", "cumulative_losses"],
    "cnl_by_period": ["cumulative_losses"],
    "covenants": ["quantitative_tests", "ratio_tests"],
    "prior_covenants": ["quantitative_tests", "ratio_tests"],
}
HEADING_KEYS = ("heading", "anchor", "unfunded_heading")


def source_kind(src: dict) -> str:
    """read | derived | template. Extractions from before wave F carry no kind; raw_text tells."""
    k = src.get("kind")
    if k:
        return k
    raw = src.get("raw_text") or ""
    return "derived" if raw.startswith("derived:") else "template" if raw.startswith("template:") else "read"


def _lookup(doc: Any, ptr: str):
    cur = doc
    for part in [x.replace("~1", "/").replace("~0", "~") for x in ptr.split("/")[1:]]:
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        elif isinstance(cur, list) and part.isdigit() and int(part) < len(cur):
            cur = cur[int(part)]
        else:
            return False, None
    return True, cur


# ---------------------------------------------------------------- reading the page back
class PageReader:
    """The glyphs of each page as pdfplumber gave them (text.Page.chars), read independently of the tokenizer
    the values were parsed with."""

    def __init__(self, pages: list):
        self.pages = {p.number: p for p in pages}
        self._chars: dict[int, tuple[list[float], list[dict]]] = {}

    def chars(self, n: int) -> tuple[list[float], list[dict]]:
        if n not in self._chars:
            pg = self.pages.get(n)
            cs = sorted(pg.chars, key=lambda c: (c["top"] + c["bottom"]) / 2) if pg is not None else []
            self._chars[n] = ([(c["top"] + c["bottom"]) / 2 for c in cs], cs)
        return self._chars[n]

    def has_text(self, n: int) -> bool:
        return any(c["text"].strip() for c in self.chars(n)[1])

    def text_in(self, n: int, bbox: list[float], pad: float = PAD) -> str:
        """The text of the glyphs that lie inside bbox (padded), lines top to bottom, glyphs left to right.
        Inside means the whole glyph: a larger glyph printed across the cell (a page number set over a table
        row) is not the cell's text, and the parsers drop it too."""
        x0, y0, x1, y1 = bbox
        ys, cs = self.chars(n)
        lo, hi = bisect.bisect_left(ys, y0 - pad), bisect.bisect_right(ys, y1 + pad)
        inside = [c for c in cs[lo:hi] if c["x0"] >= x0 - pad and c["x1"] <= x1 + pad and c["top"] >= y0 - pad and c["bottom"] <= y1 + pad]
        inside.sort(key=lambda c: (c["top"], c["x0"]))
        lines: list[list[dict]] = []
        for c in inside:
            if lines and abs(lines[-1][0]["top"] - c["top"]) < LINE_TOL:
                lines[-1].append(c)
            else:
                lines.append([c])
        out = []
        for ln in lines:
            ln.sort(key=lambda c: c["x0"])
            s, prev = "", None
            for c in ln:
                if prev is not None and c["text"] != " " and prev["text"] != " " \
                        and c["x0"] - prev["x1"] > 0.25 * (c.get("size") or 6):
                    s += " "
                s += c["text"]
                prev = c
            out.append(s.strip())
        return _fix_cids(" ".join(x for x in out if x))

    def header_above(self, n: int, bbox: list[float]) -> Optional[str]:
        """The header printed above a table cell: the nearest run of text lines above the cell that overlap its
        column (numbers are right-aligned, so the column is taken from the cell's right edge), skipping the
        table's own number and date rows."""
        pg = self.pages.get(n)
        if pg is None:
            return None
        x0, y0, x1, _ = bbox
        lo, hi = min(x0, x1 - 30.0), x1 + 3.0
        above = [t for ln in pg.lines for t in ln.tokens if t.bottom <= y0 + 0.5 and t.x1 > lo and t.x0 < hi]
        above.sort(key=lambda t: -t.top)
        got: list = []
        for t in above:
            if _is_data(t.text):
                if got:
                    break
                continue
            if got and got[-1].top - t.bottom > 2.5 * max(t.bottom - t.top, 1.0):
                break
            got.append(t)
        if not got:
            return None
        got.sort(key=lambda t: (round(t.top), t.x0))
        return " ".join(t.text for t in got)[:120] or None


_data = re.compile(r"^[\(\-\$]*[\d,]*\.?\d+\)?%?$|^-$|^[‒–—]$|^\d{1,2}-[A-Za-z]{3}-\d{2}$|^[A-Z][a-z]{2}-\d{2}$|^n\.?a\.?$", re.I)


def _is_data(t: str) -> bool:
    return bool(_data.match(t.strip()))


# ---------------------------------------------------------------- comparing
def _fold(s: str) -> str:
    return re.sub(r"[^0-9a-z]+", "", s.lower())


def _words_in_order(stored: str, read: str) -> bool:
    """Every word of the stored text appears in the read-back text, in order (the read-back may hold more: a
    label before the value, the answer column after a description's first line)."""
    r = _fold(read)
    pos = 0
    for w in stored.split():
        fw = _fold(w)
        if not fw:
            continue
        k = r.find(fw, pos)
        if k < 0:
            return False
        pos = k + len(fw)
    return True


_number_at_start = re.compile(r"^\(?-?\$?[\d,]*\d(\.\d+)?%?\)?")


def _parse_read(text: str):
    """(ok, value) for a numeric cell as read back: the extraction's parse_number on the text without spaces;
    for 'value trailing-text' cells (mapper._first_number_after) the number the text starts with."""
    t = text.replace(" ", "")
    try:
        return True, parse_number(t)
    except ValueError:
        m = _number_at_start.match(t)
        if m and m.group(0):
            try:
                return True, parse_number(m.group(0))
            except ValueError:
                pass
    return False, None


def _same_number(a, b) -> bool:
    return abs(float(a) - float(b)) <= 1e-9 * max(1.0, abs(float(b)))


def compare(value: Any, raw_text: str, read: str) -> tuple[bool, Optional[str]]:
    """(matches, note) for one stored value against the text read back from its bbox."""
    if not read.strip():
        return False, "nothing printed inside the box"
    if isinstance(value, bool) or value is None:
        # no value to compare (a null marker such as n.a., or a line kept as the input of a derived value):
        # the text recorded as printed must be what the box holds
        ok, v = _parse_read(read)
        if value is None and ok and v is None:
            return True, None
        if raw_text and _words_in_order(raw_text, read):
            return True, None
        return False, f"box reads {read[:60]!r}, recorded text is {raw_text[:60]!r}"
    if isinstance(value, (int, float)):
        ok, v = _parse_read(read)
        if not ok:
            return False, f"box reads {read[:60]!r}, not a number"
        if v is None or not _same_number(v, value):
            return False, f"box reads {read[:60]!r}, stored value is {value!r}"
        return True, None
    if isinstance(value, str):
        if _words_in_order(value, read):
            return True, None
        return False, f"box reads {read[:60]!r}, stored value is {value[:60]!r}"
    return False, f"a {type(value).__name__} cannot be read back"


# ---------------------------------------------------------------- section pages (V-02)
def template_section_pages(tpl: dict, pages: list) -> dict[str, set]:
    """template section name -> the pages it may be read from: every page that prints one of the section's
    headings (`heading`, `anchor`, `unfunded_heading`, each `pages[].heading` and `tables[].heading`; table-of-contents lines are
    skipped, as the parsers skip them), plus `search_pages_after_heading` pages after each."""
    out: dict[str, set] = {}
    for name, sec in (tpl.get("sections") or {}).items():
        if not isinstance(sec, dict):
            continue
        rxs = [re.compile(sec[k]) for k in HEADING_KEYS if isinstance(sec.get(k), str)]
        rxs += [re.compile("^" + re.escape(norm(pg["heading"]))) for pg in sec.get("pages") or []
                if isinstance(pg, dict) and pg.get("heading")]
        rxs += [re.compile(t["heading"]) for t in sec.get("tables") or [] if isinstance(t, dict) and t.get("heading")]
        if not rxs:
            continue
        after = int(sec.get("search_pages_after_heading") or 0)
        found: set = set()
        for pg in pages:
            for ln in pg.lines:
                t = norm(ln.text)
                if " PG. " in t + " ":
                    continue
                if any(rx.search(t) for rx in rxs):
                    found |= set(range(pg.number, pg.number + after + 1))
                    break
        if found:
            out[name] = found
    return out


def section_pages(tpl: dict, pages: list) -> dict[str, set]:
    """deal section token -> pages a value of that section may be read from. A token none of whose template
    sections was found is left out (nothing to hold a value to)."""
    by_name = template_section_pages(tpl, pages)
    names = {**SECTION_NAMES, **(tpl.get("link_sections") or {})}
    out: dict[str, set] = {}
    for token, ns in names.items():
        got: set = set()
        for n in ns or []:
            got |= by_name.get(n, set())
        if got:
            out[token] = got
    return out


def _token(ptr: str) -> str:
    return ptr.split("/")[1] if ptr.startswith("/") and len(ptr) > 1 else ""


# ---------------------------------------------------------------- recompute (V-03)
def _recompute(op: str, vals: list) -> Optional[float]:
    if any(v is None or isinstance(v, (str, bool)) for v in vals):
        return None
    if op == "copy":
        return vals[0]
    if op == "sum":
        return sum(vals)
    if op == "a-b" and len(vals) >= 2:
        return vals[0] - vals[1]
    if op == "(a-b)/b" and len(vals) >= 2 and vals[1]:
        return (vals[0] - vals[1]) / vals[1]
    if op == "a/b" and len(vals) >= 2 and vals[1]:
        return vals[0] / vals[1]
    return None


def _close(a: float, b: float, op: str) -> bool:
    tol = 5.1e-5 if op in ("(a-b)/b", "a/b") else 0.0051      # ratios are rounded to 4 places, amounts to cents
    return abs(a - b) <= tol


# ---------------------------------------------------------------- the check
def verify(extraction: dict, pdf_path: str, tpl: dict, *, pages: list | None = None,
           values: dict | None = None, ops: dict | None = None) -> dict:
    """Check every source of `extraction` against the PDF, in place. Returns meta.source_links.
    pages: the document as text.read_pdf returned it (read again when not given); used for section headings.
    values: pointer -> value for sources that are not deal leaves (/_inputs/...).
    ops: pointer -> arithmetic the Recorder was given for a derived value (see _recompute)."""
    deal, sources = extraction.get("deal") or {}, extraction.get("sources") or {}
    values, ops = values or {}, ops or {}
    if pages is None:
        pages = read_pdf(pdf_path)[0]
    allowed = section_pages(tpl, pages)

    def stored(ptr: str):
        if ptr in values:
            return True, values[ptr]
        if ptr.startswith(INPUTS):       # a cell kept as an input: its value is not in deal; its text as printed is checked
            return True, None
        return _lookup(deal, ptr)

    pr = PageReader(pages)
    for ptr, src in sources.items():
        kind = source_kind(src)
        src.setdefault("read_back", None)
        if kind == "template":
            src["verified"], src["verify_note"] = None, "template value"
            continue
        if kind != "read":
            continue
        page, bbox = src.get("page"), src.get("bbox")
        found, value = stored(ptr)
        if bbox is None:
            src["verified"], src["verify_note"] = None, "no box recorded for this value"
        elif not pr.has_text(page):
            src["verified"], src["verify_note"] = None, "no text layer"
        else:
            read = pr.text_in(page, bbox)
            src["read_back"] = read or None
            ok, note = compare(value, src.get("raw_text") or "", read) if found else (False, "no value at this pointer")
            src["verified"], src["verify_note"] = ok, note
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                src["column_header"] = pr.header_above(page, bbox)
        tok = _token(ptr)
        if not ptr.startswith(INPUTS) and tok in allowed and page not in allowed[tok]:
            src["verified"] = False
            src["verify_note"] = f"page {page} is outside section {tok} (pages {_pages(allowed[tok])})"

    # derived values: after every read is settled; inputs that are derived themselves are resolved first
    state: dict[str, int] = {}

    def settle(ptr: str):
        src = sources[ptr]
        if state.get(ptr) or source_kind(src) != "derived":
            return
        state[ptr] = 1
        ins = [p for p in src.get("derived_from") or []]
        if not ins:
            src["verified"], src["verify_note"] = None, "no input recorded for this derived value"
            return
        missing = [p for p in ins if p not in sources]
        if missing:
            src["verified"], src["verify_note"] = None, f"input {missing[0]} has no source"
            return
        for p in ins:
            if state.get(p) != 1:
                settle(p)
        bad = [p for p in ins if sources[p].get("verified") is not True]
        if bad:
            why = "failed read-back" if sources[bad[0]].get("verified") is False else "is not verifiable"
            src["verified"], src["verify_note"] = None, f"input {bad[0]} {why}"
            return
        op = ops.get(ptr)
        if op:
            found, value = stored(ptr)
            got = _recompute(op, [stored(p)[1] for p in ins])
            if got is not None and isinstance(value, (int, float)) and not isinstance(value, bool) \
                    and not _close(got, value, op):
                src["verified"], src["verify_note"] = False, f"recomputed {got!r} from its inputs, stored value is {value!r}"
                return
        src["verified"], src["verify_note"] = True, None

    for ptr in list(sources):
        settle(ptr)
    for src in sources.values():
        src.setdefault("verified", None)
        src.setdefault("verify_note", None)
        if src.get("verified") is True:
            src["verify_note"] = None
    totals = summarize(sources)
    extraction.setdefault("meta", {})["source_links"] = totals
    return totals


def _pages(pages: set) -> str:
    return ", ".join(str(p) for p in sorted(pages))


def summarize(sources: dict) -> dict:
    """meta.source_links. checked = every source that points at the page (read and derived);
    checked = verified + failed + not_verifiable. Template values are counted apart. An extraction from before
    wave F (no source carries `verified`) has nothing checked."""
    out = {"checked": 0, "verified": 0, "failed": 0, "not_verifiable": 0, "template": 0}
    for src in sources.values():
        if not isinstance(src, dict):
            continue
        if source_kind(src) == "template":
            out["template"] += 1
            continue
        if "verified" not in src:
            continue
        out["checked"] += 1
        v = src.get("verified")
        out["verified" if v is True else "failed" if v is False else "not_verifiable"] += 1
    return out
