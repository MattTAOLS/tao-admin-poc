# TAO Admin POC: tester feedback build strategy (v3)

Changes from v2: section 5 records the testers' answers to decisions 1 to 3 (received 2026-11-27) and what each
one now costs; section 6 records that wave 1 is built and merged on `integration/wave-f` and sets the wave 2
scope; W2 step 2 changes because the wave 1 extraction work showed the planned column rule does not hide the
zero columns.

Source: "TAO Admin POC tester feedback" workbook, exported 2026-11-27 (tabs: Test checklist, Bugs, Enhancements).
Server tested: `http://cal-lab101`. Testers: Diane, Jeff, Osahon, Parth, Adrian. Author: Lead.

## 1. What came back

Three testers did most of the work: Osahon ticked 27 of 39 steps, Diane 24, Jeff 18. Parth ticked 1. Matt and
Adrian ticked none, though Adrian left notes and two enhancement rows. 29 of 39 steps were tested by at least one person.

The feedback is 15 items. Twelve sit in the checklist's "Issues found" column and three on the Enhancements tab.
The Bugs tab holds only the example row, so nothing has an FB id, a severity or repro steps yet. Severities below
are the Lead's, using the sheet's own scale (High = a wrong number or a broken main step).

Nine of the 15 items are about one screen: Review report, and inside it the Extracted values panel and its page
links. That is the screen the POC is judged on (`web/src/review/CLAUDE.md`). The plan puts it first.

No tester reported a wrong published number, a blocked step, or a role seeing something it should not.

## 2. Feedback register

Ids are new (T-01 to T-15) because the sheet has none. "Step" is the checklist row. Initials are as written in the
sheet: OO Osahon, DT Diane, JH Jeff, AL Adrian. Osahon wrote "Tricor"; the register reads that as the TLFC deals,
which QA confirms with him in W1 step 1.

| Id | Step / row | From | What they said | Type | Severity | Owner |
| --- | --- | --- | --- | --- | --- | --- |
| T-01 | 3.1 | OO | Finding card shows a page that is not the page the value came from ("Tricor Leases RVL", Dynamic, "Tricor Covenant check") | Bug | High | Extraction, Rules |
| T-02 | 3.1 | OO | Finding card says no value present while the page it shows has the value | Bug | High | Extraction, UI-Review |
| T-03 | 3.2 | DT, AL | Most page links open the page but do not outline the value | Bug | Medium | Extraction |
| T-04 | 3.2 | DT, AL | Finloc "Roll-forward by month" links to the Tranche Amounts pages (6-7), which is the wrong section | Bug | High | Extraction |
| T-05 | 3.2 | DT, AL | Roll-forward values do not line up with the right headers; Charge-off and Upward adjustment show on deals that do not have them | Bug, to confirm | High until confirmed | UI-Review, Extraction |
| T-06 | 3.2, EN-003 | DT | Let TAO Admin rename Extracted values headers that do not reach the partner reports, per deal, to match legal terms | Enhancement | Decision | Lead, API, UI-Review |
| T-07 | 3.2, EN-004 | AL | "Prior closing balance" and contract counts appear in both Contracts and Roll-forward; Opening and Prior closing contracts are the same value | Enhancement | Medium | UI-Review |
| T-08 | 3.2 | AL | Should Interest and Prepayment Penalties from Summary of Tranche Balance appear in Roll-forward by month? | Question | Decision | Lead |
| T-09 | 3.2 | AL | Covenants table: consider removing the Utilization column | Enhancement | Low | UI-Review |
| T-10 | 3.2 | JH | The PDF view window is very small; make it resizable | Enhancement | Medium | UI-Review, Design |
| T-11 | 4.2 | OO | Expected "Note to partners" to be written for them; it is an empty input | Gap | Medium | UI-Review |
| T-12 | 5.1 | JH | Correct a value: the search box is cumbersome; pick the value on the page instead | Enhancement | Medium | UI-Review |
| T-13 | 6.3 | DT | "The 2 managers have the same portfolios" | Question | Decision | Lead (seed) |
| T-14 | 9.1 | OO | News Run now took minutes and ended with 4 problems; 2 were unreadable; one said "Please limit requests to one every 5 seconds" after a single click | Bug | Medium | News, UI-Partner |
| T-15 | EN-002 | AL | Uploads: show the last report uploaded and the prior published period | Enhancement | Medium | UI-Admin |

Noted, no build work: step 9.3 (OO) found no adverse media for Dynamic or Stride and guessed there is none
online. That is the expected result for a quiet company. Confirm it once against the fixture source, then answer
on the sheet.

## 3. What the code says

Read on `main` at 7e4842f. These are leads for the owning agent, not confirmed root causes.

**Page links and outlines (T-01 to T-04).** A value read from a cell is stored with its page and a bbox
(`worker/extract/provenance.py`, `Recorder.read`). A derived value gets "the page of its first input" and
`bbox: None` (`Recorder.derived`). A template constant gets page 1 and no bbox (`Recorder.const`). So every derived
or constant value links to a page with no outline, and that page can be the wrong section when the first input
listed is not the one a reviewer would call the source. The current-period Roll-forward row is assembled from
derived values, which fits both T-03 and the Finloc case in T-04. For a table row the UI lists one link per page
found under the row pointer (`web/src/review/lib/provenance.ts`, `provenance()`), so a single stray derived field
adds a wrong page to the whole row.

**"No value present" on a card (T-02).** The card outlines only fields that have a bbox on the finding's page
(`findingBoxes`). A finding whose fields are derived, or whose page differs from its fields' pages, shows a bare
page. Whether the card's "no value" text comes from the rule's `report_value` being null or from the missing
outline needs one failing example from each of the three deals Osahon named.

**Roll-forward headers (T-05).** The table has 12 fixed columns in `ExtractedValues.tsx`. Five are marked
`optional` (New funded, Charge-off, Ineligible buyback, Upward adjustment, Balance adjustment). An optional column is hidden only when no row has a value in it (`RowTable`, line 78). Diane still saw
Charge-off and Upward adjustment on deals without the concept, so some row carries a value there: an engine
writing zero for a column the layout does not print, or an earlier month carried from a previous publication. Each of the four MOVE Trust engines maps its own column names onto these shared keys, so "values not
lined up with the headers" may also be a label problem: the shared header is not what that SetRep prints.

**Duplicates (T-07).** The Contracts section lists Opening, Closing, Change, Change %, Prior closing contracts and
Prior closing balance. Prior closing balance is a balance, not a contract count, and Roll-forward already carries
closing balance and contract count per month.

**Viewer size (T-10).** The page viewer is a `Dialog size="lg"` with the page in a box capped at `70vh`
(`.rv-viewer__scroll`). The finding-card crop is 170 px tall. No full-screen or resize control exists.

**Note to partners (T-11).** `publish_note_templates` is stored and edited in System settings
(`web/src/admin/SystemSettingsPage.tsx`, `settings.ts`). Nothing in `web/src/review/` reads it: the Publish dialog
starts from the saved draft or an empty string (`Dialogs.tsx`). The templates exist and are never offered.

**Correct a value (T-12).** The dialog is a search field over every extracted number, by name or page
(`Corrections.tsx`). The Review page already has per-value Edit controls in Extracted values; the Reports library
correction flow does not reuse that view.

**Managers (T-13).** `seed/partners.json` has one investor partner and one manager partner. `seed/programs.json`
shares both programs with both. Investor and manager portals therefore show identical portfolios, and the two
manager users (K. Novak, L. Haddad) belong to the same partner. Nothing in the seed demonstrates partner
isolation by content.

**News run (T-14).** GDELT spacing is 10 s per request, with two queries per company per language
(`news/sources/gdelt.py`), so a single-company run takes minutes by design. GDELT's rate-limit notice arrives as
plain text; `parse()` raises it as a generic `SourceError` carrying GDELT's own sentence, which is the message
Osahon read. That error has no HTTP status (`SourceError(message, status=None)` in `sources/net.py`), and the retry and the
"skip GDELT for the rest of the run" logic both test for status 429, so neither fires for a notice sent as text. All testers share one server and one outbound address, and the limiter is per
process, so runs started by two testers can collide. The profile page prints the raw first error
(`CompanyProfilePage.tsx`, line 133).

## 4. Workstreams

Ordered by the daily merge order: Design, API, Rules, Extraction, UIs, QA. Sizes are relative (S under a day of
agent work, M one to two, L more).

### W1. Source links a reviewer can trust (T-01, T-02, T-03, T-04). Extraction first, then Rules, then UI-Review. Size M.

1. QA reproduces each case and files it on the Bugs tab with deal, period, value and page: TLFC Leases, Dynamic
   Capital, the TLFC covenant check, Finloc Roll-forward.
2. Extraction and Rules build the checks in section 8 (V-01 to V-05) before any fix, and run them over all sample
   SetReps. They fail today; that is the point. The failure list is the real scope of W1, and it will be longer
   than the four cases testers found.
3. Extraction changes `derived()` to take an explicit primary input (the cell a reviewer would check) and carry
   that cell's page and bbox. Constants stop pointing at page 1: they carry no page and the UI says "template value".
4. Rules checks that each finding's `page` is the page of the field holding the report value, not the first field.
5. UI-Review: a row link lists only pages of read cells; a derived cell says "computed from" and links to its
   inputs; a card with no bbox on its page says "Value is on this page, not outlined" instead of looking empty.

Done when: V-01 to V-05 pass on all sample PDFs with no value excused by name, R23 raises nothing on a fresh
upload of each sample, and the e2e check V-10 opens the four reproduced cases on the right page with the value outlined. Contract impact: `Source` may gain an optional `derived_from` list. Lead decides before step 3.

### W2. Extracted values that read like the SetRep (T-05, T-07, T-09). UI-Review, with Extraction input. Size M.

1. Confirm T-05 first. If any value sits under a header for a different quantity, it is a High bug and jumps the queue.
2. A column shows only when the deal's template prints it. Drive this from the extraction (a column with no
   source on any row is hidden), not from zero-versus-null.
3. Contracts section: keep counts only. Show Opening, Closing, Change, Change %. Drop Prior closing contracts when
   it equals Opening, and say so in one line ("Opening equals the prior month's closing"); show both when they
   differ, because that difference is what R11 exists to catch. Move Prior closing balance to Balances.
4. Covenants: remove Utilization from the covenant table. It stays under Balances > Facility.

Done when: V-06 and V-07 pass on all sample PDFs, and Diane and Adrian re-run step 3.2 on Finloc and one
F-PIL 2.0 deal and close their notes.

### W3. A bigger page view (T-10). UI-Review, small Design change. Size S.

Viewer opens at near full window (a new `xl` or full-screen Dialog size from Design), page box fills the
remaining height, and a "Open in new tab" link gives the raw page image. Finding-card crop grows from 170 px to
about 260 px. Keep the existing zoom steps and keyboard shortcuts.

Done when: a component test asserts the viewer's page box fills the dialog height at 1440 x 900 and 1920 x 1080,
and Jeff closes his note. This one is judged by eye; no data check applies.

### W4. Note to partners offered, not blank (T-11). UI-Review. Size S.

The Publish dialog reads `publish_note_templates` and offers the matching template (first publish, correction,
re-issue) as a "Use template" control that fills the field. Do not prefill silently: a reviewer who skims would
send boilerplate. The field label says the note is optional and written by the reviewer. If no template is set,
link TAO Admins to System settings.

Done when: V-08 passes (the text sent on approve equals what the reviewer saw in the field; no template text is
sent unless the reviewer pressed Use template).

### W5. Correct a value on the page (T-12). UI-Review. Size M.

Reports library > Correct a value opens the published report's Extracted values with an Edit control on each
number, the same component the Review page uses. Picked values collect in the existing correction summary with
reason and note. Keep the search field as a filter above the sections.

Done when: a test corrects the same value through the page and through the search field and gets the same
correction request (pointer, old value, new value), and step 10b of the e2e suite still passes unchanged.

### W6. News run that explains itself (T-14). News, then UI-Partner. Size S to M.

1. News: treat GDELT's plain-text rate notice as a 429 so retry and skip apply. Make the limiter hold across
   concurrent runs on one host (one run at a time is already the rule; confirm Run now for a single company
   queues behind a running run instead of starting beside it).
2. News: every run error gets a `code` from a short list (rate_limited, source_down, page_unreadable,
   check_unavailable, no_credentials) beside the raw message. Contract change, Lead.
3. UI-Partner: the result line prints one plain sentence per code and folds raw messages under "Details".
   While a run is going it says roughly how long it takes and why (free sources ask for slow requests).

Done when: V-09 passes, and a run on the server that hits the GDELT limit ends with one coded, readable line.

### W7. Uploads shows where each deal stands (T-15). UI-Admin. Size S.

On Upload report, after the deal is picked: "Last published: July 2026, on 2026-08-21. Last upload: August 2026,
needs review." The period field defaults to the month after the last published one. Check whether the upload
list and `/published` already give this; if a field is missing, file it under UI-Admin in `docs/requests.md`.

Done when: a test built on the real reference deals shows the last published period and the suggested next
period for a deal with publications, and "Nothing published yet" for one without.

### W8. Was held for a decision (T-06, T-08, T-13). Answered; see section 5.

## 5. Decisions

Decisions 1 to 3 were answered by the testers on 2026-11-27. Their words are quoted; the reading and the cost are
the Lead's. Two points still need Matt, marked "Open".

1. **Custom headers per deal (T-06, EN-003). Answered: per-template labels, editable without a developer.**
   Testers: "Each deal should have its own template, as SETTREPs are customized to reflect the terms and reporting
   requirements of the governing agreements. As such, per-template labels should be sufficient, provided they can
   be updated without developer involvement."
   What this changes: the v2 recommendation was labels in the template files, which only a developer can edit.
   The condition rules that out. Labels become master data, keyed by deal: each deal starts from its template's
   printed column names and a TAO Admin can change them on a settings screen. That is most of the "larger option"
   v2 argued against (a table, routes, a screen, a history of changes), scoped to labels only: no renaming
   inside the review screen, and one set of labels per deal for every reader.
   Also new: "each deal should have its own template". Today 12 deals share 6 extraction template files
   (`worker/extract/templates/`), and `seed/deals.json` names two template ids. Labels per deal answer the
   display half of that sentence. Parsing rules per deal are a separate, larger job and are not in this plan.
   Cost: contract (a `labels` map per deal, a `GET`/`PUT` route), API, a settings screen (UI-Admin), UI-Review
   and UI-Partner read the labels, one audit-log entry per change. Size M to L.
   **Open (Matt):** confirm the reading "labels per deal, edited by TAO Admin, parsing unchanged", and whether
   partners see the same labels as TAO.

   **Decided by Matt, 2026-11-30: build it as read** (labels per deal, edited by TAO Admin, parsing unchanged).
   Partners see the same labels as TAO: assumed by the Lead, since one deal with two names is what the testers
   wanted to avoid; say so if not. Contract: `contracts/labels.json` (103 keys, with the per-layout names),
   `GET`/`PUT /master/deals/{deal_slug}/labels`, `PublishedDeal.labels`, migration 017.

2. **Interest and Prepayment Penalties (T-08). Answered: show them, separately from the principal columns.**
   Testers: "The suggested approach of showing them separately within the Roll-forward makes sense. The main
   objective is to ensure the information is complete and consistent with the SETTREP. Presumably, the
   Roll-forward would only be visible to administration users."
   Build: the Roll-forward table gets a second, visually separate column group, "Income (not part of the
   balance)", holding Interest and Prepayment penalties. The principal identity R05 checks is unchanged and the
   income group is not summed into Closing. Interest is already extracted. Prepayment penalties is not in
   `contracts/extraction.schema.json`: contract change (Lead), then Extraction for every template that prints
   it, then UI-Review.
   The presumption is not true today: the partner deal page prints the monthly balance table from the same
   `period_history` rows (`web/src/portfolio/DealPage.tsx`, PeriodTable).
   **Open (Matt):** should the income group show to partners too, or stay on the TAO review screen only? Until
   answered, build it for the review screen only.

   **Decided by Matt, 2026-11-30: partners see the income group too.** Contract (same day): `tranche_balance` and
   each `period_history` row gain optional `interest_collections`, `prepayment_penalties` and `other_interest`.
   `interest` is unchanged. Found while writing the contract: on MOVE Trust layouts `interest` already holds
   interest collections plus prepayment penalties (the effective-yield numerator, corrected 2026-10-09), so the
   penalties were inside the Interest figure, not missing. Months published before this change carry only
   `interest`; the screens say so and do not split them.

3. **What a manager sees (T-13). Answered: not a bug.**
   Testers: "The example being considered is based on the information BOAT, as the Manager, has access to today.
   If originators (e.g., Essex) were given access to the portal in the future, their access would be limited to
   their respective deals rather than all deals within the program or funding facility."
   The Manager portal showing every deal in its programs is correct for BOAT. T-13 closes with no code change,
   and the v2 proposal to share only one program with the Manager in the seed is dropped.
   Recorded for later, not built: an originator role would need deal-level filtering. Today
   `api/app/main.py: partner_filter` filters by program share. That is a contract and API change when the
   client asks for originator access.

4. **How severe a failed source link is (rule R23).** Decided by Matt, 2026-11-27: Review. Built in wave 1.

## 6. Order of work

**Wave 1: built, merged on `integration/wave-f`, not on `main`.** W1, W3, W4, W6, W7 and rule R23. Results are
in `docs/progress.md` (2026-11-27). Over 48 sample PDFs the checks went from 820 failed and 13,892 not verifiable
source links to 0 and 0, with the deal values unchanged. Run in a browser against the real stack on 2026-11-27:
TLFC (Leases) and Finloc July reports extracted with every link verified, covenant links open page 17 with the
test line outlined, the Finloc roll-forward no longer links to pages 6 and 7, Use template fills the note, the
upload page shows the last published period. Still owed for wave 1: QA's e2e checks (V-10) and new screenshots.

Found in that browser run and carried into wave 2:

- News: GDELT still refuses most requests, so a run reads as "asked us to slow down" and finds nothing. The
  message is now right; the search is not better. The second half of T-14 (nothing found for Dynamic and Stride)
  stays open and needs a slower GDELT schedule or a paid source.
- News runs list (System settings) repeats the same sentence once per retry. Fold repeats into one line with a
  count.
- Upload report: "Latest upload" means most recently uploaded, which can be an older period, and the suggested
  period can be one already waiting in the queue. Say "Newest period uploaded" and skip periods in the queue.
- Finding cards print the internal field "Page from: majority". Hide it or word it for a reviewer.

**Wave 2, now unblocked:**

1. W2 (extracted values read like the SetRep), with step 2 changed: a column is hidden when no row of the
   deal's history has a non-zero value in it. The v2 rule (hide a column with no source) does not work: the
   extraction writes sourced zeros for Charge-off and Upward adjustment on templates that print one signed
   adjustment column.
2. Decision 2: income group in the Roll-forward (contract, Extraction, UI-Review).
3. W5 (correct a value on the page).
4. Decision 1: labels per deal, editable by TAO Admin (contract, API, UI-Admin, UI-Review, UI-Partner). Starts
   after Matt confirms the reading in section 5. The Roll-forward and Contracts tables in W2 take their column
   names from one place so this lands without a second pass.

Order: 1 and 3 can start now and touch separate files. 2 starts with the contract change. 4 waits on Matt.

Each wave ends with QA: e2e checks for the changed screens, a full run from `down -v`, and updated
`docs/demo.md` screenshots.

## 7. Test coverage still open

Ten checklist steps have no tester: 2.1 (upload a new PDF and watch it extract), 2.3 (analyst sees no action
buttons), 7.1 and 7.2 (master data and covenant versions), 10.1, 10.3, 10.4 (users, notifications, profile),
11.1 and 11.2 (audit log, system settings), 12.1 (log an item). Section 9 (news) was tested by Osahon alone and
8.6 (View as partner) by Diane alone.

Step 2.1 matters most. Nobody uploaded a fresh SetRep, so every finding above comes from reports already on the
server. The sheet says testers need their own files from Adrian; that hand-off looks like the blocker.

Before the retest round:

- Adrian gives each tester a set of SetRep PDFs.
- Testers move their notes from "Issues found" to the Bugs tab, one row each, with steps. The register in
  section 2 can seed those rows.
- Assign the ten untested steps by name. Role checks (2.3, 10.1) need one tester acting as analyst.
- TAO fills Status and TAO response on the sheet as each workstream lands.

## 8. Checks that prove each fix

The app re-checks every number (rules R01 to R21). Nothing re-checks where a number came from. A source link is
believed because the extraction wrote it. This section adds that proof, so a wrong link is caught by the system
on every upload and not by a tester.

State today: `contracts/rules.yaml` lists R22 "Provenance and second-pass agreement" (phase 3, a note, a sample
of 12 values) with `fn: provenance_sampled`. No Python file implements that function. `rules/engine.py` picks a
finding's page through a silent fallback chain (`page_of`, `resolve_source_page`): the leaf's own page, then the
page most leaves under the pointer sit on, then the page of the section heading, then a fixed page number from
`rules.yaml` that was written for the F-PIL layout. A finding can therefore name a page nothing was read from,
and nothing records that it did.

### The core check: read the page back

Every read value stores a page, a box and the value. Open that page, read the text inside that box, parse it
with the extraction's own parser, compare it with the stored value. A match proves the link lands on that
number. A mismatch means the link is wrong, whatever the cause: wrong page, wrong box, or a box on the
neighbouring cell.

### The checks

| Id | Proves | How | Covers |
| --- | --- | --- | --- |
| V-01 | A link lands on its value | Read-back, as above, for every read value (not a sample) | T-01, T-03, T-04 |
| V-02 | A value sits in the right section | Each section declares the pages it may come from (`source_page_key` in the templates); a read value on any other page fails | T-04 |
| V-03 | A derived value has a real source | It names a primary input; that input passes V-01; the formula recomputes to the stored value from its inputs | T-03, T-04 |
| V-04 | A finding names a page that was read | The finding's page is the page of one of its own fields. Each step of the fallback chain is recorded on the finding; a page that comes from the fixed hint fails | T-01 |
| V-05 | A card can show what it reports | A finding with a report value has at least one field with a box on its page | T-02 |
| V-06 | A cell sits under the right header | Read the header text printed above the cell's box on the PDF; compare it with the header the template expects for that field | T-05 |
| V-07 | No column for a concept the deal lacks | A roll-forward column appears only if a cell in it has a source in this report or in the publication it was carried from | T-05 |
| V-08 | The note sent is the note seen | The approve request's `note_to_partners` equals the field's text; template text is sent only after Use template | T-11 |
| V-09 | A rate limit is handled, not printed | Feed the worker GDELT's plain-text notice with HTTP 200: it retries once, skips GDELT after three in a row, and records one error with code `rate_limited` | T-14 |
| V-10 | The reported cases stay fixed | e2e: open each case testers reported, click the link, assert the page number and that the outlined region holds the expected figure | T-01 to T-04 |

### Where they run

1. **On every upload: new rule R23 "Source links verified"** (V-01 to V-05; V-06 once W2 lands). It runs in the
   worker after extraction, with the PDF open. Its finding lists each failing value with its pointer, stored page
   and what was read back. This is the layer that protects a SetRep layout nobody has tested. R22 stays as
   specified, or is retired in favour of R23; the Lead decides when R23 enters the contract.
2. **In the unit tests** (`worker/extract/tests`, `rules/tests`): the same checks over every sample PDF. A failure
   breaks the build. No allow-list of excused values: a value that cannot be verified is fixed or reported.
3. **In the e2e suite** (V-10), and component or API tests for V-08 and V-09.

The review header shows one line from R23: "Source links: n of n verified", or the count that failed with a
link to the finding. A reviewer sees the state of the links before opening any of them.

### Limits

- Read-back needs the PDF's text layer. A value from a scanned page has nothing to read back. It is reported as
  "not verifiable", counted separately, and never shown as verified.
- R23 proves a link points at the stored value. It does not prove the stored value is the right one to have
  read; that stays with R05 to R18.
- Template constants have no page. After W1 they carry none and are counted as "template value", outside the
  verified total.
- Cost: one more pass over pages already parsed. Measure it on the largest sample before it goes on the server.
