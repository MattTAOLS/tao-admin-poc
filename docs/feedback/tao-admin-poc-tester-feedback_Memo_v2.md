# TAO Admin POC: what changed after your testing (draft reply to the testers, v2)

Changes from v1: news is now hidden in this version, and the Review report's roll-forward fits the window.

Draft by the Lead for Matt to edit and send. Item numbers are the ones in
`tao-admin-poc-tester-feedback_Brief_v3.md`, section 2. Status is as of 2026-12-02.

---

Thank you for the test round. Every item you raised is listed below with what was done. One item is switched off for this version and one is not
explained; both are marked so.

## Fixed

**Page links that pointed at the wrong page or outlined nothing (T-01, T-02, T-03, T-04).** The extraction now reads
every linked value back from the page it points to and counts the result. Over the 48 sample reports the count went
from 820 failed links and 13,892 that could not be checked to 0 and 0, with no extracted value changed. The Review
report shows the count in one line ("Source links: 1,043 of 1,043 verified" on TLFC (Leases) July). If a link ever
fails, a new check (R23, review level) lists the value, the page and what was read there.

**Roll-forward headers (T-05).** No value was under the wrong header. The fault was the header name: three MOVE
Trust layouts print one signed adjustment column, which the system stores as two. Those columns now carry the name
the report uses ("Adjustment to portfolio (−)/(+)", "NBV adjustment (−)/(+)", "NPV adjustment"), and a column with no
value in any month is hidden and named in a line under the table.

**Duplicate values (T-07).** Contracts now shows counts only and says "Opening equals the prior month's closing" when
it does. Prior closing balance moved to Balances.

**Utilization column in Covenants (T-09).** Removed.

**PDF view too small (T-10).** A page link opens the page at close to full window size, with zoom, previous and next
page, and the value outlined.

**Note to partners (T-11).** The field stays empty until you press "Use template", which fills in the deal, the
period and the covenant summary. You can edit it before sending. The template text is in System settings.

**Correct a value (T-12).** The pop-up now shows the published report itself, with "Correct…" on each number. The
search box still works and filters the report.

**Uploads (T-15).** After you pick a deal, the page shows the last published period, the newest period uploaded with
its status, and suggests the next collection period.

## Built from your answers

**Names per deal (T-06, EN-003).** A TAO Admin can rename any row or column of a deal's tables: Partners, the
program, "Labels" on the deal's row. 103 names in eight groups, up to 60 characters each, with a reason; each change
is in the audit log. The name shows on the Review report and in the partner portals for that deal only. Values and
checks are not affected. Not built: a separate extraction template per deal. Today 12 deals share 6 report layouts.

**Interest and prepayment penalties (T-08).** The roll-forward has a second column group, "Income (not part of the
balance)", with interest collections, prepayment penalties and other interest as each report prints them. They are
not added into the closing balance. A new check (R24, review level) confirms the parts add up to the Interest
figure. Partners see the same group on the deal page; Matt decided that on 2026-11-30.

**What a manager sees (T-13).** No change, as you confirmed: BOAT as Manager sees every deal in its programs. Access
for an originator limited to its own deals is recorded for later and is not built.

## Not in this version

**News and adverse media (T-14).** Switched off and hidden. The run messages were fixed, but the search itself was
not good enough to show: the free source (GDELT) refused about four requests in five in our measurement on
2026-12-01, whatever the pause between requests. When it did answer, it had no article for Stride in 90 days, and 26
for Dynamic of which none named the company in the title. No screen now shows news, adverse media, news sources or
news runs, for TAO or for partners. Companies, the company profile, notes and following a company are unchanged.
Bringing news back is one server setting once a reliable (paid) source is chosen.

## Not explained

**One API crash, cause not found.** During our own test runs the server process stopped once in six full runs. We
could not reproduce it under load. The server now restarts by itself (12 seconds on the test stack, 37 on the
production configuration) and records what it was doing, so the next occurrence can be diagnosed.

## Two things you may notice

- On the Review report, the roll-forward of a report with many columns (TLFC LP, Finloc) was about 1,810 px wide in
  a 1,110 px space. It now fits the window on every sample deal. In those tables the Edit and Correct controls are a
  small pencil that appears when you point at a row, and the row's Comment button is a speech-bubble mark.
- The partner deal page shows whole dollars. A value of $0.01 on the Review report reads $0 there.

## How it was checked

Every change has an automated check. The end-to-end run from a fresh database passed on 2026-12-02 (43 steps;
the 8 news steps are skipped while news is off). The accessibility score was 100 on the four main pages on
2026-12-01, before the news and width changes.
