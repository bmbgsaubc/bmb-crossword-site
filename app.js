// ===== Helpers =====
const S = (id)=>document.getElementById(id);
let puzzle = null;
let attemptId = null;
let isAcross = true;
let timerHandle = null;
let msElapsed = 0;
let timerStartTime = null;
let lastFocused = null; // {r,c}
let curR = 0, curC = 0; // current cursor (row, col)
let isStartingAttempt = false; // gate duplicate "Begin" clicks
let hasStartedAttempt = false; // prevent re-starting once begun
let isSubmitting = false;
let hasSubmitted = false;
let submittedScore = null;
let paused = false;
let pauseStartMs = 0;
let pausedTotalMs = 0;
let currentEmail = "";
const MAX_PAUSES = 5;
let pausesUsed = 0;
const TEXT_SIZE_KEY = "cw:text-size";
const TEXT_SIZES = {
  small: { offset: -1, scale: 0.9 },
  normal: { offset: 0, scale: 1 },
  large: { offset: 2, scale: 1.18 },
  extra: { offset: 4, scale: 1.34 }
};
let textSize = "normal";
let progressSaveTimer = null;
let submitStateTimer = null;
let highlightFrame = null;

// minimal config (index.html sets window.CONFIG)
const CFG = window.CONFIG;
const practiceMode = new URLSearchParams(location.search).has("practice");
const MOBILE_QUERY = typeof window.matchMedia === "function"
  ? window.matchMedia("(max-width: 800px)")
  : null;
const isMobileView = () => MOBILE_QUERY ? MOBILE_QUERY.matches : window.innerWidth <= 800;

// Log to UI + console
function getMessageTarget(){
  const overlay = S("overlay");
  const overlayMsg = S("overlayMsg");
  const result = S("result");
  const overlayVisible = overlay && overlay.style.display !== "none";
  if (overlayVisible) return overlayMsg || result;
  return result || overlayMsg;
}

function logErr(msg, err){
  console.error(msg, err || "");
  const el = getMessageTarget();
  if (el) el.textContent = msg;
}

async function loadManifest(){
  const res = await fetch('puzzles/index.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('Manifest not found (puzzles/index.json)');
  return res.json();
}

// ===== Loading puzzle JSON =====
function validatePuzzle(p){
  if (!p || !Array.isArray(p.layout) || !p.layout.length) throw new Error("Puzzle missing 'layout' rows.");
  const rows = p.layout.length, cols = p.layout[0].length;
  if (!cols || !p.layout.every(row => typeof row === "string" && row.length === cols && /^[A-Za-z.#]+$/.test(row))) {
    throw new Error("Invalid puzzle layout.");
  }
  p.rows = rows; p.cols = cols;
  // Competition data must never retain answers, including in older cached JSON.
  // Legacy closed practice archives may still contain their released answer grid.
  if (practiceMode && /^[A-Za-z#]+$/.test(p.layout.join(""))) {
    p.solutionString = p.layout.join("").toUpperCase();
  } else {
    delete p.solutionString;
    delete p.solution;
    p.layout = p.layout.map(row => row.replace(/[A-Za-z]/g, "."));
  }
  return p;
}
async function loadPuzzleJson(id){
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("Invalid puzzle ID.");
  const folder = practiceMode ? "puzzles/archive" : "puzzles";
  const url = `${folder}/${id}.json`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Puzzle JSON not found at ${url} (HTTP ${res.status})`);
  const json = await res.json();
  return validatePuzzle(json);
}

// ===== Layout + sizing =====
function applyPhoneWidthSizing(rows, cols) {
  const wrap = document.getElementById("grid-wrap") || S("grid");
  if (!wrap) return;

  const viewport = window.visualViewport;

  const vw = Math.floor(
    viewport ? viewport.width : window.innerWidth
  );

  const vh = Math.floor(
    viewport ? viewport.height : window.innerHeight
  );

  /*
   * Desktop can mostly size from available width.
   */
  if (!isMobileView()) {
    const parentWidth = wrap.parentElement
      ? wrap.parentElement.clientWidth
      : vw;

    const availableWidth = Math.min(
      parentWidth || vw,
      vw - 40
    );

    const cell = Math.max(
      18,
      Math.floor(availableWidth / cols)
    );

    document.documentElement.style.setProperty(
      "--cell",
      `${cell}px`
    );
    updateCellTextSizing(cell);

    wrap.style.width = `${cell * cols}px`;
    wrap.style.height = `${cell * rows}px`;

    return;
  }

  /*
   * MOBILE:
   *
   * Work out how much vertical space is being consumed by
   * everything OTHER than the crossword.
   */

  const statusH =
    document.querySelector(".status-bar")
      ?.getBoundingClientRect().height || 40;

  const clueH =
    S("current-clue")
      ?.getBoundingClientRect().height || 30;

  const keyboardH =
    S("softkeys")
      ?.getBoundingClientRect().height || 120;

  const controlsH =
    document.querySelector(".controls")
      ?.getBoundingClientRect().height || 36;

  /*
   * Small buffer for margins, borders, safe-area weirdness,
   * and Safari's assorted tiny acts of mischief.
   */
  const buffer = 18;

  const availableHeight =
    vh
    - statusH
    - clueH
    - keyboardH
    - controlsH
    - buffer;

  /*
   * Calculate a possible cell size from BOTH dimensions.
   */

  const cellFromWidth =
    Math.floor((vw - 4) / cols);

  const cellFromHeight =
    Math.floor(availableHeight / rows);

  /*
   * Whichever dimension is tighter wins.
   */
  const cell = Math.max(
    14,
    Math.min(cellFromWidth, cellFromHeight)
  );

  const boardWidth = cell * cols;
  const boardHeight = cell * rows;

  document.documentElement.style.setProperty(
    "--cell",
    `${cell}px`
  );
  updateCellTextSizing(cell);

  wrap.style.width = `${boardWidth}px`;
  wrap.style.height = `${boardHeight}px`;
}

function updateCellTextSizing(cell) {
  const scale = TEXT_SIZES[textSize].scale;
  const letterBase = Math.max(isMobileView() ? 12 : 13, cell * (isMobileView() ? 0.39 : 0.42));
  const numberBase = Math.max(7, cell * 0.20);
  document.documentElement.style.setProperty("--cell-text", `${Math.min(cell * 0.75, letterBase * scale)}px`);
  document.documentElement.style.setProperty("--number-text", `${Math.max(7, Math.min(cell * 0.45, numberBase * scale))}px`);
}

function applyTextSize(size, persist = true) {
  textSize = Object.prototype.hasOwnProperty.call(TEXT_SIZES, size) ? size : "normal";
  document.documentElement.style.setProperty("--type-adjust", `${TEXT_SIZES[textSize].offset}px`);
  document.documentElement.dataset.textSize = textSize;
  document.querySelectorAll("[data-text-size]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.textSize === textSize));
  });
  if (puzzle) applyPhoneWidthSizing(puzzle.rows, puzzle.cols);
  fitClueText(S("current-clue"));
  if (persist) {
    try { localStorage.setItem(TEXT_SIZE_KEY, textSize); } catch (e) { /* Storage may be disabled. */ }
  }
}

function initTextSettings() {
  const bar = document.querySelector(".status-bar");
  const logo = bar && bar.querySelector(".gsa-logo");
  const timer = S("timer");
  if (bar && logo && timer && !S("text-settings")) {
    const timing = document.createElement("div");
    timing.className = "status-timing";
    bar.insertBefore(timing, timer);
    timing.appendChild(timer);

    let pauseCount = S("pause-remaining");
    if (!pauseCount) {
      pauseCount = document.createElement("div");
      pauseCount.id = "pause-remaining";
      pauseCount.className = "pause-remaining";
      pauseCount.setAttribute("aria-live", "polite");
    }
    pauseCount.hidden = true;
    timing.appendChild(pauseCount);

    const actions = document.createElement("div");
    actions.className = "status-actions";
    bar.insertBefore(actions, logo);
    const settings = document.createElement("details");
    settings.id = "text-settings";
    settings.className = "text-settings";
    settings.innerHTML = `
      <summary aria-label="Text size settings" title="Text size settings">Aa</summary>
      <div class="text-settings-panel" role="group" aria-labelledby="text-size-label">
        <span id="text-size-label">Text size</span>
        <div class="text-size-options">
          <button type="button" data-text-size="small">Small</button>
          <button type="button" data-text-size="normal">Default</button>
          <button type="button" data-text-size="large">Large</button>
          <button type="button" data-text-size="extra">XL</button>
        </div>
      </div>`;
    actions.append(settings, logo);
  }

  let saved = "normal";
  try { saved = localStorage.getItem(TEXT_SIZE_KEY) || "normal"; } catch (e) { /* Use default. */ }
  applyTextSize(saved, false);
  const settings = S("text-settings");
  if (!settings) return;
  settings.querySelectorAll("[data-text-size]").forEach(button => {
    button.addEventListener("click", () => {
      applyTextSize(button.dataset.textSize);
      settings.open = false;
    });
  });
  document.addEventListener("pointerdown", event => {
    if (settings.open && !settings.contains(event.target)) settings.open = false;
  });
}

// ===== Build grid with DIV cells (no native keyboard) =====
function buildGrid(layout){
  const rows = layout.length, cols = layout[0].length;

  const table = document.createElement("table");
  table.className = "grid";
  table.setAttribute("role","grid");

  // Precompute numbering for first-letter squares
  const numbers = firstLetters(layout);   // your existing helper

  for (let r = 0; r < rows; r++){
    const tr = document.createElement("tr");

    for (let c = 0; c < cols; c++){
      const td = document.createElement("td");
      td.dataset.r = r;
      td.dataset.c = c;

      if (layout[r][c] === "#") {
        td.className = "block";
      } else {
        const cell = document.createElement("div");
        cell.className = "cell";
        cell.dataset.r = r;
        cell.dataset.c = c;
        cell.textContent = "";

        // we DO NOT focus anything; we just move our logical cursor
        cell.addEventListener("click", () => {
          curR = r;
          curC = c;
          setActiveWord(puzzle, curR, curC);   // highlight word + clue
        });

        td.appendChild(cell);

        // draw number if first letter of a clue
        const n = numbers.get(`${r},${c}`);
        if (n) {
          const num = document.createElement("div");
          num.className = "num";
          num.textContent = n;
          td.appendChild(num);
        }
      }

      tr.appendChild(td);
    }

    table.appendChild(tr);
  }

  S("grid").innerHTML = "";
  S("grid").appendChild(table);

  // responsive sizing
  applyPhoneWidthSizing(rows, cols);  // your existing function

  // set initial cursor on first non-block cell
  const first = table.querySelector(".cell");
  if (first) {
    curR = +first.dataset.r;
    curC = +first.dataset.c;
    setActiveWord(puzzle, curR, curC);
  }

  updateSubmitState();
}

// Calculate clue numbers for first letters
function firstLetters(layout){
  const rows = layout.length, cols = layout[0].length;
  let n = 0;
  const map = new Map();
  for (let r=0;r<rows;r++){
    for (let c=0;c<cols;c++){
      if (layout[r][c] === "#") continue;
      const startsAcross = (c===0 || layout[r][c-1]==="#") && (c+1<cols && layout[r][c+1] !== "#");
      const startsDown   = (r===0 || layout[r-1][c]==="#") && (r+1<rows && layout[r+1][c] !== "#");
      if (startsAcross || startsDown) {
        n += 1;
        map.set(`${r},${c}`, n);
      }
    }
  }
  return map;
}

// --- helpers you likely already have ---
// firstLetters(layout) => Map<'r,c', clueNum>
// isAcross (boolean) indicates direction
// setActiveWord(p, r, c) highlights the word starting at (r,c)
// lastFocused = { r, c }

function updateCurrentClue(p, r, c) {
  const el = document.getElementById('current-clue');
  if (paused) {
    if (el) el.style.display = 'none';
    return;
  }
  // Ensure we have a map of first-letter numbers like { "r,c" => 1, 2, 3... }
  if (!p._numMap) p._numMap = firstLetters(p.layout);

  // Walk back to the first cell of the current word
  let rr = r, cc = c;
  if (isAcross) {
    while (cc - 1 >= 0 && p.layout[rr][cc - 1] !== '#') cc--;
  } else {
    while (rr - 1 >= 0 && p.layout[rr - 1][cc] !== '#') rr--;
  }

  // Look up the clue number from that first cell
  const clueNum = p._numMap.get(`${rr},${cc}`);

  // Accept either "1A"/"1D" or numeric keys in your JSON
  const bucket = isAcross ? (p.clues?.across || {}) : (p.clues?.down || {});
  const key1 = `${clueNum}${isAcross ? 'A' : 'D'}`;
  const clueText = bucket[key1] ?? bucket[clueNum] ?? '';
  const dirLabel = isAcross ? 'A' : 'D';

  if (el) {
    const prefix = clueNum ? `${clueNum}${dirLabel}` : dirLabel;

    const newText = clueText
      ? `${prefix} — ${clueText}`
      : prefix;
  
    el.style.display = 'block';

  // Only redo layout if we actually changed clues
    if (el.textContent !== newText) {
      el.textContent = newText;
      el.title = newText;
      el.setAttribute("aria-label", newText);
      
      requestAnimationFrame(() => {
        fitClueText(el);
      });
    }
  }
}

// Keep CSS in control of the chosen text size; the mobile clue can scroll if long.
function fitClueText(el) {
  if (!el) return;
  el.style.removeProperty("font-size");
}

// ===== Active word highlight & current clue text =====
// ===== Active word highlight & current clue text =====
function setActiveWord(p, r, c){
  // clear previous highlights
  document.querySelectorAll(".grid td.active").forEach(td=>td.classList.remove("active"));
  document.querySelectorAll(".grid td.cursor").forEach(td=>td.classList.remove("cursor"));

  const rows = p.rows, cols = p.cols;

  if (isAcross){
    let c0=c; while (c0-1>=0 && p.layout[r][c0-1] !== "#") c0--;
    let c1=c; while (c1+1<cols && p.layout[r][c1+1] !== "#") c1++;
    for (let x=c0; x<=c1; x++){
      const td = document.querySelector(`td[data-r="${r}"][data-c="${x}"]`);
      if (td) td.classList.add("active");
    }
  } else {
    let r0=r; while (r0-1>=0 && p.layout[r0-1][c] !== "#") r0--;
    let r1=r; while (r1+1<rows && p.layout[r1+1][c] !== "#") r1++;
    for (let y=r0; y<=r1; y++){
      const td = document.querySelector(`td[data-r="${y}"][data-c="${c}"]`);
      if (td) td.classList.add("active");
    }
  }

  const here = document.querySelector(`td[data-r="${r}"][data-c="${c}"]`);
  if (here) here.classList.add("cursor");

  // single source of truth: always update the hint here
  updateCurrentClue(p, r, c);
}

function findClueNumberAt(r,c){
  // recompute numbering once and cache on puzzle
  if (!puzzle._numMap) puzzle._numMap = firstLetters(puzzle.layout);
  return puzzle._numMap.get(`${r},${c}`) || "";
}
function lookupClueText(num, key){
  if (!num || !puzzle.clues || !puzzle.clues[key]) return "";
  // clues were keyed like "1A","1D" originally; we stored as across/down with labels.
  // If yours are numeric only, adapt here.
  const bucket = puzzle.clues[key]; // object like { "1A":"...", ... } or {"1":"..."}
  // Try "1A"/"1D" first
  const k1 = String(num) + (key==="across" ? "A":"D");
  if (bucket[k1]) return bucket[k1];
  // fallback numeric
  if (bucket[String(num)]) return bucket[String(num)];
  return "";
}

function setFocusCell(r, c){
  document.querySelectorAll(".grid td.cursor").forEach(td => td.classList.remove("cursor"));
  const td = document.querySelector(`td[data-r="${r}"][data-c="${c}"]`);
  if (td) td.classList.add("cursor");
  updateCurrentClue(puzzle, r, c);  // <-- add this
}

function addKeyPopEffect(button, letter) {
  button.dataset.key = letter;

  button.addEventListener("pointerdown", () => {
    button.classList.add("key-pressed");
  });

  const release = () => {
    setTimeout(() => {
      button.classList.remove("key-pressed");
    }, 60);
  };

  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("pointerleave", release);
}

// ===== Soft keyboard =====
function addKeyFace(button, label) {
  const face = document.createElement("span");
  face.className = "key-face";
  face.textContent = label;
  button.appendChild(face);
}

function buildKeys() {
  const wrap = document.getElementById('softkeys');
  if (!wrap) return;

  if (!isMobileView()) {
    wrap.innerHTML = "";
    wrap.setAttribute("aria-hidden", "true");
    return;
  }
  wrap.removeAttribute("aria-hidden");

  // Clear any previous keyboard
  wrap.innerHTML = `
    <div class="row letters r1"></div>
    <div class="row letters r2"></div>
    <div class="row letters r3"></div>
  `;

  const rows = [
    'QWERTYUIOP',
    'ASDFGHJKL',
    'ZXCVBNM'
  ];

  const r1 = wrap.querySelector('.r1');
  const r2 = wrap.querySelector('.r2');
  const r3 = wrap.querySelector('.r3');

  // Row 1
  for (const ch of rows[0]) {
    const b = document.createElement('button');
    b.className = 'key';
    b.type = 'button';
    addKeyFace(b, ch);
    addKeyPopEffect(b, ch);
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handleLetterInput(ch);
    });
    r1.appendChild(b);
  }

  // Row 2
  for (const ch of rows[1]) {
    const b = document.createElement('button');
    b.className = 'key';
    b.type = 'button';
    addKeyFace(b, ch);
    addKeyPopEffect(b, ch);
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handleLetterInput(ch);
    });
    r2.appendChild(b);
  }

  // Row 3 (Z–M)
  for (const ch of rows[2]) {
    const b = document.createElement('button');
    b.className = 'key';
    b.type = 'button';
    addKeyFace(b, ch);
    addKeyPopEffect(b, ch);
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handleLetterInput(ch);
    });
    r3.appendChild(b);
  }

  // ⌫ at the far right of row 3
  const back = document.createElement('button');
  back.id = 'key-back';
  back.className = 'key key-back';
  back.setAttribute('aria-label', 'Backspace');
  back.type = 'button';
  addKeyFace(back, '⌫');
  back.addEventListener('mousedown', e => e.preventDefault());
  back.addEventListener('click', handleBackspace);
  r3.appendChild(back);
  requestAnimationFrame(() => {
  if (puzzle) {
    applyPhoneWidthSizing(puzzle.rows, puzzle.cols);
  }
});

}

function putLetterAt(r, c, ch){
  const td = document.querySelector(`td[data-r="${r}"][data-c="${c}"]`);
  if (!td || td.classList.contains('block')) return;
  const cell = td.querySelector('.cell');
  if (cell) cell.textContent = ch;
}

function scheduleSubmitState(){
  clearTimeout(submitStateTimer);

  submitStateTimer = setTimeout(() => {
    updateSubmitState();
  }, 120);
}

function scheduleActiveWordUpdate() {
  if (highlightFrame !== null) {
    cancelAnimationFrame(highlightFrame);
  }

  highlightFrame = requestAnimationFrame(() => {
    if (puzzle) {
      setActiveWord(puzzle, curR, curC);
    }

    highlightFrame = null;
  });
}

function getLetterAt(r, c){
  const td = document.querySelector(`td[data-r="${r}"][data-c="${c}"]`);
  const cell = td?.querySelector('.cell');
  return (cell?.textContent || '').toUpperCase();
}

function getWordStart(p, r, c, across){
  let rr = r, cc = c;
  if (across) {
    while (cc - 1 >= 0 && p.layout[rr][cc - 1] !== "#") cc--;
  } else {
    while (rr - 1 >= 0 && p.layout[rr - 1][cc] !== "#") rr--;
  }
  return { r: rr, c: cc };
}

function updateDirectionButton(){
  const btn = S("toggle");
  if (!btn) return;

  btn.textContent = isAcross
    ? "Across →"
    : "Down ↓";
}

function getWordStartsByDirection(p, across){
  const key = across ? "_acrossStarts" : "_downStarts";
  if (p[key]) return p[key];
  const starts = [];
  for (let r = 0; r < p.rows; r++){
    for (let c = 0; c < p.cols; c++){
      if (p.layout[r][c] === "#") continue;
      const startsAcross = (c === 0 || p.layout[r][c - 1] === "#") && (c + 1 < p.cols && p.layout[r][c + 1] !== "#");
      const startsDown = (r === 0 || p.layout[r - 1][c] === "#") && (r + 1 < p.rows && p.layout[r + 1][c] !== "#");
      if (across && startsAcross) starts.push({ r, c });
      if (!across && startsDown) starts.push({ r, c });
    }
  }
  p[key] = starts;
  return starts;
}

function findNextWordStart(p, startR, startC, across){
  const starts = getWordStartsByDirection(p, across);
  const idx = starts.findIndex(pos => pos.r === startR && pos.c === startC);
  if (idx >= 0 && idx + 1 < starts.length) return starts[idx + 1];
  if (idx >= 0) return null;
  // A one-cell run has no clue in this direction. Jump to the next valid
  // clue by grid order, wrapping to the first if this is past the last one.
  return starts.find(pos => pos.r > startR || (pos.r === startR && pos.c > startC)) || starts[0] || null;
}

function stepForwardInWord(p, r, c, across){
  if (across){
    const nc = c + 1;
    if (nc < p.cols && p.layout[r][nc] !== "#") return { r, c: nc };
  } else {
    const nr = r + 1;
    if (nr < p.rows && p.layout[nr][c] !== "#") return { r: nr, c };
  }
  return null;
}

function moveNextCell(){
  const rows = puzzle.rows, cols = puzzle.cols;
  let r = curR, c = curC;
  if (isAcross){
    do { c++; } while (c<cols && puzzle.layout[r][c] === '#');
    if (c>=cols){ /* stop at end of row */ c = curC; }
    curC = c;
  } else {
    do { r++; } while (r<rows && puzzle.layout[r][c] === '#');
    if (r>=rows){ r = curR; }
    curR = r;
  }
  setActiveWord(puzzle, curR, curC);
}

function movePrevCell(){
  const rows = puzzle.rows, cols = puzzle.cols;
  let r = curR, c = curC;
  if (isAcross){
    do { c--; } while (c>=0 && puzzle.layout[r][c] === '#');
    if (c<0){ c = curC; }
    curC = c;
  } else {
    do { r--; } while (r>=0 && puzzle.layout[r][c] === '#');
    if (r<0){ r = curR; }
    curR = r;
  }
  setActiveWord(puzzle, curR, curC);
}

function moveCursorByDelta(dr, dc) {
  if (paused) return;
  if (!puzzle) return;
  let r = curR;
  let c = curC;
  while (true) {
    r += dr;
    c += dc;
    if (r < 0 || c < 0 || r >= puzzle.rows || c >= puzzle.cols) {
      return;
    }
    if (puzzle.layout[r][c] === '#') continue;
    curR = r;
    curC = c;
    setActiveWord(puzzle, curR, curC);
    return;
  }
}

function handleLetterInput(ch) {
  if (paused || isSubmitting || hasSubmitted) return;
  if (!puzzle) return;

  // write into current logical cell
  const cell = document.querySelector(`.cell[data-r="${curR}"][data-c="${curC}"]`);
  if (cell) {
    cell.textContent = ch.toUpperCase();
    clearPracticeMark(cell);
  }

  // move forward in the current direction
  const currentStart = getWordStart(puzzle, curR, curC, isAcross);
  const nextCell = stepForwardInWord(puzzle, curR, curC, isAcross);
  if (nextCell) {
    curR = nextCell.r;
    curC = nextCell.c;
  } else {
    const nextWord = findNextWordStart(puzzle, currentStart.r, currentStart.c, isAcross);
    if (nextWord) {
      curR = nextWord.r;
      curC = nextWord.c;
    }
  }

  // keep word highlight + clue in sync
  scheduleActiveWordUpdate();
  scheduleSubmitState();
  scheduleProgressSave();
  }

// Backspace behaviour: clear current cell, then move backwards
function handleBackspace() {
  if (paused || isSubmitting || hasSubmitted) return;
  if (!puzzle) return;

  // 1) if current cell has a letter, just clear it and stay here
  let cell = document.querySelector(`.cell[data-r="${curR}"][data-c="${curC}"]`);
  if (cell && cell.textContent) {
    cell.textContent = '';
    clearPracticeMark(cell);
    setActiveWord(puzzle, curR, curC);
    updateSubmitState();
    scheduleProgressSave();
    return;
  }

  // 2) otherwise, move one cell backward in the word
  if (isAcross) {
    let c = curC - 1;
    while (c >= 0 && puzzle.layout[curR][c] === '#') c--;
    if (c >= 0 && puzzle.layout[curR][c] !== '#') {
      curC = c;
    }
  } else {
    let r = curR - 1;
    while (r >= 0 && puzzle.layout[r][curC] === '#') r--;
    if (r >= 0 && puzzle.layout[r][curC] !== '#') {
      curR = r;
    }
  }

  // 3) clear the new cell we landed on
  cell = document.querySelector(`.cell[data-r="${curR}"][data-c="${curC}"]`);
  if (cell) {
    cell.textContent = '';
    clearPracticeMark(cell);
  }

  setActiveWord(puzzle, curR, curC);
  scheduleSubmitState();
  scheduleProgressSave();
}

function handlePhysicalKey(e) {
  if (!puzzle) return;
  if (S("submission-dialog")?.open) return;
  const overlayVisible = (() => {
    const overlay = S("overlay");
    return overlay && overlay.style.display !== "none";
  })();
  if (overlayVisible) return;

  const active = document.activeElement;
  const settings = S("text-settings");
  if (settings?.open) {
    if (e.key === "Escape") settings.open = false;
    return;
  }
  if (active?.closest?.(".text-settings")) return;
  if (practiceMode && active?.closest?.("button, a") && (e.key === "Enter" || e.key === " ")) return;
  if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) {
    return;
  }

  const key = e.key;
  if (/^[a-zA-Z]$/.test(key)) {
    e.preventDefault();
    handleLetterInput(key.toUpperCase());
    return;
  }
  switch (key) {
    case "Backspace":
    case "Delete":
      e.preventDefault();
      handleBackspace();
      break;
    case "ArrowRight":
      e.preventDefault();
      moveCursorByDelta(0, 1);
      break;
    case "ArrowLeft":
      e.preventDefault();
      moveCursorByDelta(0, -1);
      break;
    case "ArrowUp":
      e.preventDefault();
      moveCursorByDelta(-1, 0);
      break;
    case "ArrowDown":
      e.preventDefault();
      moveCursorByDelta(1, 0);
      break;
    case "Enter":
    case "NumpadEnter":
      e.preventDefault();
      jumpToNextWord();
      break;
    case " ":
      e.preventDefault();
      isAcross = !isAcross;
      if (puzzle) setActiveWord(puzzle, curR, curC);
      break;
    default:
      break;
  }
}

function placeLetter(ch){
  if (!lastFocused) return;
  const { r, c } = lastFocused;
  updateCurrentClue(puzzle, r, c);    // <-- keep hint visible/updated
  const cell = document.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);
  if (!cell) return;
  cell.textContent = ch;
  advanceCursor();
  updateSubmitState();
}
function backspaceLetter(){
  if (!lastFocused) return;
  const { r, c } = lastFocused;
  updateCurrentClue(puzzle, r, c);      // <-- keep
  const cell = document.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);
  if (!cell) return;
  if (cell.textContent) {
    cell.textContent = "";
  } else {
    moveCursor(-1);
    const prev = document.querySelector(`.cell[data-r="${lastFocused.r}"][data-c="${lastFocused.c}"]`);
    if (prev) prev.textContent = "";
  }
  updateSubmitState();
}
function advanceCursor(){ moveCursor(+1); }
function moveCursor(delta){
  if (!lastFocused) return;
  let { r, c } = lastFocused;
  if (isAcross){
    do { c += Math.sign(delta); } while (c>=0 && c<puzzle.cols && puzzle.layout[r][c] === "#");
    if (c<0 || c>=puzzle.cols) return;
  } else {
    do { r += Math.sign(delta); } while (r>=0 && r<puzzle.rows && puzzle.layout[r][c] === "#");
    if (r<0 || r>=puzzle.rows) return;
  }
  lastFocused = { r, c };
  setActiveWord(puzzle, r, c);
  setFocusCell(r, c);
}

function jumpToNextWord(){
  if (paused) return;
  if (!puzzle) return;
  const start = getWordStart(puzzle, curR, curC, isAcross);
  const next = findNextWordStart(puzzle, start.r, start.c, isAcross);
  if (!next) return;
  curR = next.r;
  curC = next.c;
  setActiveWord(puzzle, curR, curC);
}

function clearCurrentWord() {
  if (isSubmitting || hasSubmitted) return;
  if (!puzzle) return;

  const layout = puzzle.layout;
  const rows = puzzle.rows;
  const cols = puzzle.cols;
  const r = curR;
  const c = curC;

  // If the cursor somehow sits on a block, bail
  if (layout[r][c] === '#') return;

  if (isAcross) {
    let c0 = c, c1 = c;
    while (c0 - 1 >= 0 && layout[r][c0 - 1] !== '#') c0--;
    while (c1 + 1 < cols && layout[r][c1 + 1] !== '#') c1++;

    for (let x = c0; x <= c1; x++) {
      const cell = document.querySelector(`.cell[data-r="${r}"][data-c="${x}"]`);
      if (cell) cell.textContent = '';
    }
  } else {
    let r0 = r, r1 = r;
    while (r0 - 1 >= 0 && layout[r0 - 1][c] !== '#') r0--;
    while (r1 + 1 < rows && layout[r1 + 1][c] !== '#') r1++;

    for (let y = r0; y <= r1; y++) {
      const cell = document.querySelector(`.cell[data-r="${y}"][data-c="${c}"]`);
      if (cell) cell.textContent = '';
    }
  }

  // keep highlight + clue consistent
  setActiveWord(puzzle, curR, curC);
  updateSubmitState();
}

// Read grid into string for scoring
function readGridString(){
  const rows = puzzle.rows, cols = puzzle.cols;
  let out = "";

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (puzzle.layout[r][c] === "#") {
        out += "#";
        continue;
      }
      const cell = document.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);
      const v = (cell?.textContent || "").toUpperCase();
      out += /^[A-Z]$/.test(v) ? v : ".";
    }
  }
  return out;
}

function storageKey(email){
  return `cw:${CONFIG.weekId}:${String(email||"").trim().toLowerCase()}`;
}

function saveProgress(email){
  if (practiceMode || !attemptId) return;
  const key = storageKey(email);
  try { localStorage.setItem(key, JSON.stringify({
    attemptId,
    grid: readGridString(),
    elapsedMs: msElapsed,
    pausedTotalMs,
    pausesUsed,
    submitted: hasSubmitted,
    percentCorrect: submittedScore,
    updatedAt: Date.now()
  })); } catch (e) { console.warn("Could not save crossword progress", e); }
}

function scheduleProgressSave(){
  clearTimeout(progressSaveTimer);

  progressSaveTimer = setTimeout(() => {
    saveProgress(currentEmail);
  }, 300);
}

function loadProgress(email){
  const key = storageKey(email);
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

/** Writes a flattened grid string back into your DIV-based cells */
function setGridString(gridString){
  if (!puzzle) return;
  const rows = puzzle.rows, cols = puzzle.cols;
  const flat = String(gridString||"").toUpperCase();

  for (let r=0; r<rows; r++){
    for (let c=0; c<cols; c++){
      const td = document.querySelector(`td[data-r="${r}"][data-c="${c}"]`);
      if (!td || td.classList.contains("block")) continue;

      const idx = r * cols + c;
      const ch = flat[idx] || ".";

      const cell = td.querySelector(".cell");
      if (cell) cell.textContent = (ch === "." ? "" : ch);
    }
  }
}

function isGridFullyFilled(){
  if (!puzzle) return false;
  const { rows, cols, layout } = puzzle;
  for (let r = 0; r < rows; r++){
    for (let c = 0; c < cols; c++){
      if (layout[r][c] === "#") continue;
      if (!getLetterAt(r, c)) return false;
    }
  }
  return true;
}
function updateSubmitState(){
  const btn = S("submit");
  if (!btn || practiceMode) return;
  btn.disabled = hasSubmitted || isSubmitting || !isGridFullyFilled();
  btn.textContent = hasSubmitted ? "Submitted" : isSubmitting ? "Submitting..." : "Submit";
}

// ===== Server calls (Google Apps Script) =====
async function post(action, payload){
  if (practiceMode && action !== "getReleasedSolution") throw new Error("Practice puzzles stay on this device.");
  const body = new URLSearchParams();
  body.set("action", action);
  body.set("payload", JSON.stringify(payload));

  const controller = new AbortController();
  const timeoutMs = 15000;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(CFG.api, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
      body,
      signal: controller.signal
    });
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new Error("Request timed out. Please try again.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }

  const txt = await res.text();
  let data;
  try { data = JSON.parse(txt); } catch {
    throw new Error(`Server did not return JSON: ${txt.slice(0,120)}...`);
  }
  if (!res.ok || data.ok === false) {
    throw new Error(data && data.error ? data.error : res.statusText);
  }
  return data;
}

// ===== Timer =====
function formatMs(ms){
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2,"0")}:${String(seconds).padStart(2,"0")}`;
}

function formatElapsedMs(ms){
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
function startTimer(reset){
  // Reset and ensure we never accumulate multiple intervals from double-clicks
  stopTimer();
  if (reset) msElapsed = 0;
  timerStartTime = performance.now() - msElapsed;
  S("timer").style.display = "inline-block";
  S("timer").textContent = formatMs(msElapsed);
  updatePauseRemaining();
  timerHandle = setInterval(()=> {
    // use wall clock so the display stays accurate even if intervals aren't
    msElapsed = Math.max(0, performance.now() - timerStartTime);
    S("timer").textContent = formatMs(msElapsed);
  }, 100);
}
function stopTimer(){
  if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
  timerStartTime = null;
}

function updatePauseRemaining(){
  const el = S("pause-remaining");
  if (!el) return;
  el.hidden = !hasStartedAttempt;
  const remaining = Math.max(0, MAX_PAUSES - pausesUsed);
  el.textContent = `Pauses ${remaining}/${MAX_PAUSES}`;
  el.setAttribute("aria-label", `${remaining} of ${MAX_PAUSES} pauses remaining`);
}

function pauseGame(){
  if (paused || isSubmitting || hasSubmitted) return;
  if (pausesUsed >= MAX_PAUSES) {
    const resultEl = S("result");
    if (resultEl) resultEl.textContent = "No pauses remaining.";
    return;
  }
  paused = true;
  pausesUsed += 1;
  pauseStartMs = Date.now();
  const btn = S("pause");
  if (btn) btn.textContent = "Resume";
  if (timerStartTime) {
    msElapsed = Math.max(0, performance.now() - timerStartTime);
  }
  stopTimer();                // stops display timer only
  document.body.classList.add("paused");
  const clue = S("current-clue");
  if (clue) clue.style.display = "none";
  updatePauseRemaining();
  saveProgress(currentEmail);             // optional
}

function resumeGame(){
  if (!paused) return;
  paused = false;
  pausedTotalMs += (Date.now() - pauseStartMs);
  pauseStartMs = 0;
  const btn = S("pause");
  if (btn) btn.textContent = "Pause";
  startTimer(false);          // resumes display timer
  updateCurrentClue(puzzle, curR, curC);
  document.body.classList.remove("paused");
  updatePauseRemaining();
}

function togglePause() {
  if (paused) {
    resumeGame();
  } else {
    pauseGame();
  }
}

// ===== Flows =====
async function beginFlow(){
  const beginBtn = S("btn-begin");
  if (practiceMode || hasStartedAttempt || isStartingAttempt) return;
  isStartingAttempt = true;
  if (beginBtn) {
    beginBtn.disabled = true;
    beginBtn.textContent = "Starting...";
  }
  const resetBeginBtn = () => {
    isStartingAttempt = false;
    if (!hasStartedAttempt && beginBtn) {
      beginBtn.disabled = false;
      beginBtn.textContent = "Begin and Start Timer";
    }
  };

  const name = S("f-name").value.trim();
  const student = S("f-student").value.trim();
  const email = S("f-email").value.trim();
  const lab = S("f-lab").value.trim();
  if (!name || !student || !email || !lab) {
    S("overlayMsg").textContent = "Please fill all fields.";
    resetBeginBtn();
    return;
  }

  // Ensure puzzle is ready
  if (!puzzle) {
    try {
      puzzle = await loadPuzzleJson(CFG.weekId);
      buildGrid(puzzle.layout);
      buildKeys();
    } catch (e) {
      resetBeginBtn();
      return logErr(e.message);
    }
  }

  // Try to resume saved progress for this email + week
  const saved = loadProgress(email);
  if (saved && saved.attemptId) {
    attemptId = saved.attemptId;
    pausedTotalMs = Number(saved.pausedTotalMs || 0);
    msElapsed = Number(saved.elapsedMs || 0);
    pausesUsed = Number(saved.pausesUsed || 0);
    hasSubmitted = saved.submitted === true;
    submittedScore = saved.percentCorrect ?? null;
    setGridString(saved.grid || "");
    currentEmail = email.toLowerCase().trim();

    hasStartedAttempt = true;
    isStartingAttempt = false;

    showPuzzle();

    if (hasSubmitted) {
      S("timer").style.display = "inline-block";
      S("timer").textContent = formatMs(msElapsed);
      updatePauseRemaining();
      S("pause").disabled = true;
      updateSubmitState();
      S("result").textContent = "Successfully submitted. Check email for further info.";
    } else {
      startTimer(false);
    }
    return;
  }
  // Start attempt on server
  try {
    const st = await post("startAttempt", { weekId: CONFIG.weekId, name, studentNumber: student, email, lab });
    attemptId = st.attemptId;
    hasStartedAttempt = true;
    isStartingAttempt = false;
    currentEmail = email.toLowerCase().trim();

    // 🔁 Reset pause state for a fresh attempt
    paused = false;
    pauseStartMs = 0;
    pausedTotalMs = 0;
    pausesUsed = 0;

  } catch (e) {
    resetBeginBtn();
    return logErr(e.message);
  }

  showPuzzle();
  startTimer(true);
  saveProgress(currentEmail);
}

async function submitFlow(){
  if (practiceMode || isSubmitting || hasSubmitted) return;
  if (!attemptId) return logErr("Click Begin first.");
  if (!isGridFullyFilled()) return;
  if (paused) resumeGame(); // closes the pause and updates pausedTotalMs
  isSubmitting = true;
  updateSubmitState();
  const resultEl = S("result");
  if (resultEl) resultEl.textContent = "Submitting...";
  if (timerStartTime) {
    msElapsed = Math.max(0, performance.now() - timerStartTime);
  }
  const localElapsedMs = msElapsed; // msElapsed already excludes paused time
  const localPausedMs = pausedTotalMs;
  const localActiveMs = Math.max(0, localElapsedMs);
  const localActiveDisplay = formatMs(localActiveMs);
  stopTimer();
  const userGridString = readGridString();
  try{
    const fin = await post("finishAttempt", {
      attemptId,
      weekId: CONFIG.weekId,
      userGridString,
      rows: puzzle.rows,
      cols: puzzle.cols,
      pausedTotalMs,
      pausedMs: localPausedMs,
      activeMs: localActiveMs,
      activeDisplay: localActiveDisplay
    });

    hasSubmitted = true;
    submittedScore = fin.percentCorrect ?? null;
    const elapsedMs = fin.elapsedMs == null ? NaN : Number(fin.elapsedMs);
    const officialElapsedMs = Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : localActiveMs;
    clearTimeout(progressSaveTimer);
    saveProgress(currentEmail);
    S("pause").disabled = true;
    S("result").textContent = "Successfully submitted. Check email for further info.";
    S("submission-score").textContent = submittedScore == null ? "Unavailable" : `${submittedScore}%`;
    S("submission-time").textContent = formatElapsedMs(officialElapsedMs);
    S("submission-dialog").showModal();
  }catch(e){
    logErr(e.message);
    if (!hasSubmitted) startTimer(false);
  }
  finally {
    isSubmitting = false;
    updateSubmitState();
  }
}

function computePercent(user, sol){
  const U = user.toUpperCase();
  const S = sol.toUpperCase();
  let total = 0, correct = 0;

  for (let i = 0; i < S.length; i++) {
    if (S[i] === "#") continue;   // skip blocks

    total++;

    // count only real letters that match
    if (U[i] !== "." && U[i] === S[i]) {
      correct++;
    }
  }

  return total ? Math.round(100 * correct / total) : 0;
}

function showPuzzle() {
  if (practiceMode) document.title = `${puzzle.title || "Practice puzzle"} · BMB Weekly Crossword`;
  S("overlay").style.display = "none";
  S("play").inert = false;
  document.body.classList.add("game-active");
  if (practiceMode) document.body.classList.add("practice-active");
  requestAnimationFrame(() => applyPhoneWidthSizing(puzzle.rows, puzzle.cols));
}

function clearPracticeMark(cell) {
  if (!practiceMode) return;
  cell.classList.remove("practice-incorrect");
  S("result").textContent = "";
}

function checkPracticeLetters() {
  if (!practiceMode || !puzzle) return;
  let filled = 0;
  let incorrect = 0;
  const solution = puzzle.solutionString.toUpperCase();
  document.querySelectorAll("#grid .cell").forEach(cell => {
    const letter = cell.textContent;
    const index = Number(cell.dataset.r) * puzzle.cols + Number(cell.dataset.c);
    const wrong = Boolean(letter && letter !== solution[index]);
    cell.classList.toggle("practice-incorrect", wrong);
    if (letter) filled++;
    if (wrong) incorrect++;
  });
  const result = S("result");
  if (incorrect) {
    result.textContent = incorrect === 1 ? "1 incorrect letter is marked." : `${incorrect} incorrect letters are marked.`;
  } else if (!filled) {
    result.textContent = "Enter a letter to check it.";
  } else {
    result.textContent = isGridFullyFilled() ? "Puzzle solved!" : "All entered letters are correct.";
  }
}

function showPracticeLinks(archive) {
  const list = S("practice-list");
  for (const entry of archive) {
    if (!/^[A-Za-z0-9_-]+$/.test(entry.id || "")) continue;
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = `?practice=${encodeURIComponent(entry.id)}`;
    link.textContent = entry.title || entry.id;
    item.append(link);
    list.append(item);
  }
  S("practice-options").hidden = !list.children.length;
}

// ===== Init =====
async function init() {
  initTextSettings();
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get("p") || params.get("puzzle") || params.get("puzzles");
  const directWeek = fromUrl?.trim();
  const manifest = await loadManifest().catch(error => {
    console.warn("Puzzle manifest unavailable:", error.message);
    return {};
  });
  const archive = Array.isArray(manifest.archive) ? manifest.archive : [];
  showPracticeLinks(archive);

  if (practiceMode) {
    const id = params.get("practice");
    const entry = archive.find(item => item.id === id);
    S("entry-title").textContent = "Practice crossword";
    S("show-challenge").hidden = true;
    S("practice-recovery").hidden = false;
    try {
      if (!entry) throw new Error("Choose an available past puzzle.");
      puzzle = await loadPuzzleJson(id);
      if (!puzzle.solutionString) {
        const released = await post("getReleasedSolution", { weekId: id });
        if (released.rows !== puzzle.rows || released.cols !== puzzle.cols ||
            typeof released.solutionString !== "string" || released.solutionString.length !== puzzle.rows * puzzle.cols) {
          throw new Error("Released practice answer key does not match the puzzle.");
        }
        puzzle.solutionString = released.solutionString;
      }
      S("practice-home").hidden = false;
      if (manifest.default) {
        S("practice-home").href = `?puzzles=${encodeURIComponent(manifest.default)}`;
      }
      S("pause").hidden = true;
      S("submit").hidden = true;
      S("practice-check").hidden = false;
      S("practice-check").onclick = checkPracticeLetters;
      buildGrid(puzzle.layout);
      showPuzzle();
    } catch (error) {
      logErr(error.message);
    }
  } else {
    CFG.weekId = directWeek || manifest.default || "";
    const details = Array.isArray(manifest.puzzles)
      ? manifest.puzzles.find(item => item.id === CFG.weekId)
      : null;
    if (details?.title) S("entry-title").textContent = details.title;
    if (details?.guestLab) {
      const credit = S("guest-credit");
      credit.textContent = `Guest puzzle by ${details.guestLab}.`;
      credit.hidden = false;
    }
    if (CFG.weekId) {
      S("show-challenge").disabled = false;
      S("show-challenge").textContent = directWeek ? `Enter the ${directWeek} challenge` : "Enter this week’s challenge";
    } else {
      logErr("Open the current challenge from your weekly email.");
    }
    S("show-challenge").onclick = () => {
      S("entry-options").hidden = true;
      S("challenge-form").hidden = false;
      S("f-name").focus();
    };
    S("challenge-back").onclick = () => {
      if (isStartingAttempt) return;
      S("challenge-form").hidden = true;
      S("entry-options").hidden = false;
      S("overlayMsg").textContent = "";
      S("show-challenge").focus();
    };
    S("challenge-form").onsubmit = event => {
      event.preventDefault();
      beginFlow();
    };
    if (CFG.weekId) {
      // Warm the grid while players choose a mode or fill in the form.
      // Begin retries the same puzzle if this fetch fails.
      loadPuzzleJson(CFG.weekId).then(loaded => {
        if (puzzle || isStartingAttempt) return;
        puzzle = loaded;
        buildGrid(puzzle.layout);
      }).catch(error => console.warn("Preload failed:", error.message));
    }
  }
  buildKeys();

  S("toggle").onclick = () => {
    if (!puzzle || paused) return;

    isAcross = !isAcross;

    updateDirectionButton();

    if (puzzle) {
      setActiveWord(puzzle, curR, curC);
    }
  };

  updateDirectionButton();
  const nextWordBtn = S("next-word");
  if (nextWordBtn) nextWordBtn.onclick = jumpToNextWord;
  const clearWordBtn = S("clear-word");
  if (clearWordBtn) clearWordBtn.onclick = clearCurrentWord;
  const pauseBtn = S("pause");
  if (pauseBtn) {
  pauseBtn.onclick = () => paused ? resumeGame() : pauseGame();
  }
  S("submit").onclick = submitFlow;
  document.addEventListener("keydown", handlePhysicalKey);

  // Resize handling
  window.addEventListener('resize', () => {
    if (puzzle) applyPhoneWidthSizing(puzzle.rows, puzzle.cols);
    buildKeys();
    fitClueText(S("current-clue"));
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      if (puzzle) applyPhoneWidthSizing(puzzle.rows, puzzle.cols);
      fitClueText(S("current-clue"));
    });
  }
  console.log("App initialized");

  window.addEventListener("pagehide", () => {
    if (attemptId && currentEmail) saveProgress(currentEmail);
  });
}
document.addEventListener("DOMContentLoaded", init);

