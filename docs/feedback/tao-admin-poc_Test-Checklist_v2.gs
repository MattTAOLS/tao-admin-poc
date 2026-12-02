// TAO Admin POC: adds the tab "v2 test checklist" to the tester feedback Google Sheet.
// It lists only what changed since the first test round. Nothing else in the sheet is touched.
//
// How to run (once): open the Google Sheet, Extensions > Apps Script, paste this whole file over what is there,
// Save, choose addV2Checklist in the function list, Run, and allow access when asked.
// If a tab with that name already exists the script stops and changes nothing.
function addV2Checklist() {
  const NAME = 'v2 test checklist';
  const ss = SpreadsheetApp.getActive();
  const ui = SpreadsheetApp.getUi();
  if (ss.getSheetByName(NAME)) { ui.alert('A tab named "' + NAME + '" already exists. Nothing was changed.'); return; }

  // Tester names: the tick-box columns of the first checklist, as they are today (so anyone added since is included).
  let testers = ['Matt', 'Adrian', 'Parth', 'Diane', 'Jeff'];
  const v1 = ss.getSheetByName('Test checklist');
  if (v1) {
    const head = v1.getRange(5, 1, 1, v1.getLastColumn()).getDisplayValues()[0];
    const end = head.indexOf('Tested by (count)');
    if (end > 5) { const names = head.slice(5, end).filter(String); if (names.length) testers = names; }
  }
  const T = testers.length, FIRST = 6, firstBox = 6, countCol = 6 + T, issuesCol = 7 + T, bugCol = 8 + T, lastCol = bugCol;

  // [#, Role to use, Where, What to do, What should happen]; a one-item row is a section heading.
  const APP = 'http://cal-lab101';
  const rows = [
    ['1. Front page (new)'],
    ['1.1', 'Any', 'Browser: ' + APP, 'Open the app in a new browser window.', 'A front page shows first: the TAO teardrop and "A TAO Solutions product" top left, a moving portal in the middle, "TAO Admin" and a "Continue with Google" button. A line under the button says Google sign-in is not switched on yet.'],
    ['1.2', 'Any', 'Front page', 'Press Continue with Google.', 'The app opens straight away. Google does not ask for anything and there is no password. The role card in the sidebar works as before. Opening the app in another tab goes straight in.'],
    ['1.3', 'Any', 'Sidebar user card (bottom left)', 'Open the card, scroll to the bottom of the menu and press Sign out.', 'The front page comes back. Press the button to go in again.'],

    ['2. Page links on the Review report (fixed)'],
    ['2.1', 'TAO Analyst (J. Moreau)', 'Uploads > Upload report', 'Upload a Dynamic Capital month that has not been uploaded yet. Use this report for the steps below: values read before the update keep their old links.', 'Under the Deal box the page says where the deal stands: last published period, newest period uploaded with its status, and a suggested collection period. The upload reaches Needs review as before.'],
    ['2.2', 'TAO Admin (A. Patel)', 'Approval queue > that report > top of the page', 'Find the line that starts "Source links".', 'It reads "Source links: N of N verified" with a green Verified mark. If any link failed it says how many and links to a finding that lists them.'],
    ['2.3', 'TAO Admin', 'Review report > Extracted values', 'Click several p. N links in Balances, Roll-forward by month, Aging and Covenants. Check each against the PDF.', 'Each link opens the page the value is on, with the value or its row outlined. In the first round some links opened the wrong page or outlined nothing.'],
    ['2.4', 'TAO Admin', 'Review report > a finding card', 'Open the page picture on a finding and compare it with the finding text.', 'The page shown is the page the value came from. A card no longer says no value is present while showing a page that has it.'],
    ['2.5', 'TAO Admin', 'Review report > any p. N link', 'Open a page and try Fit, 100%, 200%, 400%, Zoom to value, Previous page, Next page. Close with Close or Esc.', 'The page opens at close to the full window size and stays inside the window. The controls work. In the first round the window was very small.'],

    ['3. Extracted values (changed)'],
    ['3.1', 'TAO Admin', 'Review report > Extracted values > Roll-forward by month', 'Read the column headers and compare them with the SETTREP.', 'The adjustment columns carry the name the report uses (for example "Adjustment to portfolio (-)" or "NBV adjustment (-)"). A column with no value in any month is hidden and named in a line under the table.'],
    ['3.2', 'TAO Admin', 'Roll-forward by month', 'Look at the table width on a deal with many columns (TLFC LP or Finloc if available, otherwise your Dynamic report).', 'The whole table fits the window with no sideways scroll. Numbers are slightly smaller than elsewhere on the page.'],
    ['3.3', 'TAO Admin', 'Roll-forward by month', 'Find the group "Income (not part of the balance)". Compare with the Summary of Tranche Balance page of the SETTREP.', 'Interest collections and Prepayment penalties (and Other interest where the report prints it) are shown as printed, in their own group after the balance columns. They are not added into Closing.'],
    ['3.4', 'TAO Admin', 'Extracted values > Contracts, Balances, Covenants', 'Look for the items raised in the first round.', 'Contracts shows counts only and says "Opening equals the prior month\'s closing" when it does. Prior closing balance is under Balances. The Covenants table has no Utilization column.'],
    ['3.5', 'TAO Admin', 'Roll-forward by month (report in Needs review)', 'Point at a row: a small pencil appears beside each number. Click one, change the value, give a reason and save. Then click Revert on that value.', 'The rules re-run after the edit and the value shows an Edited mark with the original under it. Revert puts the original back. The speech-bubble mark at the end of the row opens comments.'],

    ['4. Publishing and corrections (changed)'],
    ['4.1', 'TAO Admin', 'Review report > Publish to partner...', 'Look at Note to partners, then press Use template.', 'The note is empty until you press Use template. The template fills in the deal, the period and the covenant summary, and you can edit it before publishing.'],
    ['4.2', 'TAO Admin', 'Reports library > Correct a value on a published report', 'Find a number in the report shown in the pop-up and press Correct... beside it. Also try the search box.', 'The pop-up shows the published report itself with Correct... on each number. The search box narrows the report. Picking a number asks for the new value, a reason and a note.'],

    ['5. Names per deal (new)'],
    ['5.1', 'TAO Admin', 'Partners > Investor > MOVE Trust > Labels on a deal\'s row', 'In Find a name type "Opening". Give one name a new wording, add a reason and press Save.', 'The pop-up lists the names of the deal\'s rows and columns in groups. After saving, the row shows "Own name". Names longer than 40 characters show a count; 60 is the limit.'],
    ['5.2', 'TAO Admin, then Investor Viewer (D. Alvarez)', 'Review report of that deal, then Investor portal > the same deal', 'Look for the name you changed.', 'Both pages use your name for that deal. Another deal in the same program keeps the standard name. Values and checks do not change.'],
    ['5.3', 'TAO Analyst', 'Partners > Investor > MOVE Trust > Labels', 'Open the same pop-up.', 'The list is read only. There is no Save button.'],
    ['5.4', 'TAO Admin', 'Labels, then Audit log > Platform', 'Press Reset on the name you changed, add a reason and save. Then open the Audit log.', 'The standard name is back on both pages. The Audit log has an entry for each change with the old name, the new name and the reason.'],

    ['6. Partner deal page (changed)'],
    ['6.1', 'Investor Viewer (D. Alvarez)', 'Portfolio Executive Summary > MOVE Trust > a deal published after the update', 'Read Balances and scroll the Balance history table.', 'Under Interest collected, Balances lists the parts marked "as printed:". Balance history has the "Income (not part of the balance)" group, fits the window, and its header stays in view when you scroll the page.'],

    ['7. News (hidden in this version)'],
    ['7.1', 'TAO Admin', 'Companies, a company page, System settings, Help & support', 'Look for anything about news or adverse media.', 'There is none: no news or adverse media columns or filter on Companies, no Latest news or Adverse media sections on a company page, no News sources or news runs in System settings. Companies, notes and following a company still work.'],
    ['7.2', 'Investor Viewer', 'Companies (shown only if TAO has switched company pages on for partners)', 'Look for anything about news or adverse media.', 'There is none.'],

    ['8. Smaller fixes'],
    ['8.1', 'Any named user', 'Profile > notification preferences', 'As soon as the page opens, untick one notification, press Save preferences, then reload the page.', 'The boxes cannot be clicked until they have loaded. Your change is still there after the reload.'],
    ['8.2', 'TAO Admin', 'System settings > validation rules list', 'Look for rules R23 and R24.', 'R23 "Source links verified" and R24 "Income parts add up to interest" are listed, both at Review level.'],
  ];

  const sh = ss.insertSheet(NAME, v1 ? v1.getIndex() : 0);
  const INDIGO = '#2a255f', BAND = '#dcd9ef', GREY = '#808080';

  sh.getRange(1, 1).setValue('TAO Admin POC test checklist, version 2: what changed').setFontSize(14).setFontWeight('bold').setFontColor(INDIGO);
  sh.getRange(2, 1, 1, lastCol).merge().setWrap(true).setValue(
    'Test only the steps below: they cover what changed since the first round. Tick your name when you have tested a step. ' +
    'Note anything wrong in Issues found, and log it on the Bugs tab. The numbers in "What should happen" are examples; yours depend on the report you use.');

  const steps = rows.filter(function (r) { return r.length > 1; }).length;
  const lastRow = FIRST + rows.length - 1;
  const colA1 = function (c) { return sh.getRange(1, c).getA1Notation().replace(/\d+/g, ''); };
  const kc = colA1(countCol);
  sh.getRange(3, 1).setValue('Progress').setFontWeight('bold');
  sh.getRange(3, 2, 1, 3).merge().setFormula('=COUNTIF(' + kc + FIRST + ':' + kc + lastRow + ',">=1")&" of "&COUNT(' + kc + FIRST + ':' + kc + lastRow + ')&" steps tested by at least one person"');
  sh.getRange(3, 5).setValue('Steps ticked by each tester').setHorizontalAlignment('right');
  for (let i = 0; i < T; i++) {
    const c = colA1(firstBox + i);
    sh.getRange(3, firstBox + i).setFormula('=COUNTIF(' + c + FIRST + ':' + c + lastRow + ',TRUE)').setHorizontalAlignment('center');
    sh.getRange(4, firstBox + i).setValue(testers[i]).setFontSize(9).setFontColor(GREY).setHorizontalAlignment('center');
  }

  const header = ['#', 'Role to use', 'Where', 'What to do', 'What should happen'].concat(testers, ['Tested by (count)', 'Issues found', 'Bug ID']);
  sh.getRange(5, 1, 1, lastCol).setValues([header]).setFontWeight('bold').setFontColor('#ffffff').setBackground(INDIGO).setWrap(true).setVerticalAlignment('middle');

  const box = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  rows.forEach(function (r, i) {
    const row = FIRST + i;
    if (r.length === 1) {
      sh.getRange(row, 1, 1, lastCol).merge().setValue(r[0]).setFontWeight('bold').setFontColor(INDIGO).setBackground(BAND);
      return;
    }
    sh.getRange(row, 1, 1, 5).setValues([r]).setWrap(true).setVerticalAlignment('top');
    sh.getRange(row, 1).setNumberFormat('@').setValue(r[0]);
    sh.getRange(row, firstBox, 1, T).setDataValidation(box).setValue(false).setHorizontalAlignment('center').setVerticalAlignment('top');
    sh.getRange(row, countCol).setFormula('=COUNTIF(' + colA1(firstBox) + row + ':' + colA1(firstBox + T - 1) + row + ',TRUE)').setHorizontalAlignment('center').setVerticalAlignment('top');
    sh.getRange(row, issuesCol, 1, 2).setWrap(true).setVerticalAlignment('top');
  });

  sh.getRange(1, 1, lastRow, lastCol).setFontFamily('Arial');
  sh.getRange(5, 1, lastRow - 4, lastCol).setFontSize(10);
  [50, 160, 190, 340, 340].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  for (let i = 0; i < T; i++) sh.setColumnWidth(firstBox + i, 60);
  sh.setColumnWidth(countCol, 75); sh.setColumnWidth(issuesCol, 290); sh.setColumnWidth(bugCol, 75);
  sh.setFrozenRows(5);

  [['5:5', 'Header row'], [kc + FIRST + ':' + kc + lastRow, 'Tested by count formulas']].forEach(function (g) {
    const p = sh.getRange(g[0]).protect(); p.setDescription(g[1]); p.setWarningOnly(true);
  });

  ss.setActiveSheet(sh);
  ui.alert('Done: "' + NAME + '" added with ' + steps + ' steps for ' + T + ' testers.');
}
