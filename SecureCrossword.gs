/** Private answer keys, authoritative scoring, and deadline-gated solutions.
 * Keep Code.gs helpers and the existing email automation/trigger unchanged.
 * Rename ONLY Code.gs doPost to legacyDoPost_ before installing this file.
 * Rename ONLY ScriptResultsEmail.gs getScriptDrawSolution_ to legacyPublicDrawSolution_.
 */
function doPost(e) {
  try {
    var params = e && e.parameter || {};
    var payload = params.payload ? JSON.parse(params.payload) : {};
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid request.');
    if (params.action === 'startAttempt') return json(secureStartAttempt_(payload));
    if (params.action === 'finishAttempt') return json(secureFinishAttempt_(payload));
    if (params.action === 'getReleasedSolution') return json(secureReleasedSolution_(payload));
    return jsonErr('Unknown action.');
  } catch (err) {
    return jsonErr(String(err && err.message || err));
  }
}

function scHeader_(value) { return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''); }
function scTable_(name) {
  var sh = sheet(name);
  if (!sh) throw new Error('Missing ' + name + ' sheet.');
  var values = sh.getDataRange().getValues();
  var columns = Object.create(null);
  (values[0] || []).forEach(function(value, index) {
    var key = scHeader_(value);
    if (key && columns[key] === undefined) columns[key] = index;
  });
  return { sheet: sh, values: values, columns: columns };
}
function scValue_(table, row, key) {
  var index = table.columns[scHeader_(key)];
  if (index === undefined) throw new Error('Missing required column: ' + key);
  return row[index];
}
function scFind_(table, key, value) {
  var matches = [];
  table.values.slice(1).forEach(function(row, index) {
    if (String(scValue_(table, row, key) || '').trim() === value) matches.push({ row: row, number: index + 2 });
  });
  if (matches.length !== 1) throw new Error(matches.length ? 'Duplicate ' + key + '.' : 'Unknown ' + key + '.');
  return matches[0];
}
function scWeekId_(value) {
  var id = String(value || '').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('Invalid weekId.');
  return id;
}
function scDate_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && isFinite(value.getTime())) return value;
  var text = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(text)) {
    text = text.replace('T', ' ');
    if (text.length === 16) text += ':00';
    var local = Utilities.parseDate(text, 'America/Vancouver', 'yyyy-MM-dd HH:mm:ss');
    if (Utilities.formatDate(local, 'America/Vancouver', 'yyyy-MM-dd HH:mm:ss') === text) return local;
  }
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(text)) {
    var date = new Date(text);
    if (isFinite(date.getTime())) return date;
  }
  throw new Error('Missing or invalid schedule timestamp.');
}
function scWeek_(value) {
  var weekId = scWeekId_(value);
  var table = scTable_('Weeks');
  var match = scFind_(table, 'weekId', weekId);
  var open = scDate_(scValue_(table, match.row, 'releaseSendAt'));
  var close = scDate_(scValue_(table, match.row, 'submissionsCloseAt'));
  if (close.getTime() <= open.getTime()) throw new Error('Invalid crossword schedule.');
  var status = String(scValue_(table, match.row, 'status') || '').trim().toUpperCase();
  if (status === 'PAUSED' || status === 'CANCELLED') throw new Error('This crossword is unavailable.');
  return { weekId: weekId, open: open, close: close };
}
function scAssertOpen_(week) {
  var now = Date.now();
  if (now < week.open.getTime()) throw new Error('This crossword has not opened yet.');
  if (now > week.close.getTime()) throw new Error('Submissions for this crossword have closed.');
}
function scPrivatePuzzle_(value) {
  var weekId = scWeekId_(value);
  var table = scTable_('Puzzles');
  var row = scFind_(table, 'weekId', weekId).row;
  var rows = Number(scValue_(table, row, 'rows'));
  var cols = Number(scValue_(table, row, 'cols'));
  var layout;
  try { layout = JSON.parse(String(scValue_(table, row, 'layoutJSON') || '')); }
  catch (err) { throw new Error('Invalid private answer grid.'); }
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || rows > 100 || cols > 100 ||
      !Array.isArray(layout) || layout.length !== rows || !layout.every(function(line) {
        return typeof line === 'string' && line.length === cols && /^[A-Z#]+$/.test(line);
      })) throw new Error('Private answer dimensions or letters are invalid.');
  var solution = String(scValue_(table, row, 'solutionString') || '').trim().toUpperCase();
  if (solution !== layout.join('') || !/[A-Z]/.test(solution)) throw new Error('Private answer key does not match its grid.');
  return { weekId: weekId, title: String(scValue_(table, row, 'title') || weekId), rows: rows, cols: cols,
    layout: layout, solutionString: solution };
}
function scScore_(user, puzzle) {
  if (typeof user !== 'string') throw new Error('Missing submitted grid.');
  var grid = user.trim().toUpperCase();
  if (grid.length !== puzzle.rows * puzzle.cols || !/^[A-Z#]+$/.test(grid)) throw new Error('Complete every square before submitting.');
  var total = 0, correct = 0;
  for (var i = 0; i < grid.length; i++) {
    if ((grid[i] === '#') !== (puzzle.solutionString[i] === '#')) throw new Error('Submitted grid shape does not match this crossword.');
    if (puzzle.solutionString[i] !== '#') { total++; if (grid[i] === puzzle.solutionString[i]) correct++; }
  }
  return { grid: grid, percentCorrect: Math.round(100 * correct / total) };
}
function secureStartAttempt_(p) {
  var week = scWeek_(p.weekId);
  scAssertOpen_(week);
  scPrivatePuzzle_(week.weekId); // Fail before creating a row if the private key is absent/invalid.
  var clean = { weekId: week.weekId };
  ['name', 'studentNumber', 'email', 'lab'].forEach(function(key) {
    var value = String(p[key] || '').trim();
    if (!value || value.length > 200) throw new Error('Please complete all participant fields.');
    if (/^[=+@-]/.test(value)) value = "'" + value;
    clean[key] = value;
  });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) throw new Error('Enter a valid email address.');
  return startAttempt_(clean);
}
function scSavedResult_(table, row) {
  function number(key) {
    var raw = scValue_(table, row, key);
    if (raw === '' || raw === null || raw === undefined || !isFinite(Number(raw))) return null;
    return Number(raw);
  }
  return { ok: true, alreadySubmitted: true, percentCorrect: number('percentCorrect'), elapsedMs: number('elapsedMs'),
    activeMs: number('activeMs'), pausedMs: number('pausedMs') };
}
function secureFinishAttempt_(p) {
  var attemptId = String(p.attemptId || '').trim();
  if (!attemptId || attemptId.length > 100) throw new Error('Invalid attemptId.');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var table = scTable_('Attempts');
    var row = scFind_(table, 'attemptId', attemptId).row;
    var weekId = String(scValue_(table, row, 'weekId') || '').trim();
    if (p.weekId && String(p.weekId).trim() !== weekId) throw new Error('Attempt belongs to another crossword.');
    if (scValue_(table, row, 'finishIso')) return scSavedResult_(table, row);
    scAssertOpen_(scWeek_(weekId));
    var puzzle = scPrivatePuzzle_(weekId);
    var scored = scScore_(p.userGridString, puzzle);
    // Preserve the existing timestamp, pause, receipt and Attempts-writing implementation.
    // The browser cannot choose the week, dimensions, answer key or score passed to it.
    return finishAttempt_({ attemptId: attemptId, weekId: weekId, rows: puzzle.rows, cols: puzzle.cols,
      userGridString: scored.grid, solutionString: puzzle.solutionString, percentCorrect: scored.percentCorrect,
      activeMs: p.activeMs, activeDisplay: p.activeDisplay, pausedMs: p.pausedMs, pausedTotalMs: p.pausedTotalMs });
  } finally { lock.releaseLock(); }
}
function secureReleasedSolution_(p) {
  var week = scWeek_(p.weekId);
  // Finishers at the exact closing timestamp are eligible; reveal strictly afterward.
  if (Date.now() <= week.close.getTime()) throw new Error('The solution is available after submissions close.');
  var puzzle = scPrivatePuzzle_(week.weekId);
  return { ok: true, weekId: week.weekId, rows: puzzle.rows, cols: puzzle.cols, solutionString: puzzle.solutionString };
}
function getScriptDrawSolution_(week) { return scPrivatePuzzle_(week.weekId).solutionString; }
function scEscape_(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function doGet(e) {
  var body, title = 'BMB Crossword solution';
  try {
    var p = e && e.parameter || {};
    if (p.action !== 'solution') throw new Error('Open a solution link from your results email.');
    var released = secureReleasedSolution_(p);
    var puzzle = scPrivatePuzzle_(released.weekId);
    title = puzzle.title + ' — solution';
    var cells = [], n = 0;
    for (var r = 0; r < puzzle.rows; r++) {
      cells.push('<tr>');
      for (var c = 0; c < puzzle.cols; c++) {
        var letter = puzzle.layout[r][c];
        var numbered = letter !== '#' && ((c === 0 || puzzle.layout[r][c - 1] === '#') && c + 1 < puzzle.cols && puzzle.layout[r][c + 1] !== '#' ||
          (r === 0 || puzzle.layout[r - 1][c] === '#') && r + 1 < puzzle.rows && puzzle.layout[r + 1][c] !== '#');
        if (numbered) n++;
        cells.push(letter === '#' ? '<td class="block"></td>' : '<td>' + (numbered ? '<small>' + n + '</small>' : '') + letter + '</td>');
      }
      cells.push('</tr>');
    }
    body = '<h1>' + scEscape_(puzzle.title) + '</h1><p>' + scEscape_(puzzle.weekId) + ' · Solution</p><div class="grid"><table>' + cells.join('') + '</table></div>';
  } catch (err) { body = '<h1>BMB Crossword</h1><p>' + scEscape_(err && err.message || err) + '</p>'; }
  return HtmlService.createHtmlOutput('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
    'body{font-family:Arial,sans-serif;background:#faf8f1;color:#193c34;padding:24px;text-align:center}h1{font-family:Georgia,serif}.grid{overflow:auto}table{border-collapse:collapse;margin:24px auto}td{position:relative;width:34px;min-width:24px;height:34px;border:1px solid #193c34;background:white;font-weight:bold;font-size:20px}td.block{background:#193c34}small{position:absolute;left:2px;top:1px;font-size:9px;font-weight:normal}@media(max-width:600px){body{padding:8px}td{width:24px;height:26px;font-size:16px;min-width:18px}small{font-size:7px}}</style></head><body>' + body + '</body></html>').setTitle(title);
}

/** Run from the editor to validate private keys only. Does not send mail or change campaigns. */
function validatePrivateCrosswordSetup() {
  var table = scTable_('Weeks');
  var checked = [];
  table.values.slice(1).forEach(function(row) {
    var id = String(scValue_(table, row, 'weekId') || '').trim();
    if (!id) return;
    var puzzle = scPrivatePuzzle_(id);
    checked.push(id + ' (' + puzzle.rows + '×' + puzzle.cols + ')');
  });
  console.log('Validated private answer keys: ' + checked.join(', '));
  return checked;
}

// Compatibility with the existing submission receipt helper.
function fetchSolutionString(weekId) { return scPrivatePuzzle_(weekId).solutionString; }
