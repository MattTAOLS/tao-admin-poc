"""Search windows (first search 90 days, or 12 months with a paid archive; later 7) and GDELT errors that are not a
rate limit. The rate limit itself (pacing, retries, the time budget) is in test_gdelt_pacing.py."""
import datetime as dt
import io
import json
import urllib.error
import urllib.parse
import urllib.request

import pytest

import check
import store
from main import Worker
from sources import gdelt, google_news, net
from conftest import UTC, Clock, set_feeds

NOW = dt.datetime(2026, 11, 6, 17, 0, tzinfo=UTC)


def test_lookback_constants():
    assert net.FIRST_LOOKBACK_DAYS == 90 and net.LOOKBACK_DAYS == 7 and net.FIRST_ARCHIVE_DAYS == 365
    assert net.lookback(first=True) == dt.timedelta(days=90)
    assert net.lookback(first=True, archive=True) == dt.timedelta(days=365)
    assert net.lookback(first=False) == dt.timedelta(days=7)
    assert net.lookback(first=False, archive=True) == dt.timedelta(days=7)


# --- look-back through a run -------------------------------------------------------------------------------------

class Dated:
    """A fake network source that applies max_age like the real ones and records what it was asked for."""
    name = "google_news"
    fetch_pages = False

    def __init__(self, items):
        self.items, self.asked = items, []

    def queries(self, company):
        return [company["slug"]]

    def fetch(self, query, now, max_age=None):
        self.asked.append((query, max_age))
        return [dict(i) for i in self.items if now - i["published_at"] <= max_age]


def _item(n, days_old, name="TLFC"):
    return {"title": f"Test item: {name} fictional note {n}", "url": f"https://example.com/lb/{n}",
            "publisher": "Test Wire", "published_at": NOW - dt.timedelta(days=days_old), "description": ""}


def _run(eng, clock, src):
    with eng.begin() as c:
        rid = store.insert_run(c, "manual", clock())
    Worker(eng, env={}, now=clock, source_factory=lambda names, env, paid=(): ([src], []),
           checker=check.FixtureChecker()).tick()
    with eng.connect() as c:
        return store.get_run(c, rid)


def test_first_search_keeps_90_days_later_runs_keep_7(eng):
    set_feeds(eng, enabled=True, run_at="23:59")      # no scheduled run inside these ticks
    clock = Clock(NOW)
    src = Dated([_item(1, 2), _item(2, 42), _item(3, 89), _item(4, 120)])
    run = _run(eng, clock, src)
    assert run["status"] == "ok"
    with eng.connect() as c:
        urls = sorted(r[0] for r in c.execute(store.news_item.select().with_only_columns(store.news_item.c.url)
                                              .where(store.news_item.c.company_slug == "tlfc")))
    assert urls == ["https://example.com/lb/1", "https://example.com/lb/2", "https://example.com/lb/3"]
    assert dict(src.asked)["tlfc"] == dt.timedelta(days=90)

    # Second run: the source completed its first search for every company in run 1 (recorded in stats.first_search,
    # audit L8), so 7 days for all of them, with or without stories; a new 30-day-old story is not kept.
    src2 = Dated([_item(5, 30), _item(6, 3)])
    run2 = _run(eng, clock, src2)
    assert run2["items_added"] == 1
    asked = dict(src2.asked)
    assert asked["tlfc"] == dt.timedelta(days=7)
    assert asked["stride-capital"] == dt.timedelta(days=7)


def test_google_parse_honours_max_age():
    rss = (b'<rss><channel>'
           b'<item><title>Test item: TLFC a</title><link>https://example.com/a</link>'
           b'<pubDate>Fri, 25 Sep 2026 10:00:00 GMT</pubDate></item>'
           b'<item><title>Test item: TLFC b</title><link>https://example.com/b</link>'
           b'<pubDate>Sat, 01 Aug 2026 10:00:00 GMT</pubDate></item>'
           b'</channel></rss>')
    assert google_news.parse(rss, NOW, dt.timedelta(days=7)) == []
    assert [i["url"] for i in google_news.parse(rss, NOW, dt.timedelta(days=90))] == ["https://example.com/a"]


def test_gdelt_timespan_follows_the_lookback(monkeypatch):
    seen = []
    monkeypatch.setattr(gdelt, "get", lambda url, limiter=None: seen.append(url) or b"{}")
    g = gdelt.Gdelt(sleep=lambda s: None)
    g.fetch('"TLFC"', NOW, dt.timedelta(days=90))
    g.fetch('"TLFC"', NOW, dt.timedelta(days=7))
    g.fetch('"TLFC"', NOW, dt.timedelta(days=365))                 # GDELT covers about 3 months: clamped
    spans = [urllib.parse.parse_qs(urllib.parse.urlparse(u).query)["timespan"][0] for u in seen]
    assert spans == ["90d", "7d", "90d"]


def test_gdelt_drops_items_older_than_max_age(monkeypatch):
    body = json.dumps({"articles": [
        {"url": "https://example.com/new", "title": "Test item: new", "seendate": "20261105T000000Z"},
        {"url": "https://example.com/old", "title": "Test item: old", "seendate": "20260901T000000Z"}]}).encode()
    monkeypatch.setattr(gdelt, "get", lambda url, limiter=None: body)
    items = gdelt.Gdelt(sleep=lambda s: None).fetch('"x"', NOW, dt.timedelta(days=7))
    assert [i["url"] for i in items] == ["https://example.com/new"]


# --- GDELT 429 ---------------------------------------------------------------------------------------------------

class FakeResp(io.BytesIO):
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def scripted_urlopen(monkeypatch, script):
    """script: list of 200 bodies (bytes) or HTTP status codes (int) / exceptions, consumed in order."""
    calls = []

    def fake(req, timeout=None):
        calls.append(req.full_url)
        step = script.pop(0)
        if isinstance(step, int):
            raise urllib.error.HTTPError(req.full_url, step, "Too Many Requests", {}, None)
        if isinstance(step, Exception):
            raise step
        return FakeResp(step)
    monkeypatch.setattr(urllib.request, "urlopen", fake)
    return calls


class NoWait:
    def wait(self):
        pass


def test_other_http_errors_are_not_retried(monkeypatch):
    calls = scripted_urlopen(monkeypatch, [503])
    with pytest.raises(net.SourceError):
        gdelt.Gdelt(sleep=lambda s: None).fetch('"x"', NOW)
    assert len(calls) == 1


def _gdelt_run(eng, monkeypatch, script):
    set_feeds(eng, enabled=True, run_at="23:59", sources=["gdelt"])
    calls = scripted_urlopen(monkeypatch, script)
    clock = Clock(NOW)
    with eng.begin() as c:
        rid = store.insert_run(c, "manual", clock())

    def factory(names, env, paid=()):
        return [gdelt.Gdelt(sleep=lambda s: None)], []
    Worker(eng, env={}, now=clock, source_factory=factory, checker=check.FixtureChecker()).tick()
    with eng.connect() as c:
        return store.get_run(c, rid), calls


def test_timeouts_stay_one_error_per_request(eng, monkeypatch):
    run, calls = _gdelt_run(eng, monkeypatch, [TimeoutError("timed out")] * 40)
    assert len(calls) == 40 and run["status"] == "failed"
    assert len(run["errors"]) == 40 and gdelt.SKIP_MESSAGE not in [e["message"] for e in run["errors"]]
