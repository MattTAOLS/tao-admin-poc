# TAO Admin POC: tester feedback build strategy (v1)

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
2. Extraction adds a provenance audit test over all sample SetReps: every leaf under `period_history`,
   `tranche_balance`, `contracts` and `covenants` either has a bbox on a page that belongs to its section's
   `source_page_key`, or is declared derived with a named primary input. The test fails today; that is the point.
3. Extraction changes `derived()` to take an explicit primary input (the cell a reviewer would check) and carry
   that cell's page and bbox. Constants stop pointing at page 1: they carry no page and the UI says "template value".
4. Rules checks that each finding's `page` is the page of the field holding the report value, not the first field.
5. UI-Review: a row link lists only pages of read cells; a derived cell says "computed from" and links to its
   inputs; a card with no bbox on its page says "Value is on this page, not outlined" instead of looking empty.

Done when: the audit test passes on all sample PDFs, and the four reproduced cases open on the right page with
the value outlined. Contract impact: `Source` may gain an optional `derived_from` list. Lead decides before step 3.

### W2. Extracted values that read like the SetRep (T-05, T-07, T-09). UI-Review, with Extraction input. Size M.

1. Confirm T-05 first. If any value sits under a header for a different quantity, it is a High bug and jumps the queue.
2. A column shows only when the deal's template prints it. Drive this from the extraction (a column with no
   source on any row is hidden), not from zero-versus-null.
3. Contracts section: keep counts only. Show Opening, Closing, Change, Change %. Drop Prior closing contracts when
   it equals Opening, and say so in one line ("Opening equals the prior month's closing"); show both when they
   differ, because that difference is what R11 exists to catch. Move Prior closing balance to Balances.
4. Covenants: remove Utilization from the covenant table. It stays under Balances > Facility.

Done when: Diane and Adrian re-run step 3.2 on Finloc and one F-PIL 2.0 deal and close their notes.

### W3. A bigger page view (T-10). UI-Review, small Design change. Size S.

Viewer opens at near full window (a new `xl` or full-screen Dialog size from Design), page box fills the
remaining height, and a "Open in new tab" link gives the raw page image. Finding-card crop grows from 170 px to
about 260 px. Keep the existing zoom steps and keyboard shortcuts.

### W4. Note to partners offered, not blank (T-11). UI-Review. Size S.

The Publish dialog reads `publish_note_templates` and offers the matching template (first publish, correction,
re-issue) as a "Use template" control that fills the field. Do not prefill silently: a reviewer who skims would
send boilerplate. The field label says the note is optional and written by the reviewer. If no template is set,
link TAO Admins to System settings.

### W5. Correct a value on the page (T-12). UI-Review. Size M.

Reports library > Correct a value opens the published report's Extracted values with an Edit control on each
number, the same component the Review page uses. Picked values collect in the existing correction summary with
reason and note. Keep the search field as a filter above the sections.

### W6. News run that explains itself (T-14). News, then UI-Partner. Size S to M.

1. News: treat GDELT's plain-text rate notice as a 429 so retry and skip apply. Make the limiter hold across
   concurrent runs on one host (one run at a time is already the rule; confirm Run now for a single company
   queues behind a running run instead of starting beside it).
2. News: every run error gets a `code` from a short list (rate_limited, source_down, page_unreadable,
   check_unavailable, no_credentials) beside the raw message. Contract change, Lead.
3. UI-Partner: the result line prints one plain sentence per code and folds raw messages under "Details".
   While a run is going it says roughly how long it takes and why (free sources ask for slow requests).

### W7. Uploads shows where each deal stands (T-15). UI-Admin. Size S.

On Upload report, after the deal is picked: "Last published: July 2026, on 2026-08-21. Last upload: August 2026,
needs review." The period field defaults to the month after the last published one. Check whether the upload
list and `/published` already give this; if a field is missing, file it under UI-Admin in `docs/requests.md`.

### W8. Held for a decision (T-06, T-08, T-13). See section 5.

## 5. Decisions needed from Matt

1. **Custom headers per deal (T-06, EN-003).** Recommendation: do not build free-text renaming. Build per-template
   labels instead: each extraction template names its columns the way that SetRep prints them, and the UI shows
   those. That answers Diane's reason (labels that match the deal's legal terms, no irrelevant columns) with no
   new admin screen, no audit trail for label edits, and no risk of two reviewers reading different names for one
   field. Cost: a `labels` block in five template files and a small contract addition. Free-text renaming is the
   larger option: a master-data table, a reason and history per change, API routes, a settings screen.
2. **Interest and Prepayment Penalties in Roll-forward (T-08).** Recommendation: no. They are income lines; the
   roll-forward is the principal identity R05 checks (opening less principal, prepayments, losses, plus
   adjustments, equals closing). Adding income columns invites reading them as part of that sum. Interest already shows in
   Balances under the tranche balance. Prepayment penalties is not in `contracts/extraction.schema.json` today,
   so showing it anywhere is a contract and Extraction change, not a UI one. Adrian or Diane should confirm this matches how they read a SetRep.
3. **What a manager sees (T-13).** The comment is ambiguous: it may mean the two manager users see the same
   thing (correct, they are one company) or that Investor and Manager portals look identical (true today, by
   seed). Recommendation: ask Diane which, and either way change the seed so the Manager partner is shared on
   one program only. The demo then shows partner filtering by content. Cost: `seed/programs.json`, plus e2e
   facts in step 6 and 12e that assume both programs are shared with both partners.

W2 and W1 do not wait on these. T-06 changes what W2 step 2 builds, so settle it first if possible.

## 6. Order of work

Wave 1, no decisions needed: W1 (starts with QA repro and the Extraction audit test), W3, W4, W6, W7.
These touch separate folders and can run in parallel after the Lead lands the two small contract changes
(`Source.derived_from`, run error `code`).

Wave 2, after the section 5 answers: W2, W5, and whichever of T-06 and T-13 is approved.

Each wave ends with QA: new e2e checks for the four W1 cases and the W6 error line, a full run from `down -v`,
and updated `docs/demo.md` screenshots for any changed screen.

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
