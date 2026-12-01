# News agent — `news/`

Goal: a separate worker that, once a day, finds recent news about each lending company in the `company` table, screens it,
and writes `news_item` and `adverse_item` rows, with a `news_run` row per run. It never touches extraction: not
`worker/`, not the extraction queue, not uploads. Contract: `contracts/openapi.yaml` (info "Companies (wave D)", schemas
NewsItem, AdverseItem, NewsRun, Setting `company_feeds`), tables in `db/migrations/012_wave_d_companies.sql` (the API applies
migrations at start-up; this worker only reads and writes rows). Plan: `docs/phase2/tao-admin-poc_Architecture_v1.md`,
wave D and decision D1 (free sources first; a paid supplier can replace them later behind this worker). Design:
`docs/phase2/designs/company-profile.html` notes 10 and 11.

Deliver:
1. `main.py`: loop. Each minute read `system_setting` key `company_feeds` (absent = defaults: enabled false, run_at "06:00",
   time_zone "America/Toronto", sources ["google_news", "gdelt"]). While enabled, start one `schedule` run per local day at
   or after run_at (skip if a run for that local day exists). Also block-pop the Redis list `NEWS_QUEUE` (default "news")
   for manual runs: the API inserts a `news_run` row (trigger manual, status queued) and pushes its id. Mark running,
   then ok / partial (some company or source failed, errors listed) / failed. One run at a time.
2. `sources/google_news.py`: Google News RSS search, `https://news.google.com/rss/search?q=<"name">&hl=en-CA&gl=CA&ceid=CA:en`,
   one query per company name and alias, quoted. `sources/gdelt.py`: GDELT DOC 2.0 API
   (`https://api.gdeltproject.org/api/v2/doc/doc?query=<"name">&mode=artlist&format=json&maxrecords=50&timespan=7d`).
   Standard library HTTP (urllib) with a timeout and a plain User-Agent naming the app ("tao-admin-poc news worker"); no
   personal data in requests. Rate-limit politely (GDELT asks for at most one request every 5 seconds).
   `sources/fixture.py`: reads `NEWS_FIXTURE` (a JSON file path) for tests and the e2e demo; source "fixture".
   Source is chosen per run from company_feeds.sources, or only fixture when `NEWS_SOURCE=fixture` is set.
3. Matching: keep an item only if the company name or an alias appears in its title or description as a whole phrase,
   case-insensitive (a bare short alias like "TLFC" must match as a word). Dedupe on (company_slug, url).
4. `screen.py`, deterministic keyword screening, no model calls: sentiment positive / neutral / negative from small word
   lists; adverse categories litigation, regulatory, fraud, insolvency, sanctions from keyword lists (e.g. lawsuit, sued,
   claim filed; regulator, securities commission, fined, enforcement; fraud, misrepresentation; insolvency, bankruptcy,
   receivership, CCAA, BIA proposal; sanctions, sanctioned). A hit writes an `adverse_item` (state open) linked to the
   news item, one per category. Keep the lists in one data file with tests for each category and for false friends.
5. Tests (`news/tests/`, pytest, no network): HTTP is mocked or fixtures are used; matching, screening, run lifecycle,
   schedule-once-per-day across time zones, manual queue, partial failure, dedupe. Run against sqlite or a throwaway
   Postgres as the API tests do.
Done when: tests pass; `docker compose up` starts the `news` container, idle while company_feeds.enabled is false; with it
true and NEWS_SOURCE=fixture a run writes items the API serves on `/companies/{slug}/news` and `/adverse`.

Out of scope: sanctions-list checks (the sanctions category is a keyword hit, said so in the UI), paid suppliers, email,
industry averages. Notifications are made by the API's sweep, not here.

## Wave E — news screening version 2 (built 2026-11-10)

Spec: `docs/phase2/tao-admin-poc-news_Architecture_v1.md` (decisions E1–E10). Contract: `contracts/openapi.yaml` (NewsItem
date and check fields, NewsRun.stats, NewsSource, company_feeds.daily_cap, `/news/recheck`). Tables:
`db/migrations/013_wave_e_news.sql` (news_item date and check columns, news_run.stats and trigger `recheck`, company
search settings, news_source). Why: a 2009 private equity page titled "Dynamic capital" was stored with Google's 2026
pubDate, and three stories using "dynamic capital" as an ordinary phrase were stored as the lender's news.

Per company: search (queries.py) → pool (urls.key) → filter (on file, exclusions, name) → date (Google links,
article page, date_status) → context terms → Claude check (check.py) → write. Rules this worker keeps:

- `published_at` is only a confirmed date: the article page metadata (pages.py), a provider publication field (Event
  Registry date+time, NewsCatcher published_date) or a date Claude reads in the text. Google pubDate, GDELT seendate and
  Brave page_age are `source_date` only. A confirmed date outside the window drops the story. Every confirmed date
  passes `sources.base.plausible` (1990 or later, not past tomorrow); set `published_at` nowhere else.
- Windows: first search 3 months, 12 months when an enabled paid source has `config.archive_months` >= 12; later 7 days.
  First is per company and source, until that source completes one (recorded in `news_run.stats.first_search`).
- The Claude check is mandatory. Kept = about the company with confidence >= 0.7. Adverse items only for kept stories.
  A check that cannot run leaves the story `pending`; pending stories are retried at the start of every run. A check
  that fails on the story itself (refusal, cut-off, unusable verdict: `check.CheckFailed`) counts as an attempt in
  `check_reason`; after 3 the story is excluded. Verdict fields are never coerced. Story and company text is escaped
  in the prompt.
- On file: `url` is the link the source gave, `resolved_url` the publisher URL; a story is on file when `urls.key` of
  any of its URLs is. Ask before fetching, after resolving, and after the page read; a unique violation is on file.
- Page text replaces the provider's text only when longer and naming the company (`Run.read_page`).
- URLs that come from the web (article pages, Google resolution) are fetched only through `sources.net.request` with
  `guard=PUBLIC` and a `deadline`. Never add an environment switch that turns the guard off.
- Matching of names, aliases, context words and exclusions goes through `match.py` (whole phrase, accents folded).
- Two workers must be safe: the schedule insert is `store.insert_schedule_run`; a running run is failed only when
  its `heartbeat_at` (migration 015; `started_at` when null) is older than `main.STALE_AFTER` (10 minutes). Any new
  long step inside a run calls `Run.beat()` first.
- `NEWS_SOURCE=fixture` implies `NEWS_CHECK=fixture`: no model call, no page reads, fixture items never dropped for age.
- Paid credentials: decrypted per run from `news_source.secrets_enc` with `NEWS_SECRET_KEY`; never logged or stored;
  every error message passes `credentials.scrub`.
- Daily cap per source per local day (company_feeds.daily_cap, default 200), counted from today's news_run.stats.
- Never delete a row. A recheck sets excluded and dismisses only open adverse items.
- Queue messages: a bare run id (manual or recheck; trigger read from the row) or `{"type":"test","provider":"<p>"}`.

## Wave F — a run that explains itself (built 2026-11-27, tester item T-14)

- Every error a run records carries `code` (contract NewsRun.errors[].code; list in `sources.net.CODES`): rate_limited
  (HTTP 429 and GDELT's rate notice), source_down (timeout, connection failure, 5xx), page_unreadable,
  check_unavailable, no_credentials, other. `message` is unchanged and still scrubbed. A source raises
  `SourceError(message, status, code)`; `Run._clean` writes "other" for anything without a listed code.
- GDELT's plain-text notice ("Please limit requests to one every N seconds", HTTP 200) is a 429: `gdelt.rate_notice`
  recognises that sentence only. Any other plain-text reply is an ordinary error. What happens after a 429 or the
  notice is pacing (wave G, below); the wave F rule "retry once, skip GDELT after three in a row" is gone.
- page_unreadable is a note, not a failure: at most one per company and run, only when the story is stored without a
  confirmed date, and a run whose only errors are page_unreadable ends `ok`.
- One run at a time on a host: `store.claim_run` claims a queued run only while no other run is `running`, so a
  second worker never fetches beside the first (the request limiters are per process). The run stays queued and the
  next pass takes it.

## Wave G — GDELT pacing (replaces the wave F retry rule)

Current design: `news/README.md`, "GDELT pacing" (`sources/gdelt.py`, `sources/net.py: Pacer`). In short: one GDELT
request at a time in the whole process with a gap between them (`NEWS_GDELT_MIN_GAP`, default 6 s); a 429 or the rate
notice doubles the gap up to `NEWS_GDELT_MAX_GAP` (default 12 s) and the same request is asked again; a time budget
per run (`NEWS_GDELT_COMPANY_BUDGET` per company, at most `NEWS_GDELT_RUN_BUDGET`). When the next wait would pass the
budget, GDELT is asked nothing more in that run and the run lists one `rate_limited` error for each company GDELT did
not finish; those companies keep their first-search window.

## Wave H — news is off by default (2026-12-01)

Decision (Matt): news and adverse media are hidden in this version; the free sources find too little. The code stays.
Server switch: env `FEATURE_NEWS` ("1", "true", "yes", any case; anything else or unset is off), read by the API and by
this worker (`main.feature_news`, from the process environment on every pass and every queue message, never cached).

- Off: the process stays up and idle (one log line at start). No scheduled run whatever `company_feeds.enabled` says.
  Every queued run (manual, one company, recheck) is claimed and finished `failed` with one error, source `worker`,
  code `other`, message `main.NEWS_OFF`. A Test connection message records `NEWS_OFF` without calling the provider.
  No news item, adverse item or notification is written. Stale `running` rows are still recovered.
- On: exactly as before.
- Tests run with the switch on (`tests/conftest.py: news_on`, autouse). A test of the off state sets or deletes
  `FEATURE_NEWS` with `monkeypatch`; the switch is not part of the `env` dict a test passes to `Worker`.
