"""Wave F (tester item T-14, check V-09): a rate limit is handled, not printed; every run error carries a code; one run
at a time on a host. No network: urlopen is scripted, sources, pages and Claude are fakes."""
import datetime as dt
import urllib.error

import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select

import check
import credentials
import sources
import store
from main import Worker
from sources import gdelt, net, paid
from sources.base import PaidSource
from conftest import UTC, Clock, set_feeds
from test_lookback_and_gdelt_429 import NoWait, scripted_urlopen
from test_pipeline import Fake, story

NOW = dt.datetime(2026, 11, 6, 17, 0, tzinfo=UTC)
# GDELT's own sentence, sent with HTTP 200 and no JSON.
NOTICE = b"Please limit requests to one every 5 seconds or contact kalev.leetaru5@gmail.com for larger queries.\n"
QUERY_ERROR = b"Your query was too short or too long.\n"


def queue(conn, now, only=None):
    """A queued manual run; `only`: Run now on a company profile (news_run.company_slug)."""
    rid = store.insert_run(conn, "manual", now)
    if only:
        conn.execute(store.news_run.update().where(store.news_run.c.id == rid).values(company_slug=only))
    return rid


def run(eng, srcs, pre=(), checker=None, pages=None, only=None, env=None):
    clock = Clock(NOW)
    with eng.begin() as c:
        rid = queue(c, clock(), only)
    Worker(eng, env=env or {}, now=clock, source_factory=lambda names, env, paid=(): (srcs, list(pre)),
           checker=checker or check.FixtureChecker(), page_reader=pages or (lambda url, now: {}),
           resolver=lambda url: None).tick()
    with eng.connect() as c:
        return store.get_run(c, rid)


@pytest.fixture
def on(eng):
    set_feeds(eng, enabled=True, run_at="23:59", sources=["gdelt"])
    return eng


# --- V-09: GDELT's plain-text notice ------------------------------------------------------------------------------

def test_the_notice_is_recognised_narrowly():
    assert gdelt.rate_notice(NOTICE.decode())
    assert gdelt.rate_notice("please LIMIT requests to one every 10 seconds")
    assert not gdelt.rate_notice(QUERY_ERROR.decode())
    assert not gdelt.rate_notice('{"articles": [{"title": "Please limit requests to one every 5 seconds"}]}')
    assert not gdelt.rate_notice("")
    with pytest.raises(net.SourceError) as e:
        gdelt.parse(NOTICE)
    assert e.value.code == "rate_limited" and e.value.status is None
    assert str(e.value).startswith("GDELT: Please limit requests")      # the message stays GDELT's sentence
    with pytest.raises(net.SourceError) as e:
        gdelt.parse(QUERY_ERROR)
    assert e.value.code == "other" and not e.value.rate_limited


def test_a_notice_with_http_200_waits_and_retries_once(monkeypatch):
    calls = scripted_urlopen(monkeypatch, [NOTICE, b"{}"])
    slept = []
    g = gdelt.Gdelt(limiter=NoWait(), sleep=slept.append)
    assert g.fetch('"x"', NOW) == []
    assert len(calls) == 2 and calls[0] == calls[1] and slept == [gdelt.RETRY_WAIT]
    assert g.consecutive_429 == 0 and not g.skipped


def test_a_notice_twice_is_one_rate_limited_error_and_no_third_request(monkeypatch):
    calls = scripted_urlopen(monkeypatch, [NOTICE, NOTICE])
    g = gdelt.Gdelt(limiter=NoWait(), sleep=lambda s: None)
    with pytest.raises(net.SourceError) as e:
        g.fetch('"x"', NOW)
    assert e.value.code == "rate_limited" and len(calls) == 2 and g.consecutive_429 == 1


def test_another_plain_text_reply_is_an_ordinary_error_not_retried_and_resets_the_count(monkeypatch):
    calls = scripted_urlopen(monkeypatch, [NOTICE, NOTICE, QUERY_ERROR, NOTICE, NOTICE, NOTICE, 429])
    g = gdelt.Gdelt(limiter=NoWait(), sleep=lambda s: None)
    codes = []
    for _ in range(4):
        with pytest.raises(net.SourceError) as e:
            g.fetch('"x"', NOW)
        codes.append(e.value.code)
    assert codes == ["rate_limited", "other", "rate_limited", "rate_limited"]      # a notice and a 429 count alike
    assert len(calls) == 7 and g.consecutive_429 == 2 and not g.skipped


def test_v09_notices_retry_once_each_skip_gdelt_after_three_in_a_row_and_the_run_is_partial(on, monkeypatch):
    # GDELT asks 4 queries per company. Companies in slug order: the first company's 4 succeed, then the next
    # company's first three requests each get the notice twice (try + retry); after that nothing more is requested.
    calls = scripted_urlopen(monkeypatch, [b"{}"] * 4 + [NOTICE] * 6)
    slept = []
    r = run(on, [gdelt.Gdelt(limiter=NoWait(), sleep=slept.append)])
    assert len(calls) == 10                                             # 4 + 3 requests x (try + one retry)
    assert slept == [gdelt.RETRY_WAIT] * 3
    skips = [e for e in r["errors"] if e["message"] == gdelt.SKIP_MESSAGE]
    assert skips == [{"company_slug": None, "source": "gdelt", "message": gdelt.SKIP_MESSAGE, "code": "rate_limited"}]
    per_request = [e for e in r["errors"] if e["company_slug"]]
    assert len(per_request) == 3 and len(r["errors"]) == 4
    assert {e["code"] for e in r["errors"]} == {"rate_limited"}
    assert all(e["message"].startswith("GDELT: Please limit requests") for e in per_request)    # message unchanged
    assert r["status"] == "partial"                                     # not failed: the first company was searched
    assert r["stats"]["calls"] == {"gdelt": 7}


def test_notices_from_the_first_request_on_stop_after_six_requests(on, monkeypatch):
    calls = scripted_urlopen(monkeypatch, [NOTICE] * 6)
    r = run(on, [gdelt.Gdelt(limiter=NoWait(), sleep=lambda s: None)])
    assert len(calls) == 6 and r["status"] == "failed"                  # nothing at all was searched
    assert [e["code"] for e in r["errors"]] == ["rate_limited"] * 4


# --- a test per code ----------------------------------------------------------------------------------------------

class Raises(Fake):
    def __init__(self, name, exc):
        super().__init__(name, {"tlfc": []})
        self.exc = exc

    def fetch(self, query, now, window=None):
        raise self.exc


def one_error(eng, src, **kw):
    r = run(eng, [src], only="tlfc", **kw)
    assert len(r["errors"]) == 1, r["errors"]
    return r["errors"][0]


@pytest.mark.parametrize("status, code", [(429, "rate_limited"), (500, "source_down"), (502, "source_down"),
                                          (503, "source_down"), (404, "other"), (401, "other"), (None, "other")])
def test_codes_from_the_http_status(status, code):
    assert net.SourceError("x", status=status).code == code
    assert net.code_of(net.SourceError("x", status=status)) == code
    assert net.code_of(ValueError("x")) == "other"
    assert net.SourceError("x", status=status, code="not a code").code == code      # only the listed codes


def test_rate_limited_http_429_from_any_source(on):
    e = one_error(on, Raises("google_news", net.SourceError("HTTP 429", status=429)))
    assert e == {"company_slug": "tlfc", "source": "google_news", "message": "HTTP 429", "code": "rate_limited"}


@pytest.mark.parametrize("failure", [TimeoutError("timed out"), urllib.error.URLError("connection refused"),
                                     ConnectionResetError("reset"), 500, 503])
def test_source_down_timeouts_connection_failures_and_5xx(on, monkeypatch, failure):
    scripted_urlopen(monkeypatch, [failure] * 40)
    r = run(on, [gdelt.Gdelt(limiter=NoWait(), sleep=lambda s: None)], only="tlfc")
    assert r["status"] == "failed" and r["errors"]
    assert {e["code"] for e in r["errors"]} == {"source_down"}


def test_source_down_when_the_whole_fetch_passes_its_deadline(monkeypatch):
    import threading
    gate = threading.Event()
    monkeypatch.setattr(net, "_fetch", lambda *a: gate.wait(5))
    with pytest.raises(net.SourceError) as e:
        net.request("https://example.com/slow", deadline=0.05)
    gate.set()
    assert e.value.code == "source_down"


def test_page_unreadable_once_per_company_and_the_run_stays_ok(on):
    def unreadable(url, now):
        raise net.SourceError("HTTP 403", status=403)
    src = Fake("google_news", {"tlfc": [
        story("TLFC opens an office", "https://example.com/p/1", source_date=NOW - dt.timedelta(days=1)),
        story("TLFC hires a chief", "https://example.com/p/2", source_date=NOW - dt.timedelta(days=1))]})
    r = run(on, [src], pages=unreadable, only="tlfc")
    assert r["items_added"] == 2
    [e] = r["errors"]                                                   # two unread pages, one line
    assert e["code"] == "page_unreadable" and e["company_slug"] == "tlfc" and e["source"] == "google_news"
    assert "HTTP 403" in e["message"] and "https://example.com/p/" in e["message"]
    assert r["status"] == "ok"                                          # a note, not a failed company or source


def test_no_page_unreadable_when_the_date_is_confirmed_anyway(on):
    def unreadable(url, now):
        raise net.SourceError("HTTP 403", status=403)
    src = Fake("event_registry", {"tlfc": [story("TLFC opens an office", "https://example.com/p/1",
                                                 published_at=NOW - dt.timedelta(days=1))]}, paid=True)
    r = run(on, [src], pages=unreadable, only="tlfc")
    assert r["items_added"] == 1 and r["errors"] == [] and r["status"] == "ok"


def test_page_unreadable_beside_a_real_failure_is_partial(on):
    def unreadable(url, now):
        raise net.SourceError("TimeoutError: timed out", code="source_down")
    good = Fake("google_news", {"tlfc": [story("TLFC opens an office", "https://example.com/p/1")]})
    r = run(on, [good, Raises("gdelt", net.SourceError("HTTP 503", status=503))], pages=unreadable, only="tlfc")
    assert sorted(e["code"] for e in r["errors"]) == ["page_unreadable", "source_down"]
    assert r["status"] == "partial"


def test_check_unavailable_when_the_claude_check_cannot_run(on):
    src = Fake("google_news", {"tlfc": [story("TLFC opens an office", "https://example.com/c/1",
                                              published_at=NOW - dt.timedelta(days=1))]})
    e = one_error(on, src, checker=check.Unavailable("ANTHROPIC_API_KEY is not set; stories wait as pending"))
    assert e == {"company_slug": None, "source": "claude", "code": "check_unavailable",
                 "message": "ANTHROPIC_API_KEY is not set; stories wait as pending"}


def test_no_credentials_missing_key_undecryptable_and_needs_docs():
    class NeedsKey(PaidSource):
        provider = name = "event_registry"
        REQUIRED = ("api_key",)

    with pytest.raises(net.SourceError) as e:
        NeedsKey({}).fetch("q", NOW)
    assert e.value.code == "no_credentials"

    key = Fernet.generate_key().decode()
    sealed = Fernet(key).encrypt(b'{"api_key": "k-secret-123"}').decode()
    assert credentials.decrypt(sealed, key) == {"api_key": "k-secret-123"}
    rows = [{"provider": "event_registry", "enabled": True, "secrets_enc": sealed, "config": {}}]
    for env in ({}, {"NEWS_SECRET_KEY": Fernet.generate_key().decode()}):          # no key; the wrong key
        built, errors = sources.load_paid(rows, env)
        assert built == [] and [(x["source"], x["code"]) for x in errors] == [("event_registry", "no_credentials")]
        assert "k-secret-123" not in errors[0]["message"]

    _, errors = sources.for_run([], {}, [{"provider": "dow_jones", "config": {}, "secrets": {}}])
    assert [(x["source"], x["code"], x["message"]) for x in errors] == [("dow_jones", "no_credentials", paid.NEEDS_DOCS)]


def test_no_credentials_reaches_the_run_through_pre_errors(on):
    pre = [{"company_slug": None, "source": "event_registry", "message": "no key", "code": "no_credentials"}]
    r = run(on, [Fake("google_news", {"tlfc": []})], pre=pre, only="tlfc")
    assert r["errors"] == pre and r["status"] == "partial"


def test_a_paid_source_keeps_the_code_and_scrubs_the_message():
    class Limited(PaidSource):
        provider = name = "brave_news"

        def _fetch(self, query, now, window):
            raise net.SourceError("HTTP 429: key k-secret-123 over quota", status=429)

    with pytest.raises(net.SourceError) as e:
        Limited({"api_key": "k-secret-123"}).fetch("q", NOW)
    assert e.value.code == "rate_limited" and "k-secret-123" not in str(e.value)


def test_other_for_anything_else_and_for_a_code_that_is_not_listed(on):
    e = one_error(on, Raises("google_news", net.SourceError("not RSS: no element found")))
    assert e["code"] == "other"
    e = one_error(on, Raises("google_news", RuntimeError("boom")))
    assert e["code"] == "other" and e["message"] == "boom"
    pre = [{"company_slug": None, "source": "x", "message": "m"},
           {"company_slug": None, "source": "y", "message": "m", "code": "made_up"}]
    r = run(on, [Fake("google_news", {})], pre=pre, only="tlfc")
    assert [x["code"] for x in r["errors"]] == ["other", "other"]
    _, errors = sources.for_run(["nonsense"], {}, [])
    assert errors[0]["code"] == "other"


def test_worker_level_failures_carry_other(eng):
    set_feeds(eng, enabled=False)
    r = run(eng, [Fake("google_news", {})])                             # feeds off, not a single-company run
    assert r["status"] == "failed"
    assert [(e["source"], e["code"]) for e in r["errors"]] == [("worker", "other")]


def test_every_recorded_error_has_a_listed_code_and_a_scrubbed_message(on):
    secret = "k-secret-123"

    class Leaky(Fake):
        secrets = {"api_key": secret}

        def fetch(self, query, now, window=None):
            raise net.SourceError(f"HTTP 500: bad key {secret}", status=500)
    r = run(on, [Leaky("event_registry", {"tlfc": []}, paid=True)], only="tlfc")
    assert r["errors"] and all(e["code"] in net.CODES for e in r["errors"])
    assert all(secret not in e["message"] for e in r["errors"]) and r["errors"][0]["code"] == "source_down"


# --- one run at a time ---------------------------------------------------------------------------------------------

def test_a_run_is_not_claimed_while_another_is_running_and_runs_on_a_later_pass(eng):
    """A single-company Run now queued while another run is running (a second worker's, here) waits its turn: it is
    not claimed, nothing is fetched, and the pass after the first run ends takes it."""
    set_feeds(eng, enabled=True, run_at="23:59")
    clock = Clock(NOW)
    with eng.begin() as c:
        first = store.insert_run(c, "manual", clock())
        assert store.claim_run(c, first, clock())                       # another worker's live run
        clock.advance(seconds=30)
        second = queue(c, clock(), "tlfc")
        assert not store.claim_run(c, second, clock())
    src = Fake("google_news", {"tlfc": [story("TLFC opens an office", "https://example.com/q/1",
                                              published_at=NOW - dt.timedelta(days=1))]})
    w = Worker(eng, env={}, now=clock, source_factory=lambda names, env, paid=(): ([src], []),
               checker=check.FixtureChecker(), page_reader=lambda url, now: {}, resolver=lambda url: None)
    assert w.tick() == [] and src.asked == []
    with eng.connect() as c:
        assert store.get_run(c, second)["status"] == "queued" and store.get_run(c, first)["status"] == "running"
    with eng.begin() as c:
        store.finish_run(c, first, "ok", clock(), 3, 0, 0, [], {})
    assert w.tick() == [second] and len(src.asked) == 1
    with eng.connect() as c:
        assert store.get_run(c, second)["status"] == "ok"


def test_a_due_scheduled_run_waits_behind_a_running_run(eng):
    set_feeds(eng, enabled=True, run_at="00:00", time_zone="UTC")
    clock = Clock(NOW)
    with eng.begin() as c:
        first = store.insert_run(c, "manual", clock())
        assert store.claim_run(c, first, clock())
    src = Fake("google_news", {})
    w = Worker(eng, env={}, now=clock, source_factory=lambda names, env, paid=(): ([src], []),
               checker=check.FixtureChecker())
    assert w.tick() == []
    with eng.connect() as c:
        rows = [dict(r) for r in c.execute(select(store.news_run).where(store.news_run.c.trigger == "schedule")).mappings()]
    assert [r["status"] for r in rows] == ["queued"]                    # inserted once, not started beside the other
    assert w.tick() == [] and len(rows) == 1
    with eng.begin() as c:
        store.finish_run(c, first, "ok", clock(), 3, 0, 0, [], {})
    assert w.tick() == [rows[0]["id"]]


def test_a_dead_workers_run_stops_blocking_after_the_stale_limit(eng):
    import main
    set_feeds(eng, enabled=True, run_at="23:59")
    clock = Clock(NOW)
    with eng.begin() as c:
        dead = store.insert_run(c, "manual", clock())
        assert store.claim_run(c, dead, clock())
        second = queue(c, clock(), "tlfc")
    w = Worker(eng, env={}, now=clock, source_factory=lambda names, env, paid=(): ([Fake("google_news", {})], []),
               checker=check.FixtureChecker())
    clock.advance(minutes=9)
    assert w.tick() == []
    clock.advance(seconds=main.STALE_AFTER.total_seconds() - 9 * 60 + 1)
    assert w.tick() == [second]
    with eng.connect() as c:
        assert store.get_run(c, dead)["status"] == "failed"
