"""GDELT DOC 2.0 article list, a supporting free source. Per company and language: the name and aliases quoted and
OR-ed, and the name plus the adverse terms, each limited to that source language.
https://api.gdeltproject.org/api/v2/doc/doc?query=<q> sourcelang:<lang>&mode=artlist&format=json&maxrecords=250&timespan=<n>d
seendate is when GDELT saw the story, not when it was written: source_date only. GDELT covers about the last three
months, so the timespan is clamped to MAX_DAYS.
GDELT's only stated limit is the sentence it answers with: "Please limit requests to one every 5 seconds". It says
"slow down" in two ways: HTTP 429, or HTTP 200 with that plain-text sentence. Both are the same thing here
(rate_notice, SourceError.rate_limited).

Pacing (wave G). Measured on 2026-12-01 from one office network, GDELT answered 429 to about four requests in five
whatever the gap: 5 answers to 35 requests with gaps widening to 60 s (30 minutes), 6 answers to 29 requests at a
steady 6 s (9 minutes). Each refusal took 10 to 15 s to arrive. A longer wait bought nothing, so the gap stays near
what GDELT asks for and the run keeps asking, inside a time budget sized for about 100 s per answered query. So:
  one at a time   every GDELT request in the process goes through one Pacer (_PACER): never two at once.
  gap             at least MIN_GAP seconds after the previous answer ended (NEWS_GDELT_MIN_GAP).
  slow down       a 429 or the notice widens the gap (doubled, up to MAX_GAP, NEWS_GDELT_MAX_GAP) and the same
                  request is asked again; a Retry-After header is honoured when it asks for longer. An answer brings
                  the gap back to MIN_GAP.
  budget          the time one run may spend on GDELT, waiting and asking: COMPANY_BUDGET seconds per company in the
                  run (NEWS_GDELT_COMPANY_BUDGET), at most RUN_BUDGET (NEWS_GDELT_RUN_BUDGET). The budget is shared:
                  a company that needs more takes it from the ones after it. When the next wait would pass it, GDELT
                  is skipped for the rest of the run and the runner records one rate_limited error for each company
                  not fully searched. A run for one company has one company's budget and a fresh MIN_GAP, so it never
                  inherits the wide gap of the run before it.
Any other plain-text reply (a query error) and any other failure is an ordinary error for that request: no retry."""
import datetime as dt
import json
import os
import re
import time
import urllib.parse

from queries import Query, build, quote
from .base import item, lang_code, within
from .net import LOOKBACK_DAYS, Pacer, SourceError, SourceSkipped, get

BASE = "https://api.gdeltproject.org/api/v2/doc/doc"
MIN_GAP = 6.0               # GDELT asks for one every 5 seconds; one more for the clocks
MAX_GAP = 12.0              # measured: refusals were as frequent at 60 s as at 6 s, so a wide gap only loses time
COMPANY_BUDGET = 450.0      # 4 queries a company, about 100 s for each answer at the measured refusal rate
RUN_BUDGET = 4500.0         # ten companies; a run with more shares this
BEAT_STEP = 15.0            # a long wait is slept in pieces, with a heartbeat before each
MAX_DAYS = 90
MAX_RECORDS = 250
SKIP_MESSAGE = "gdelt rate-limited; this run's time for GDELT ended before this company was searched"
SOURCELANG = {"en": "english", "fr": "french"}
_PACER = Pacer()            # process-wide: one GDELT request at a time
# GDELT's rate notice, and nothing else: "Please limit requests to one every 5 seconds or contact ...".
_RATE_NOTICE = re.compile(r"\blimit requests to one every \d+ seconds?\b", re.I)


def rate_notice(text):
    """True for GDELT's plain-text rate-limit sentence (never for JSON, never for another plain-text reply)."""
    text = (text or "").lstrip()
    return not text.startswith("{") and bool(_RATE_NOTICE.search(text[:400]))


def query_for(company):
    """The names part: "name" or ("name" OR "alias")."""
    from match import terms
    quoted = [quote(t.rstrip(".")) for t in terms(company)]
    return quoted[0] if len(quoted) == 1 else "(" + " OR ".join(quoted) + ")"


def render(q):
    if q.kind == "adverse":
        alts = " OR ".join(quote(t) if " " in t else t for t in q.adverse)
        text = f"{quote(q.term.rstrip('.'))} ({alts})"
    else:
        text = q.term
    lang = SOURCELANG.get(q.langs[0]) if len(q.langs) == 1 else None
    return f"{text} sourcelang:{lang}" if lang else text


def search_url(query, days=LOOKBACK_DAYS):
    days = max(1, min(int(days), MAX_DAYS))
    return (f"{BASE}?query={urllib.parse.quote(query, safe='')}&mode=artlist&format=json&maxrecords={MAX_RECORDS}"
            f"&timespan={days}d")


def _date(s):
    try:
        return dt.datetime.strptime(s, "%Y%m%dT%H%M%SZ").replace(tzinfo=dt.timezone.utc)
    except (TypeError, ValueError):
        return None


def parse(body):
    text = body.decode("utf-8", "replace").strip()
    if not text:
        return []
    if not text.startswith("{"):
        # Plain text: the rate notice (handled like a 429) or a query error (an ordinary error).
        raise SourceError("GDELT: " + " ".join(text.split())[:160], code="rate_limited" if rate_notice(text) else None)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise SourceError(f"GDELT: bad JSON: {exc}") from exc
    items = []
    for a in data.get("articles") or []:
        title, url = (a.get("title") or "").strip(), (a.get("url") or "").strip()
        if title and url:
            items.append(item(title, url, a.get("domain") or None, None, _date(a.get("seendate")), "", "",
                              lang_code(a.get("language"))))
    return items


def _seconds(env, key, default):
    try:
        value = float(env.get(key, ""))
    except (TypeError, ValueError):
        return default
    return value if value >= 0 else default


class Gdelt:
    """One instance per run (sources.for_run builds a new one): the gap, the time spent and the skip last one run.
    The pacer is shared by every instance in the process."""
    name = "gdelt"
    paid = False
    fetch_pages = True
    ignore_window = False
    SKIP_MESSAGE = SKIP_MESSAGE
    SKIP_CODE = "rate_limited"

    def __init__(self, pacer=None, sleep=time.sleep, clock=time.monotonic, env=os.environ):
        self.pacer = pacer or _PACER
        self.sleep, self.clock = sleep, clock
        self.min_gap = max(_seconds(env, "NEWS_GDELT_MIN_GAP", MIN_GAP), 5.0)       # never under what GDELT asks
        self.max_gap = max(_seconds(env, "NEWS_GDELT_MAX_GAP", MAX_GAP), self.min_gap)
        self.company_budget = _seconds(env, "NEWS_GDELT_COMPANY_BUDGET", COMPANY_BUDGET)
        self.run_budget = _seconds(env, "NEWS_GDELT_RUN_BUDGET", RUN_BUDGET)
        self.budget = self.run_budget
        self.gap = self.min_gap
        self.spent = 0.0
        self.requests = self.rate_limits = 0
        self.skipped = False
        self.beat = lambda: None

    def begin(self, companies=1, beat=None):
        """Called by the runner before the search: how many companies this run covers, and its heartbeat."""
        self.budget = min(self.run_budget, self.company_budget * max(1, int(companies)))
        if beat is not None:
            self.beat = beat

    def queries(self, company):
        names = query_for(company)
        adverse = [q for q in build(company) if q.kind == "adverse"]
        out = []
        for a in adverse:                         # one per language
            out.append(Query("name", names, a.langs))
            out.append(a)
        return out

    def _wait(self, wait):
        """Under the pacer's lock: wait, or give GDELT up for this run when the wait would pass the budget."""
        if self.spent + wait > self.budget or (self.requests and self.spent >= self.budget):
            raise SourceSkipped(SKIP_MESSAGE)
        left = wait
        while left > 0:
            self.beat()
            step = min(left, BEAT_STEP)
            self.sleep(step)
            left -= step
        self.spent += wait

    def _once(self, url):
        """Items for one request; a rate notice sent as text with HTTP 200 is raised here like a 429."""
        started = self.clock()
        self.requests += 1
        try:
            return parse(get(url))
        finally:
            self.spent += max(0.0, self.clock() - started)

    def _get(self, url):
        hold = self.gap
        while True:
            try:
                items = self.pacer.call(hold, lambda: self._once(url), self._wait)
            except SourceSkipped:
                self.skipped = True
                raise
            except SourceError as exc:
                if not exc.rate_limited:
                    raise
                self.rate_limits += 1
                self.gap = min(self.max_gap, self.gap * 2)
                hold = max(self.gap, exc.retry_after or 0.0)
                continue
            self.gap = self.min_gap
            return items

    def fetch(self, query, now, max_age=dt.timedelta(days=LOOKBACK_DAYS)):
        if self.skipped:
            raise SourceSkipped(SKIP_MESSAGE)
        text = render(query) if isinstance(query, Query) else str(query)
        items = self._get(search_url(text, max_age.days if max_age else LOOKBACK_DAYS))
        return [i for i in items if within(i["source_date"], now, max_age)]
