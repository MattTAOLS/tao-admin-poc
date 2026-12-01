"""GDELT pacing (wave G): one request at a time, a gap after every answer, a wider gap after every 429 up to a cap,
Retry-After honoured, and a time budget per run after which the companies not yet searched are listed as rate_limited.
No network and no real waiting: urlopen is scripted and the clock is a fake that sleeping moves forward."""
import datetime as dt
import io
import urllib.error
import urllib.request

import pytest

import check
import store
from main import Worker
from sources import gdelt, net
from conftest import UTC, Clock, set_feeds

NOW = dt.datetime(2026, 11, 6, 17, 0, tzinfo=UTC)
NOTICE = b"Please limit requests to one every 5 seconds or contact us for larger queries.\n"
OK = b"{}"


class Time:
    """The fake clock. sleep() moves it; every scripted request notes when it started and takes `took` seconds."""

    def __init__(self, took=0.0):
        self.t, self.took = 0.0, took
        self.slept, self.asked = [], []

    def clock(self):
        return self.t

    def sleep(self, seconds):
        assert seconds > 0
        self.slept.append(seconds)
        self.t += seconds

    def gaps(self):
        return [round(b - a, 3) for a, b in zip(self.asked, self.asked[1:])]


class Resp(io.BytesIO):
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def script(monkeypatch, t, steps, then=None):
    """steps: 200 bodies (bytes), HTTP statuses (int) or (status, headers); `then`: the answer once they run out."""
    steps = list(steps)

    def fake(req, timeout=None):
        t.asked.append(t.t)
        t.t += t.took
        step = steps.pop(0) if steps else then
        assert step is not None, "more requests than the test expected"
        if isinstance(step, tuple):
            raise urllib.error.HTTPError(req.full_url, step[0], "Too Many Requests", step[1], None)
        if isinstance(step, int):
            raise urllib.error.HTTPError(req.full_url, step, "Too Many Requests", {}, None)
        return Resp(step)
    monkeypatch.setattr(urllib.request, "urlopen", fake)


def source(t, pacer=None, **env):
    return gdelt.Gdelt(pacer=pacer or net.Pacer(t.clock), sleep=t.sleep, clock=t.clock,
                       env={k: str(v) for k, v in env.items()})


# --- spacing -----------------------------------------------------------------------------------------------------

def test_requests_are_at_least_the_gap_apart(monkeypatch):
    t = Time()
    script(monkeypatch, t, [OK] * 4)
    g = source(t)
    for _ in range(4):
        assert g.fetch('"x"', NOW) == []
    assert t.asked[0] == 0 and t.gaps() == [6, 6, 6]              # the first request does not wait


def test_the_gap_is_counted_from_the_end_of_the_previous_answer(monkeypatch):
    t = Time(took=11)                                               # GDELT took 11 s to answer, measured
    script(monkeypatch, t, [OK] * 3)
    g = source(t)
    for _ in range(3):
        g.fetch('"x"', NOW)
    assert t.gaps() == [17, 17] and t.slept == [6, 6]


def test_time_that_passed_anyway_is_not_waited_again(monkeypatch):
    t = Time()
    script(monkeypatch, t, [OK] * 3)
    g = source(t)
    g.fetch('"x"', NOW)
    t.t += 4                                                        # page reads, the Claude check
    g.fetch('"x"', NOW)
    t.t += 30
    g.fetch('"x"', NOW)
    assert t.slept == [2]


def test_one_pacer_for_the_whole_process_and_the_gap_is_set_by_the_environment(monkeypatch):
    assert gdelt.Gdelt(env={}).pacer is gdelt.Gdelt(env={}).pacer is gdelt._PACER
    t = Time()
    script(monkeypatch, t, [OK] * 3)
    pacer = net.Pacer(t.clock)
    a, b = source(t, pacer, NEWS_GDELT_MIN_GAP=8), source(t, pacer, NEWS_GDELT_MIN_GAP=8)
    a.fetch('"x"', NOW)
    b.fetch('"x"', NOW)                                             # another run's source waits behind the first
    a.fetch('"x"', NOW)
    assert t.gaps() == [8, 8]


def test_settings_from_the_environment_with_safe_defaults():
    d = gdelt.Gdelt(env={})
    assert (d.min_gap, d.max_gap, d.company_budget, d.run_budget) == (6, 12, 450, 4500)
    g = gdelt.Gdelt(env={"NEWS_GDELT_MIN_GAP": "7.5", "NEWS_GDELT_MAX_GAP": "90", "NEWS_GDELT_COMPANY_BUDGET": "60",
                         "NEWS_GDELT_RUN_BUDGET": "300"})
    assert (g.min_gap, g.max_gap, g.company_budget, g.run_budget) == (7.5, 90, 60, 300)
    bad = gdelt.Gdelt(env={"NEWS_GDELT_MIN_GAP": "0", "NEWS_GDELT_MAX_GAP": "soon", "NEWS_GDELT_RUN_BUDGET": "-1"})
    assert bad.min_gap == 5                                         # never faster than GDELT asks
    assert (bad.max_gap, bad.run_budget) == (12, 4500)
    assert gdelt.Gdelt(env={"NEWS_GDELT_MIN_GAP": "120"}).max_gap == 120      # the cap is never under the gap


# --- 429 and the notice ------------------------------------------------------------------------------------------

@pytest.mark.parametrize("slow_down", [429, NOTICE])
def test_slow_down_then_an_answer_gives_the_items_and_no_error(monkeypatch, slow_down):
    t = Time()
    body = b'{"articles": [{"url": "https://example.com/a", "title": "Test item: a", "seendate": "20261105T000000Z"}]}'
    script(monkeypatch, t, [slow_down, body, OK])
    g = source(t)
    items = g.fetch('"x"', NOW)                                     # no exception: nothing for the run to record
    assert [i["url"] for i in items] == ["https://example.com/a"]
    assert t.gaps() == [12] and g.rate_limits == 1 and not g.skipped
    g.fetch('"x"', NOW)
    assert t.gaps() == [12, 6]                                      # an answer brings the gap back


def test_the_gap_widens_after_every_429_up_to_the_cap(monkeypatch):
    t = Time()
    script(monkeypatch, t, [429] * 6 + [OK])
    g = source(t, NEWS_GDELT_MAX_GAP=60)
    assert g.fetch('"x"', NOW) == []
    assert t.gaps() == [12, 24, 48, 60, 60, 60]
    assert max(t.slept) <= gdelt.BEAT_STEP                          # long waits are slept in pieces


def test_the_wide_gap_carries_to_the_next_query_until_gdelt_answers(monkeypatch):
    t = Time()
    script(monkeypatch, t, [429, 429, 503, 429, OK, OK])
    g = source(t, NEWS_GDELT_MAX_GAP=60)
    with pytest.raises(net.SourceError) as e:                       # 503: an ordinary error, not asked again
        g.fetch('"x"', NOW)
    assert e.value.code == "source_down" and len(t.asked) == 3
    g.fetch('"y"', NOW)
    g.fetch('"z"', NOW)
    assert t.gaps() == [12, 24, 24, 48, 6]


def test_retry_after_is_honoured_when_it_asks_for_longer(monkeypatch):
    t = Time()
    script(monkeypatch, t, [(429, {"Retry-After": "90"}), (429, {"Retry-After": "1"}), OK])
    g = source(t, NEWS_GDELT_MAX_GAP=60)
    g.fetch('"x"', NOW)
    assert t.gaps() == [90, 24]                                     # 90 as asked; then our own wider gap, not 1 s


def test_retry_after_as_seconds_or_a_date():
    now = dt.datetime(2026, 12, 1, 12, 0, tzinfo=UTC)
    assert net.retry_after({"Retry-After": "120"}) == 120
    assert net.retry_after({"Retry-After": "Tue, 01 Dec 2026 12:02:00 GMT"}, now) == 120
    assert net.retry_after({"Retry-After": "Tue, 01 Dec 2026 11:00:00 GMT"}, now) == 0
    assert net.retry_after({"Retry-After": "later"}) is None and net.retry_after({}) is None
    assert net.retry_after(None) is None


def test_a_long_wait_keeps_the_heartbeat(monkeypatch):
    t = Time()
    script(monkeypatch, t, [(429, {"Retry-After": "90"}), OK])
    g = source(t)
    beats = []
    g.begin(companies=1, beat=lambda: beats.append(t.t))
    g.fetch('"x"', NOW)
    assert beats == [0, 15, 30, 45, 60, 75]                         # main.STALE_AFTER is 10 minutes


# --- the time budget ---------------------------------------------------------------------------------------------

def test_the_budget_ends_the_asking_and_the_source_is_skipped(monkeypatch):
    t = Time(took=10)
    script(monkeypatch, t, [], then=429)
    g = source(t, NEWS_GDELT_COMPANY_BUDGET=100, NEWS_GDELT_MAX_GAP=60)
    g.begin(companies=1)
    with pytest.raises(net.SourceSkipped) as e:
        g.fetch('"x"', NOW)
    assert e.value.code == "rate_limited" and g.skipped
    assert t.gaps() == [22, 34] and t.t == 66                    # the next wait (48 s) would pass 100 s
    n = len(t.asked)
    with pytest.raises(net.SourceSkipped):                          # and nothing more is asked in this run
        g.fetch('"y"', NOW)
    assert len(t.asked) == n


def test_the_budget_is_per_company_up_to_the_run_budget():
    g = gdelt.Gdelt(env={})
    g.begin(companies=1)
    assert g.budget == 450
    g.begin(companies=4)
    assert g.budget == 1800
    g.begin(companies=25)
    assert g.budget == 4500
    g = gdelt.Gdelt(env={})
    assert g.budget == 4500                                         # never without one


def test_a_retry_after_longer_than_the_budget_ends_it_without_waiting(monkeypatch):
    t = Time()
    script(monkeypatch, t, [(429, {"Retry-After": "86400"})])
    g = source(t)
    with pytest.raises(net.SourceSkipped):
        g.fetch('"x"', NOW)
    assert t.slept == [] and len(t.asked) == 1


def test_run_now_for_one_company_starts_from_the_small_gap(monkeypatch):
    # A full run ended rate-limited with its widest gap. The run for one company that follows is a new source on the same
    # pacer: it waits the 6 s every request waits and no more, and its budget is one company's.
    t = Time()
    script(monkeypatch, t, [], then=429)
    pacer = net.Pacer(t.clock)
    full = source(t, pacer)
    full.begin(companies=10)
    with pytest.raises(net.SourceSkipped):
        full.fetch('"x"', NOW)
    assert full.gap == full.max_gap == 12
    script(monkeypatch, t, [OK])
    last = t.asked[-1]
    one = source(t, pacer)
    one.begin(companies=1)
    assert one.fetch('"x"', NOW) == []
    assert t.asked[-1] - last == 6 and one.budget == 450


# --- through a run -----------------------------------------------------------------------------------------------

def _run(eng, monkeypatch, t, steps, then=None, only=None, **env):
    set_feeds(eng, enabled=True, run_at="23:59", sources=["gdelt"])
    script(monkeypatch, t, steps, then)
    clock = Clock(NOW)
    with eng.begin() as c:
        rid = store.insert_run(c, "manual", clock())
        if only:
            c.execute(store.news_run.update().where(store.news_run.c.id == rid).values(company_slug=only))
    g = source(t, **env)
    Worker(eng, env={}, now=clock, source_factory=lambda names, env, paid=(): ([g], []),
           checker=check.FixtureChecker()).tick()
    with eng.connect() as c:
        return store.get_run(c, rid), g


def test_a_run_with_429s_that_gdelt_then_answers_is_ok_with_no_errors(eng, monkeypatch):
    t = Time(took=11)
    # every third request is answered: 40 queries, 120 requests
    run, g = _run(eng, monkeypatch, t, [429, 429, OK] * 40, NEWS_GDELT_COMPANY_BUDGET=1000, NEWS_GDELT_RUN_BUDGET=10000)
    assert run["status"] == "ok" and run["errors"] == []
    assert run["stats"]["calls"] == {"gdelt": 40} and len(t.asked) == 120 and g.rate_limits == 80
    assert sorted(run["stats"]["first_search"]["gdelt"]) == sorted(
        r["slug"] for r in _companies(eng))                          # every company's first search is complete
    assert min(t.gaps()) == 17                                       # 6 s after an 11 s answer, never closer


def _companies(eng):
    with eng.connect() as c:
        return store.companies(c)


def test_budget_exhaustion_is_rate_limited_for_the_companies_not_searched_only(eng, monkeypatch):
    # The first two companies (8 queries) are answered; after that GDELT only says 429.
    t = Time(took=11)
    run, g = _run(eng, monkeypatch, t, [OK] * 8, then=429, NEWS_GDELT_COMPANY_BUDGET=60)
    slugs = sorted(c["slug"] for c in _companies(eng))
    assert g.budget == 600 and g.spent <= 600 + t.took and g.skipped
    assert [e["company_slug"] for e in run["errors"]] == slugs[2:]   # one each, in order; none for the two searched
    assert {(e["source"], e["code"], e["message"]) for e in run["errors"]} == {
        ("gdelt", "rate_limited", gdelt.SKIP_MESSAGE)}
    assert run["status"] == "partial"
    assert run["stats"]["first_search"] == {"gdelt": slugs[:2]}      # the rest are owed their first search again
    assert run["stats"]["calls"] == {"gdelt": 9}                     # nothing is asked after the budget ends


def test_a_run_always_ends_within_its_budget_when_gdelt_never_answers(eng, monkeypatch):
    t = Time(took=11)
    run, g = _run(eng, monkeypatch, t, [], then=429)
    assert run["status"] == "failed" and len(run["errors"]) == 10
    assert {e["code"] for e in run["errors"]} == {"rate_limited"}
    assert t.t <= gdelt.RUN_BUDGET + t.took                         # at most the one request already sent


def test_a_run_for_one_company_has_one_companys_budget(eng, monkeypatch):
    t = Time(took=11)
    run, g = _run(eng, monkeypatch, t, [], then=429, only="stride-capital")
    assert g.budget == gdelt.COMPANY_BUDGET and t.t <= gdelt.COMPANY_BUDGET + t.took
    assert [(e["company_slug"], e["code"]) for e in run["errors"]] == [("stride-capital", "rate_limited")]
