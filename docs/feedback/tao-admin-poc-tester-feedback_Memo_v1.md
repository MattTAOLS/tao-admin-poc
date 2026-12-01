# TAO Admin POC: what changed after your testing (draft reply to the testers)

Draft by the Lead for Matt to edit and send. Item numbers are the ones in
`tao-admin-poc-tester-feedback_Brief_v3.md`, section 2. Status is as of 2026-12-01.

---

Thank you for the test round. Every item you raised is listed below with what was done. Two items are not solved and
are marked so.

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

## Not solved

**News finds nothing for some companies (T-14, second half).** The messages are fixed: a run now says in plain words
what went wrong and folds repeats into one line. The search is not fixed. The free source (GDELT) refused about four
requests in five in our measurement on 2026-12-01, whatever the pause between requests. When it did answer, it had no
article for Stride in 90 days, and 26 for Dynamic of which none named the company in the title. Requests are now
paced and a full run can take up to 75 minutes. Reliable results need a paid news source. That decision is open.

**One API crash, cause not found.** During our own test runs the server process stopped once in six full runs. We
could not reproduce it under load. The server now restarts by itself (12 seconds on the test stack, 37 on the
production configuration) and records what it was doing, so the next occurrence can be diagnosed.

## Two things you may notice

- On reports with many columns (TLFC LP, Finloc) the Review report's roll-forward is wider than the window. It
  scrolls sideways with the Period column held in place.
- The partner deal page shows whole dollars. A value of $0.01 on the Review report reads $0 there.

## How it was checked

Every change has an automated check. The end-to-end run (50 steps from a fresh database, including the items above)
passed on 2026-12-01, and the accessibility score is 100 on the four main pages.
