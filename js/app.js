// xd500 — the librarian user interface. Plain JavaScript, no frameworks.
import {
  openLibraryFile, saveLibrary, saveProgram, makeProgram, programName, renameProgram,
  editInfo, invalidNameChars, programKey, NAME_LENGTH, newLibrary, isPlainTuning, sequenceOf, programFacts, initProgram, STEP_BEATS,
} from './korg.js';
import { withFavorites, parseStatus, globalDump } from './sysex.js';
import { panelSections, controlHtmlAt, writeControl, readControl, laneHtml, setMotionPoints, motionMax, isSwitchMotion, motionReadout } from './panel.js';
import {
  MODULES, moduleById, apiVersionRequest, moduleInfoRequest, slotStatusRequest, slotDataRequest, UFN,
  parseApiVersion, parseModuleInfo, parseSlotStatus, parseSlotData, crc32, hex, openUnitFile, bodyOf,
  buildUnitData, describeUnitData, looksLikeUnitData, slotDataMessage, clearSlotMessage, UNIT_WRITE_VARIANTS, platformName,
} from './units.js';
import { writeZip, readZip } from './zip.js';
import { MinilogueXD } from './midi.js';
import { VERSION, RELEASE } from './version.js';
import { icon, placeIcons } from './icons.js';
import {
  folderSupported, rememberedFolder, usableFolder, chooseFolder, writeFile, removeFile, subfolder, tidyBackups, storeValue, loadValue,
  rememberLibraryFile, rememberedLibraryFile, allowed, loadSettings, saveSettings, SETTINGS_FILE, forgetLibraryFile,
} from './folder.js';

// Page and code must be the same version. If a reload caught an update halfway (old page, new code),
// reload once instead of failing on buttons that aren't there.
{
  const pageVersion = document.querySelector('meta[name="xdlib-version"]')?.content;
  if (pageVersion !== VERSION) {
    let tried = false;
    try { tried = sessionStorage.getItem('xdlib-version-reload') === VERSION; sessionStorage.setItem('xdlib-version-reload', VERSION); } catch { /* ignore */ }
    if (!tried) { location.reload(); throw new Error('xd500: page and code differ, reloading'); }
  }
}

const BACKUP_SUBFOLDER = 'before-send';
const KEEP_BACKUPS = 10;

const $ = (id) => document.getElementById(id);
const SLOTS = 500;

// ---------------- state ----------------
let lib = null;            // { programs[], favorites[][] | null, entries, fileInformation, fileName }
let loadedIds = [];        // program id per slot when the library was opened/saved (for "changed" dots)
let tray = [];             // programs collected from dropped files
let traySel = new Set();   // picked sounds in the tray
let trayAnchor = null;
let selection = new Set(); // selected slot indices
let anchor = null;         // for shift-click ranges
let mode = 'insert';       // drag mode: insert | swap
let dirty = false;
let waitingLibrary = null;   // your remembered library file, if the browser still needs permission to open it
let locked = new Set();    // slots on the XD that xd500 never overwrites (kept in xdlib-settings.json)
let settings = {};
let synthKnown = null;      // what's on the synth: { programs: Uint8Array[500], favorites, global, scales, octaves, at } from the last pull/send
// The XD's contents as last read are kept in this browser, so a reload or reconnect still knows what's on the XD.
// `at` says when it was read; the XD can change by hand since, so Send reads the slots it writes again first.
const XD_KEY = 'xdKnown';
let rememberTimer = null;
function rememberSynth() {
  clearTimeout(rememberTimer);
  rememberTimer = setTimeout(() => { if (synthKnown) storeValue(XD_KEY, synthKnown); }, 1500);
}
const readAt = (t) => {
  const d = new Date(t);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${time}`;
};

// ---------------- Library | XD ----------------
// Library = the working copy you edit. XD = the 500 slots as the XD held them when last read (read-only).
// Both views mark the slots where the two differ and name the other version.
let viewXd = false;
let xdCache = [];
/** The XD's programs as program objects (rebuilt only where the XD's data changed). */
function xdPrograms() {
  if (!synthKnown) return [];
  synthKnown.programs.forEach((bin, i) => { if (xdCache[i]?.bin !== bin) xdCache[i] = makeProgram(bin); });
  return xdCache;
}
/** The program shown at slot i in the current view. */
const progAt = (i) => (viewXd ? xdPrograms()[i] : lib?.programs[i]);
/** The other version of slot i, when it differs: { p, label } or null. */
function otherAt(i) {
  if (!lib || !synthKnown) return null;
  const a = lib.programs[i], b = synthKnown.programs[i];
  if (!a || !b || sameBytes(a.bin, b)) return null;
  return viewXd ? { p: a, label: 'Library' } : { p: xdPrograms()[i], label: 'XD' };
}
function setView(xd) {
  if (xd && !synthKnown) return toast('Pull from the XD first: then this shows what is on it.', true);
  viewXd = xd;
  render();
  if (xd) showXdBanner();
}
// The XD view's note floats over the grid for a moment and fades out (it stays while the pointer is on it).
let bannerTimer = null;
function showXdBanner() {
  const b = $('xdBanner');
  b.hidden = false;
  b.classList.add('show');
  clearTimeout(bannerTimer);
  const fade = () => { bannerTimer = setTimeout(() => (b.matches(':hover') ? fade() : b.classList.remove('show')), 6000); };
  fade();
}
let undoStack = [];
let redoStack = [];
let drag = null;           // { from: 'grid'|'tray', indices: [] }
const xd = new MinilogueXD(); // USB connection to the synth

// ---------------- helpers ----------------
// ---------------- notification log ----------------
// Every notification is kept (in this browser) with date and time; the Log card under the status bar shows today's.
const LOG_KEY = 'xdlib-log';
const LOG_KEEP_DAYS = 14;
const LOG_MAX = 500;
let logEntries = [];
try { logEntries = JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch { logEntries = []; }
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const timeOf = (t) => new Date(t).toTimeString().slice(0, 8);
const niceDay = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** Add to the log. `details`: longer text (e.g. a MIDI trace) shown folded under the entry. */
function logNote(text, isError = false, details = '') {
  const now = Date.now();
  logEntries.push({ t: now, text, error: isError || undefined, details: details || undefined });
  const oldest = now - LOG_KEEP_DAYS * 864e5;
  logEntries = logEntries.filter((e) => e.t >= oldest).slice(-LOG_MAX);
  try { localStorage.setItem(LOG_KEY, JSON.stringify(logEntries)); } catch { /* full or blocked: the log still works for this session */ }
  renderLog();
}
const LOG_CLEARED_KEY = 'xdlib-log-cleared';
let logClearedAt = 0;
try { logClearedAt = Number(localStorage.getItem(LOG_CLEARED_KEY)) || 0; } catch { /* none */ }
/** Today's entries since the view was last cleared; everything with "show all". */
function logShown() {
  const today = dayOf(Date.now());
  return $('logAll').checked ? logEntries : logEntries.filter((e) => dayOf(e.t) === today && e.t > logClearedAt);
}
function logText(entries) {
  return entries.map((e) => `${dayOf(e.t)} ${timeOf(e.t)}  ${e.error ? '!' : '✓'}  ${e.text}${e.details ? `\n${e.details.replace(/^/gm, '    ')}` : ''}`).join('\n');
}
const logShut = () => $('logBody').classList.contains('shut');
function renderLog() {
  const today = logEntries.filter((e) => dayOf(e.t) === dayOf(Date.now()));
  const last = logEntries[logEntries.length - 1];
  $('logCard').hidden = false;
  $('logLast').textContent = last ? `${dayOf(last.t) === dayOf(Date.now()) ? '' : `${dayOf(last.t)} `}${timeOf(last.t)}  ${last.text}` : 'No notifications yet.';
  $('logLast').classList.toggle('logerr', !!last?.error);
  const fresh = today.filter((e) => e.t > logClearedAt).length;
  $('logCount').textContent = fresh === today.length ? `${today.length} today` : `${fresh} new · ${today.length} today`;
  if (logShut()) return;
  $('logDay').textContent = niceDay(Date.now());
  const list = $('logList');
  list.replaceChildren();
  const shown = logShown().slice().reverse(); // newest first
  if (!shown.length) {
    list.innerHTML = `<li class="empty">${logClearedAt && !$('logAll').checked ? 'Cleared. New notifications appear here; tick "show all" for the earlier ones.' : 'Nothing yet today.'}</li>`;
    return;
  }
  let day = '';
  for (const e of shown) {
    if ($('logAll').checked && dayOf(e.t) !== day) {
      day = dayOf(e.t);
      const sep = document.createElement('li');
      sep.className = 'daysep';
      sep.textContent = niceDay(e.t);
      list.append(sep);
    }
    const li = document.createElement('li');
    if (e.error) li.className = 'logerr';
    li.innerHTML = '<span class="when"></span><span class="mark"></span><span class="what"></span>';
    li.querySelector('.when').textContent = timeOf(e.t);
    li.querySelector('.when').title = `${dayOf(e.t)} ${timeOf(e.t)}`;
    li.querySelector('.mark').textContent = e.error ? '!' : '✓';
    li.querySelector('.what').textContent = e.text;
    if (e.details) {
      const d = document.createElement('details');
      d.innerHTML = '<summary>Details</summary><pre></pre>';
      d.querySelector('pre').textContent = e.details;
      li.append(d);
    }
    list.append(li);
  }
}
$('logHead').addEventListener('click', () => {
  const open = logShut();
  $('logBody').classList.toggle('shut', !open);
  $('logHead').setAttribute('aria-expanded', String(open));
  renderLog();
});
$('logAll').addEventListener('change', renderLog);
$('logCopy').addEventListener('click', async () => {
  const text = logText(logShown());
  try { await navigator.clipboard.writeText(text); toast.quiet = true; toast('Log copied to the clipboard.'); } catch { toast('Couldn\'t copy — select the text in the log instead.', true); }
});
$('logClear').addEventListener('click', () => {
  // Clears what's shown; the entries themselves stay (see "show all") until they are two weeks old.
  logClearedAt = Date.now();
  try { localStorage.setItem(LOG_CLEARED_KEY, String(logClearedAt)); } catch { /* this session only */ }
  $('logAll').checked = false;
  renderLog();
});
// The open log lies over the content: a click elsewhere or Esc closes it.
function closeLog() {
  if (logShut()) return;
  $('logBody').classList.add('shut');
  $('logHead').setAttribute('aria-expanded', 'false');
}
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#logCard')) closeLog(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeLog(); });

function toast(msg, isError = false, details = '') {
  if (toast.quiet) toast.quiet = false; else logNote(msg, isError, details);
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  // Over the status bar, just under the toolbar, so it doesn't cover the Panel's header
  t.style.top = `${document.querySelector('.topbar').getBoundingClientRect().bottom + 10}px`;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), isError ? 10000 : 5000);
}

const escapeHtml = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const slotLabel = (i) => String(i + 1).padStart(3, '0');
const clone = (p) => Object.assign(makeProgram(p.bin.slice(), p.infoRaw), p.pack ? { pack: p.pack } : {});
const keyOf = (p) => p._key || (p._key = programKey(p));

function favLabelMap() {
  const m = new Map();
  lib?.favorites?.forEach((bank, b) => bank.forEach((p, i) => {
    if (p) m.set(p, [...(m.get(p) || []), b * bank.length + i + 1]);
  }));
  return m;
}

function snapshot() {
  return {
    programs: lib.programs.slice(), favorites: lib.favorites?.map((b) => b.slice()) ?? null,
    scales: lib.scales?.slice() ?? null, octaves: lib.octaves?.slice() ?? null,
  };
}
function restore(s) {
  lib.programs = s.programs.slice();
  lib.favorites = s.favorites?.map((b) => b.slice()) ?? null;
  lib.scales = s.scales?.slice() ?? null;
  lib.octaves = s.octaves?.slice() ?? null;
}

// ---------------- favourites and tunings vs. the XD ----------------
const TUNING_KINDS = [['scale', 'scales'], ['octave', 'octaves']];
const tuningLabel = (kind, n) => `${kind === 'scale' ? 'User scale' : 'User octave'} ${n + 1}`;

/** The 16 favourites as program numbers (an empty favourite counts as program 1, as in Korg's files). */
function favNumbers() {
  if (!lib?.favorites) return null;
  const index = new Map(lib.programs.map((p, i) => [p, i]));
  return lib.favorites.flat().map((p) => (p && index.has(p) ? index.get(p) : 0));
}
function favoritesDiffer(synthFavs) {
  const mine = favNumbers();
  return !!(mine && synthFavs) && mine.some((n, k) => n !== synthFavs[k]);
}
/** Tunings in the library that differ from the XD: [{ kind, n }]. */
function tuningDiffs() {
  const out = [];
  if (!lib || !synthKnown) return out;
  for (const [kind, key] of TUNING_KINDS) {
    if (!lib[key] || !synthKnown[key]) continue;
    lib[key].forEach((t, n) => { if (synthKnown[key][n] && !sameBytes(t.bin, synthKnown[key][n])) out.push({ kind, n }); });
  }
  return out;
}
/** The synth's tunings in the shape newLibrary wants. */
const synthTunings = () => synthKnown && {
  scales: synthKnown.scales?.map((bin) => ({ bin })) ?? null,
  octaves: synthKnown.octaves?.map((bin) => ({ bin })) ?? null,
};

/** Run a change to the library with undo support. */
function commit(change) {
  if (!lib) return;
  const before = snapshot();
  const result = change();
  if (result === false) return;
  undoStack.push(before);
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
  dirty = true;
  render();
}
function undo() {
  if (!undoStack.length) return;
  redoStack.push(snapshot());
  restore(undoStack.pop());
  dirty = true;
  render();
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(snapshot());
  restore(redoStack.pop());
  dirty = true;
  render();
}

/** Put a program in a slot. A favourite that pointed at the old program now points at the new one. */
function setSlot(i, p) {
  const old = lib.programs[i];
  lib.programs[i] = p;
  if (lib.favorites) lib.favorites = lib.favorites.map((bank) => bank.map((f) => (f === old ? p : f)));
}

function download(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const safeFileName = (s) => (s.trim() || 'program').replace(/[\\/:*?"<>|]/g, '_');

// ---------------- opening files ----------------
// Entries are File objects, or { file, handle } when the browser gives us the file itself (so Save can write back).
async function openFiles(entries, targetSlot = null) {
  const collected = [];
  for (const entry of entries) {
    const file = entry && entry.file ? entry.file : entry;
    const handle = entry && entry.file ? entry.handle : null;
    const ext = file.name.split('.').pop().toLowerCase();
    if (['mnlgxdunit', 'prlgunit', 'ntkdigunit', 'syx'].includes(ext)) { await showUnitFile(file); continue; }
    if (!['mnlgxdlib', 'mnlgxdprog', 'mnlgxdpreset'].includes(ext)) {
      toast(`${file.name}: not a minilogue xd program or library file`, true);
      continue;
    }
    try {
      const data = await openLibraryFile(new Uint8Array(await file.arrayBuffer()), file.name);
      data.warnings.forEach((w) => toast(`${file.name}: ${w}`, true));
      if (data.kind === 'library') {
        if (dirty && !confirm('You have unsaved changes. Open the other library anyway?')) continue;
        loadLibrary(data, file.name, handle);
      } else {
        // From a sound pack: note where it came from, so it's still known once it sits in a slot.
        const author = data.preset?.author?.trim();
        collected.push(...data.programs.map((p) => {
          if (!p.pack || (p.programmer && p.comment)) return p;
          return editInfo(p, p.programmer || author || '', p.comment || `From ${p.pack}`);
        }));
      }
    } catch (err) {
      toast(`${file.name}: ${err.message}`, true);
    }
  }
  if (!collected.length) return;

  if (lib && targetSlot !== null) {
    placeOnSlots(collected, targetSlot, { freeOnly: isFree(lib.programs[targetSlot]) });
  } else {
    tray.push(...collected);
    renderTray();
    const packs = [...new Set(collected.map((p) => p.pack).filter(Boolean))];
    const from = packs.length === 1 ? ` from sound pack "${packs[0]}"` : '';
    toast(`${collected.length} program${collected.length > 1 ? 's' : ''}${from} added to the tray`);
  }
}

function loadLibrary(data, fileName, handle = null) {
  lib = { ...data, fileName, handle };
  if (handle) { rememberLibraryFile(handle); waitingLibrary = null; }
  if (lib.programs.length !== SLOTS) toast(`Library has ${lib.programs.length} programs (expected ${SLOTS})`, true);
  loadedIds = lib.programs.map((p) => p.id);
  if (typeof editBase !== 'undefined') editBase.clear();
  undoStack = [];
  redoStack = [];
  dirty = false;
  selection.clear();
  anchor = null;
  render();
  toast(`Opened ${fileName}`);
}

// ---------------- library operations ----------------
// ---------------- locked slots ----------------
// A locked slot keeps what the XD has there: xd500 won't move, overwrite, rename or send it.
const isLocked = (i) => locked.has(i);
const lockedIn = (indices) => indices.filter(isLocked);
function refuseLocked(indices, verb) {
  const hit = lockedIn(indices);
  if (!hit.length) return false;
  toast(`Slot${hit.length > 1 ? 's' : ''} ${hit.map(slotLabel).join(', ')} ${hit.length > 1 ? 'are' : 'is'} locked, so ${hit.length > 1 ? 'they' : 'it'} can't be ${verb}. Unlock first (L).`, true);
  return true;
}

async function setLocked(indices, on) {
  for (const i of indices) (on ? locked.add(i) : locked.delete(i));
  settings.lockedSlots = [...locked].sort((a, b) => a - b).map((i) => i + 1); // 1-based, as on the XD
  render();
  const toFile = await saveSettings(settings, { ask: true });
  const what = indices.length > 1 ? `${indices.length} slots` : `Slot ${slotLabel(indices[0])}`;
  toast(`${what} ${on ? 'locked: xd500 will never overwrite ' + (indices.length > 1 ? 'them' : 'it') + ' on the XD' : 'unlocked'}.` +
    (toFile ? '' : ` (Kept in this browser; ${SETTINGS_FILE} is written once a backup folder is set.)`));
}

async function readSettings() {
  const r = await loadSettings();
  settings = r.settings || {};
  locked = new Set((settings.lockedSlots || []).map((n) => n - 1).filter((i) => i >= 0 && i < SLOTS));
  render();
}

// A free slot holds the XD's empty "Init Program": safe to fill. (Ben's XD: 257 of them.)
const isFree = (p) => /^init program$/i.test(programName(p).trim()) || !programName(p).trim();

function placeOnSlots(programs, start, { freeOnly = false } = {}) {
  commit(() => {
    // Fill the free slots from `start` on; locked slots are stepped over.
    const targets = [];
    for (let i = start; i < lib.programs.length && targets.length < programs.length; i++) {
      if (!isLocked(i) && (!freeOnly || isFree(lib.programs[i]))) targets.push(i);
    }
    const n = targets.length;
    if (!n) { toast(`Slot ${slotLabel(start)} is locked — nothing placed.`, true); return false; }
    targets.forEach((t, k) => setSlot(t, clone(programs[k])));
    const skipped = lockedIn(Array.from({ length: targets[n - 1] - start + 1 }, (_, k) => start + k));
    const used = freeOnly ? targets[n - 1] - start + 1 - n - skipped.length : 0;
    const skipNote = (freeOnly && n > 1 ? ' into free slots' : '') + (used > 0 ? `, stepping over ${used} used slot${used > 1 ? 's' : ''}` : '')
      + (skipped.length ? ` (and locked ${skipped.map(slotLabel).join(', ')})` : '');
    if (n < programs.length) toast(`Only ${n} of ${programs.length} fit${freeOnly ? ' in the free slots' : ''} from slot ${slotLabel(start)} on${skipNote}`, true);
    else toast(`Placed ${n} program${n > 1 ? 's' : ''} from slot ${slotLabel(start)}${skipNote}`);
    selection = new Set(targets);
  });
}
function moveInsert(indices, target) {
  if (refuseLocked(indices, 'moved')) return;
  commit(() => {
    // Insert works on the unlocked slots only: locked slots stay where they are, the rest shifts around them.
    const free = lib.programs.map((_, i) => i).filter((i) => !isLocked(i));
    const pos = new Map(free.map((i, k) => [i, k]));
    const list = free.map((i) => lib.programs[i]);
    const sorted = [...indices].sort((a, b) => a - b).map((i) => pos.get(i));
    const t = free.filter((i) => i < target).length;
    const items = sorted.map((k) => list[k]);
    const rest = list.filter((_, k) => !sorted.includes(k));
    const at = t - sorted.filter((k) => k < t).length;
    if (sorted.every((k, n) => k === at + n)) return false; // nothing moves
    rest.splice(at, 0, ...items);
    free.forEach((i, k) => { lib.programs[i] = rest[k]; });
    selection = new Set(items.map((_, n) => free[at + n]));
  });
}
function moveSwap(indices, target) {
  if (refuseLocked(indices, 'moved')) return;
  const sorted = [...indices].sort((a, b) => a - b);
  const n = sorted.length;
  const start = Math.min(target, lib.programs.length - n);
  const targets = Array.from({ length: n }, (_, k) => start + k);
  if (targets.some((t) => indices.includes(t))) {
    if (n === 1) return; // dropped on itself
    if (lockedIn(targets).length) return refuseLocked(targets, 'swapped');
    toast('Selection overlaps the drop target — moved with Insert instead');
    return moveInsert(indices, target);
  }
  if (refuseLocked(targets, 'swapped')) return;
  commit(() => {
    const a = sorted.map((i) => lib.programs[i]);
    const b = targets.map((i) => lib.programs[i]);
    targets.forEach((t, k) => { lib.programs[t] = a[k]; });
    sorted.forEach((s, k) => { lib.programs[s] = b[k]; });
    selection = new Set(targets);
  });
}

function copyOnto(indices, target) {
  placeOnSlots([...indices].sort((a, b) => a - b).map((i) => lib.programs[i]), target);
}

function rename(i, name) {
  const p = lib.programs[i];
  if (name === programName(p)) return true;
  if (refuseLocked([i], 'renamed')) return false;
  try {
    const np = renameProgram(p, name);
    commit(() => setSlot(i, np));
    return true;
  } catch (err) {
    toast(err.message, true);
    return false;
  }
}

function assignFavorite(bank, pos, i) {
  if (!lib.favorites) return toast('This library has no favourites data', true);
  commit(() => { lib.favorites[bank][pos] = lib.programs[i]; });
  toast(`Favourite ${bank * 8 + pos + 1} → ${programName(lib.programs[i]) || slotLabel(i)}`);
}

// ---------------- saving ----------------
async function save(saveAs = false, { quiet = false } = {}) {
  if (!lib) return false;
  try {
    const bytes = await saveLibrary(lib);
    const name = lib.fileName.toLowerCase().endsWith('.mnlgxdlib') ? lib.fileName : `${lib.fileName}.mnlgxdlib`;
    if (window.showSaveFilePicker) {
      let handle = !saveAs && lib.handle && (await allowed(lib.handle, 'readwrite', true)) ? lib.handle : null;
      if (!handle) {
        try {
          const startIn = await rememberedFolder();
          handle = await window.showSaveFilePicker({
            suggestedName: name,
            ...(startIn ? { startIn } : {}),
            types: [{ description: 'minilogue xd library', accept: { 'application/octet-stream': ['.mnlgxdlib'] } }],
          });
        } catch (err) {
          if (err.name === 'AbortError') return false;
          throw err;
        }
      }
      const w = await handle.createWritable();
      await w.write(bytes);
      await w.close();
      lib.handle = handle;
      lib.fileName = handle.name;
      rememberLibraryFile(handle); // reopened next time xd500 starts
    } else {
      download(bytes, name);
    }
    dirty = false;
    loadedIds = lib.programs.map((p) => p.id);
    render();
    if (!quiet) toast(`Saved ${lib.fileName}`);
    return true;
  } catch (err) {
    toast(`Save failed: ${err.message}`, true);
    return false;
  }
}

async function exportProgram(p) {
  download(await saveProgram(p), `${safeFileName(programName(p))}.mnlgxdprog`);
}

// ---------------- rendering ----------------
function render() {
  $('welcome').hidden = !!lib;
  $('saveBtn').disabled = !lib;
  $('saveAsBtn').disabled = !lib;
  $('saveBtn').dataset.tip = lib?.handle ? `Save to ${lib.handle.name} (Ctrl+S)` : 'Save (Ctrl+S)';
  $('undoBtn').disabled = !undoStack.length;
  $('redoBtn').disabled = !redoStack.length;
  $('fileName').textContent = lib ? lib.fileName : 'no library open';
  $('fileName').classList.toggle('dirty', dirty);
  renderGrid();
  renderDetails();
  renderFavs();
  renderTunings();
  renderTray();
  renderSynth();
  renderStatus();
  renderPanel();
  if (viewXd && !synthKnown) viewXd = false;
  $('viewLib').classList.toggle('active', !viewXd);
  $('viewXd').classList.toggle('active', viewXd);
  $('viewLib').setAttribute('aria-checked', String(!viewXd));
  $('viewXd').setAttribute('aria-checked', String(viewXd));
  $('viewXd').classList.toggle('unknown', !synthKnown);
  $('viewXd').dataset.tip = synthKnown ? `The XD as read at ${readAt(synthKnown.at || Date.now())}: see what's on it (read-only)` : 'Pull from the XD first: then this shows what is on it';
}

// ---------------- panel view (step 1: view only) ----------------
// The selected program (or the picked tray sound) shown as the XD's front panel, in sections that slide open.
// The library shrinks to a list on the left, so you can step through programs while looking.
const PANEL_KEY = 'xdlib-panel';
let panelOn = false;
let listNarrow = false; // the list on the left shows slot numbers only
let sideHidden = false; // the right column is folded away
let panelTray = null; // index in the tray when a tray sound was picked last
let openCards = new Set(['vco']);
try {
  const saved = JSON.parse(localStorage.getItem(PANEL_KEY) || 'null');
  if (saved) { panelOn = !!saved.on; listNarrow = !!saved.narrow; sideHidden = !!saved.sideHidden; if (saved.open?.length) openCards = new Set(saved.open); }
} catch { /* fresh start */ }
const savePanel = () => { try { localStorage.setItem(PANEL_KEY, JSON.stringify({ on: panelOn, narrow: listNarrow, sideHidden, open: [...openCards] })); } catch { /* private mode */ } };

function panelProgram() {
  if (panelTray !== null && tray[panelTray]) return { p: tray[panelTray], where: `Tray${tray[panelTray].pack ? ` · ${tray[panelTray].pack}` : ''}` };
  const i = lib ? selectedIndex() : null;
  if (i === null) return null;
  const other = otherAt(i);
  return { p: progAt(i), where: `${viewXd ? 'XD' : 'Slot'} ${slotLabel(i)}`, other: other && { bin: other.p.bin, label: other.label, name: programName(other.p) } };
}

function renderPanel() {
  document.querySelector('.layout').classList.toggle('panelmode', panelOn);
  document.body.classList.toggle('panelmode', panelOn); // the toolbar hides what does nothing in the Panel
  document.querySelector('.layout').classList.toggle('listnarrow', panelOn && listNarrow);
  document.querySelector('.layout').classList.toggle('sidehidden', panelOn && sideHidden);
  $('sideBtn').innerHTML = icon(sideHidden ? 'sideOpen' : 'sideClose');
  $('sideBtn').dataset.tip = sideHidden ? 'Show the right column (Program, favourites, tunings, tray)' : 'Fold the right column away for more panel room';
  $('listBtn').innerHTML = icon(listNarrow ? 'panelOpen' : 'panelClose');
  $('listBtn').dataset.tip = listNarrow ? 'Show the program names in the list' : 'Make the list narrow (slot numbers only) for more panel room';
  $('panelBtn').classList.toggle('on', panelOn);
  $('panelBtn').setAttribute('aria-pressed', String(panelOn));
  $('pview').hidden = !panelOn;
  if (!panelOn) return;
  const cur = panelProgram();
  $('pEmpty').hidden = !!cur;
  $('cards').hidden = !cur;
  $('pName').textContent = cur ? programName(cur.p) || '(no name)' : '';
  $('pWhere').textContent = cur ? cur.where : '';
  $('cards').classList.toggle('editable', !!cur && !viewXd && panelTray === null && !isLocked(selectedIndex() ?? -1));
  {
    const i = !viewXd && panelTray === null && lib ? selectedIndex() : null;
    const base = i !== null ? editBase.get(i) : null;
    const can = !!base && lib.programs[i] !== base && !sameBytes(base.bin, lib.programs[i].bin);
    $('revertBtn').classList.toggle('off', !can); // always in view (greyed until there is something to revert)
    $('revertBtn').disabled = !can;
    // Snapshots, Save and Save as work on a library sound (not the XD view, a tray sound or a locked slot)
    const own = i !== null && !isLocked(i);
    $('pActs').classList.toggle('off', !own);
    if (own) renderSnaps(i);
    $('pSaveBtn').classList.toggle('unsaved', dirty);
    $('pSaveBtn').dataset.tip = dirty ? `Save: write the library, this sound included, to ${lib?.handle?.name || lib?.fileName || 'its file'} (Ctrl+S)` : 'Saved: nothing new to write to the library file';
  }
  $('pOther').hidden = !cur?.other;
  if (cur?.other) {
    const there = cur.other.label === 'XD' ? 'XD' : 'library';
    const named = cur.other.name !== programName(cur.p) ? ` (named ${cur.other.name || '(no name)'} there)` : '';
    $('pOtherText').textContent = `Differs from the ${there}`;
    $('pOtherTip').dataset.tip = `This sound differs from the ${there}${named}. Changed controls show the ${there} value in amber; sections with changes have •.`;
  }
  if (!cur) return;
  const secs = panelSections(cur.p.bin, cur.other, { selStep });
  queueMicrotask(markPlayStep);
  const box = $('cards');
  if (box.children.length !== secs.length) {
    box.replaceChildren(...secs.map((s) => {
      const card = document.createElement('section');
      card.className = 'pcard';
      card.dataset.card = s.id;
      card.innerHTML = '<button type="button" class="spine"><span class="stitle"></span><span class="ssum"></span></button><div class="pbody"><div class="pbodyin"></div></div>';
      return card;
    }));
  }
  let order = 0;
  secs.forEach((s, k) => {
    const card = box.children[k];
    card.classList.toggle('open', openCards.has(s.id));
    card.style.flexShrink = openCards.has(s.id) ? String(10 ** (2 * order++)) : '';
    card.classList.toggle('hasdiff', !!s.diff);
    card.querySelector('.stitle').textContent = s.title;
    card.querySelector('.ssum').textContent = s.summary;
    card.querySelector('.spine').setAttribute('aria-expanded', String(openCards.has(s.id)));
    // The second line of a value window (the other version's value) slides in and out instead of jumping:
    // start each new window in the state the old one had, then switch.
    const body = card.querySelector('.pbodyin');
    const before = new Map([...body.querySelectorAll('.knobctl[data-o] .readout small')].map((el) => [el.closest('.knobctl').dataset.o, { on: el.classList.contains('on'), text: el.textContent }]));
    const hadOther = new Set([...body.querySelectorAll('.rowother')].filter((el) => el.textContent).map((el) => el.dataset.k));
    body.innerHTML = s.html;
    // A setting's "XD …" value fades in when it appears (not again on every redraw).
    for (const el of body.querySelectorAll('.rowother')) if (el.textContent && !hadOther.has(el.dataset.k)) el.classList.add('fresh');
    for (const el of body.querySelectorAll('.knobctl[data-o] .readout small')) {
      const was = before.get(el.closest('.knobctl').dataset.o);
      if (!was) continue;
      const on = el.classList.contains('on');
      if (on === was.on) continue;
      if (!on) el.textContent = was.text;
      el.classList.toggle('on', was.on);
      void el.offsetHeight; // apply the old state before the new one, so the change animates
      el.classList.toggle('on', on);
    }
  });
}

function setPanel(on) {
  panelOn = on;
  savePanel();
  renderPanel();
  if ($('dupesOnly').checked || $('diffOnly').checked) renderGrid(); // those filters don't apply in the Panel
  if (on) $('grid').children[selectedIndex() ?? -1]?.scrollIntoView({ block: 'center' });
}
$('panelBtn').addEventListener('click', () => setPanel(!panelOn));

// ---- Snapshots of one sound: three quick memories to compare and go back to (as in the TASCAM app) ----
// Click an empty camera: remember the sound as it is now. Click a lit one: go back to it (one undo step; a connected
// XD plays it). Shift+click or right-click: take it again. The one the sound is on now glows. They last this session.
const soundSnaps = new Map(); // slot index → [bin | null] × 3
function renderSnaps(i) {
  const list = soundSnaps.get(i) || [];
  const now = lib.programs[i].bin;
  for (const b of document.querySelectorAll('#pActs .snap')) {
    const k = +b.dataset.snap, s = list[k];
    const on = !!s && sameBytes(s, now);
    b.classList.toggle('filled', !!s);
    b.classList.toggle('current', on);
    b.dataset.tip = s ? `Snapshot ${k + 1}: click to go back to it${on ? ' (the sound is on it now)' : ''}. Shift+click or right-click: take it again. Double-click: clear it.` : `Snapshot ${k + 1}: click to remember this sound as it is now`;
  }
}
function snapClick(k, retake) {
  const i = selectedIndex();
  if (i === null || viewXd || panelTray !== null || refuseLocked([i], 'changed')) return;
  const list = soundSnaps.get(i) || [null, null, null];
  soundSnaps.set(i, list);
  const name = programName(lib.programs[i]) || 'This sound';
  if (!list[k] || retake) {
    list[k] = new Uint8Array(lib.programs[i].bin);
    renderPanel();
    toast(`Snapshot ${k + 1} of ${name} taken.`);
    return;
  }
  if (sameBytes(list[k], lib.programs[i].bin)) { toast(`${name} is on snapshot ${k + 1} already.`); return; }
  const p = lib.programs[i];
  if (!editBase.has(i)) editBase.set(i, p);
  commit(() => setSlot(i, makeProgram(new Uint8Array(list[k]), p.infoRaw)));
  lastEdit = null;
  liveSend(list[k]);
  toast(`${programName(lib.programs[i]) || 'The sound'}: back to snapshot ${k + 1}. Undo (Ctrl+Z) brings the sound before it back.`);
}
let snapTimer = null;
$('pActs').addEventListener('click', (e) => {
  const b = e.target.closest('.snap');
  if (!b) return;
  clearTimeout(snapTimer);
  const k = +b.dataset.snap, shift = e.shiftKey;
  snapTimer = setTimeout(() => snapClick(k, shift), 230); // a double-click clears it instead
});
$('pActs').addEventListener('dblclick', (e) => {
  const b = e.target.closest('.snap');
  if (!b) return;
  clearTimeout(snapTimer);
  const i = selectedIndex();
  const list = i !== null ? soundSnaps.get(i) : null;
  const k = +b.dataset.snap;
  if (!list || !list[k]) return;
  list[k] = null;
  renderPanel();
  toast(`Snapshot ${k + 1} cleared.`);
});
$('pActs').addEventListener('contextmenu', (e) => {
  const b = e.target.closest('.snap');
  if (b) { e.preventDefault(); snapClick(+b.dataset.snap, true); }
});
$('pSaveBtn').addEventListener('click', () => { if (dirty) save(false); });
// Save to slot: a copy of the sound in another slot of the library (one undo step); the sound here stays as it is.
let slotFrom = null;
// The copy's name: the same name with a number added (Sharp Fifth → Sharp Fifth1; Pad2 → Pad3), the first one
// not used yet in the library, shortened to fit the XD's 12 characters.
function nextName(name) {
  const m = name.match(/^(.*?)(\d*)$/);
  const used = new Set(lib.programs.map((p) => programName(p)));
  for (let k = m[2] ? Number(m[2]) + 1 : 1; k < 10000; k++) {
    const n = String(k);
    const cand = m[1].slice(0, NAME_LENGTH - n.length).trimEnd() + n;
    if (!used.has(cand)) return cand;
  }
  return name;
}
function slotCheck() {
  const n = Number($('slotInput').value);
  const t = Number.isInteger(n) && n >= 1 && n <= 500 ? n - 1 : null;
  const name = $('slotName').value;
  const bad = invalidNameChars(name);
  let note = '', ok = false;
  if (!name.trim()) note = 'Give the copy a name.';
  else if (bad.length) note = `The XD can't show: ${bad.join(' ')}`;
  else if (t === null) note = 'Choose a slot from 1 to 500.';
  else if (t === slotFrom) note = 'That is the slot this sound is in.';
  else if (isLocked(t)) note = `Slot ${slotLabel(t)} is locked. Unlock it first (L).`;
  else { ok = true; const p = lib.programs[t]; note = isFree(p) ? `Slot ${slotLabel(t)} is free.` : `Slot ${slotLabel(t)} holds ${programName(p) || '(no name)'}: it will be replaced (undo brings it back).`; }
  $('slotNote').textContent = note;
  $('slotNote').classList.toggle('error', !ok);
  $('slotGo').disabled = !ok;
}
$('pSaveAsBtn').addEventListener('click', () => {
  const i = selectedIndex();
  if (i === null || viewXd || panelTray !== null) return;
  slotFrom = i;
  let t = null; // suggest the next free slot after this one
  for (let k = 1; k < 500 && t === null; k++) { const j = (i + k) % 500; if (isFree(lib.programs[j]) && !isLocked(j)) t = j; }
  $('slotBoxText').textContent = `Puts a copy of ${programName(lib.programs[i]) || 'this sound'} (slot ${slotLabel(i)}) in another slot. The sound here stays as it is.`;
  $('slotInput').value = t === null ? '' : t + 1;
  $('slotName').value = nextName(programName(lib.programs[i]) || 'Sound');
  slotCheck();
  $('slotBox').showModal();
  $('slotName').select();
});
$('slotInput').addEventListener('input', slotCheck);
$('slotName').addEventListener('input', slotCheck);
$('slotName').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('slotGo').disabled) { e.preventDefault(); $('slotGo').click(); } });
$('slotInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('slotGo').disabled) { e.preventDefault(); $('slotGo').click(); } });
$('slotCancel').addEventListener('click', () => $('slotBox').close());
$('slotGo').addEventListener('click', () => {
  const t = Number($('slotInput').value) - 1;
  $('slotBox').close();
  if (slotFrom === null || t === slotFrom || refuseLocked([t], 'overwritten')) return;
  const was = lib.programs[t];
  const name = $('slotName').value;
  let copy;
  try { copy = renameProgram(clone(lib.programs[slotFrom]), name); } catch (err) { return toast(err.message, true); }
  commit(() => setSlot(t, copy));
  toast(`${name} saved to slot ${slotLabel(t)}${isFree(was) ? '' : ` (it replaced ${programName(was) || '(no name)'})`}. Undo (Ctrl+Z) takes it back.`);
});
$('revertBtn').addEventListener('click', () => {
  const i = selectedIndex();
  const base = i !== null ? editBase.get(i) : null;
  if (!base || refuseLocked([i], 'changed')) return;
  commit(() => setSlot(i, base));
  liveSend(base.bin);
  toast(`${programName(base) || 'The sound'} is back to how it was before your changes in the Panel. Undo (Ctrl+Z) brings your changes back.`);
});
$('sideBtn').addEventListener('click', () => { sideHidden = !sideHidden; savePanel(); renderPanel(); });
$('listBtn').addEventListener('click', () => {
  listNarrow = !listNarrow;
  savePanel();
  renderPanel();
  $('grid').children[selectedIndex() ?? -1]?.scrollIntoView({ block: 'center' });
});
// A click on a section's spine slides it open (and the others shut); Ctrl- or Shift-click keeps the others open too.
$('cards').addEventListener('click', (e) => {
  const spine = e.target.closest('.spine');
  if (!spine) return;
  const id = spine.parentElement.dataset.card;
  if (e.ctrlKey || e.metaKey || e.shiftKey) {
    if (openCards.has(id) && openCards.size > 1) openCards.delete(id); else openCards.add(id);
  } else openCards = new Set([id]);
  savePanel();
  renderPanel();
});
// ---------------- controlling the panel ----------------
// Turn a knob (drag up/down, or the mouse wheel; Shift = fine), click a switch position or an LED. The change goes into
// the library's program (undo works: one step per turn of a knob) and, with the XD connected, straight to the XD's
// edit buffer so you hear it at once. Nothing is stored on the XD until you Send.
let lastEdit = null; // { i, o, t } — wheel turns of the same knob within a moment count as one undo step
// Revert: each sound as it was before its first change in the Panel (this session), to go back to in one step.
const editBase = new Map();
function editTarget() {
  if (viewXd) { toast('This is the XD as read. Switch to Library to change the sound.'); return null; }
  if (panelTray !== null) { toast('Sounds in the tray can be looked at here; drop one on a slot to change it.'); return null; }
  const i = lib ? selectedIndex() : null;
  if (i === null) return null;
  if (refuseLocked([i], 'changed')) return null;
  return i;
}
let liveBusy = false;
let livePending = null;
let xdHolds = null; // the program data in the XD's edit buffer, as far as xd500 knows (null: not known)
// A change that the XD's own knobs and switches can make goes as control changes (CC): the XD takes them while a
// note sounds. Anything else (menu settings, sequence, name) needs the whole program in the edit buffer, which
// makes the XD cut the note. Returns the CCs, [] for no change, or null when a full send is needed.
function ccFor(prev, bin) {
  if (!prev || synthKnown?.global?.[20] === 0) return null; // the XD's "MIDI Rx CC" is off
  const covered = new Set();
  const out = [];
  for (const [cc, m] of Object.entries(XD_CC)) {
    const o = typeof m.o === 'function' ? m.o(bin) : m.o;
    const bytes = m.bits === 10 ? [o, o + 1] : [o];
    if (typeof m.o === 'function' && (typeof m.o === 'function' ? m.o(prev) : o) !== o) continue; // its place moved with a type change
    if (!bytes.some((x) => prev[x] !== bin[x])) continue;
    bytes.forEach((x) => covered.add(x));
    if (m.bits === 10) {
      const v = bin[o] | (bin[o + 1] << 8);
      out.push([63, v & 7], [Number(cc), v >> 3]); // the XD expects the lowest 3 bits first, in CC 63
    } else {
      const n = typeof m.n === 'function' ? m.n(bin) : m.n;
      // n positions: the middle of each position's band of 0–127 (Korg's note 6)
      out.push([Number(cc), n ? Math.min(127, Math.floor(((bin[o] - (m.base || 0)) + 0.5) * 128 / n)) : Math.min(127, bin[o])]);
    }
  }
  for (let k = 0; k < bin.length; k++) if (prev[k] !== bin[k] && !covered.has(k)) return null;
  return out;
}
/** Let the XD play this program data (its edit buffer; not stored). Sends the latest only, one at a time. */
async function liveSend(bin) {
  if (!xd.connected) return;
  if (!liveBusy) {
    const cc = ccFor(xdHolds, bin);
    if (cc) { if (cc.length) xd.sendCC(cc); xdHolds = bin.slice(); return; }
  }
  livePending = bin;
  if (liveBusy) return;
  liveBusy = true;
  while (livePending) {
    const b = livePending;
    livePending = null;
    try { await xd.audition(b); xdHolds = b.slice(); } catch { xdHolds = null; /* a missed update is followed by the next one */ }
  }
  liveBusy = false;
}

// Selecting a slot in xd500 switches the XD to it (like turning its program knob), so you hear it at once. When the
// library's version differs from what the XD holds there (or that isn't known), the library's version goes to the
// edit buffer after it (not stored). While a sequence runs, it goes on with the newly selected sound.
let xdFollowTimer = null;
let xdFollowed = null;
let fromXdSelect = false; // the selection came from the XD itself: nothing to send back
function xdFollow() {
  if (!xd.connected || !lib) return;
  const i = selectedIndex();
  if (i === null || i === xdFollowed) return;
  xdFollowed = i;
  if (fromXdSelect) { xdHolds = synthKnown?.programs[i]?.slice() ?? null; return; }
  clearTimeout(xdFollowTimer);
  xdFollowTimer = setTimeout(async () => { // arrow keys or a quick scroll: only where it lands
    if (selectedIndex() !== i || !xd.connected) return;
    const p = viewXd ? null : progAt(i);
    const same = viewXd || (synthKnown && p && sameBytes(p.bin, synthKnown.programs[i]));
    try {
      xd.selectProgram(i);
      xdHolds = synthKnown?.programs[i]?.slice() ?? null;
      if (!same && p) { await new Promise((r) => setTimeout(r, 120)); if (selectedIndex() === i) await liveSend(p.bin.slice()); }
      if (xd.playing === 'seq' && playingNow) { playingNow = { ...playingNow, p: viewXd ? playingNow.p : p, slot: i }; markPlayStep(); }
    } catch { /* the next selection tries again */ }
  }, 150);
}
function applyEdit(i, bin, o, merge, fromXd = false) {
  const p = lib.programs[i];
  if (!editBase.has(i)) editBase.set(i, p);
  const np = makeProgram(bin, p.infoRaw);
  const now = Date.now();
  if (merge && lastEdit && lastEdit.i === i && lastEdit.o === o && now - lastEdit.t < 900) {
    setSlot(i, np); dirty = true; render();
  } else {
    commit(() => setSlot(i, np));
  }
  lastEdit = { i, o, t: now };
  if (!fromXd) liveSend(bin); // a change made on the XD is there already
  else xdHolds = bin.slice();
}

// ---------------- the XD's own knobs ----------------
// With the Panel open on a library slot, turning a knob or flipping a switch on the XD changes that sound in xd500
// too (the XD sends control changes, "MIDI Tx CC" on, its default); undo and Revert work as for changes made here.
// Choosing a program on the XD selects that slot ("MIDI Tx Prog Chg" on).
// CC number → where the value lives: 10-bit knobs (the XD first sends the lowest 3 bits with CC 63), or a choice of
// n positions spread over 0–127. Some depend on the multi engine or mod FX type.
const XD_CC = {
  5: { o: 17, max: 127 },
  16: { o: 66, bits: 10 }, 17: { o: 68, bits: 10 }, 18: { o: 70, bits: 10 }, 19: { o: 72, bits: 10 },
  20: { o: 74, bits: 10 }, 21: { o: 76, bits: 10 }, 22: { o: 78, bits: 10 }, 23: { o: 80, n: 3 },
  24: { o: 83, bits: 10 }, 26: { o: 85, bits: 10 }, 27: { o: 19, bits: 10 }, 28: { o: 95, bits: 10 }, 29: { o: 97, bits: 10 },
  33: { o: 58, bits: 10 }, 34: { o: 24, bits: 10 }, 35: { o: 30, bits: 10 }, 36: { o: 26, bits: 10 }, 37: { o: 32, bits: 10 },
  39: { o: 54, bits: 10 }, 40: { o: 56, bits: 10 }, 41: { o: 36, bits: 10 }, 43: { o: 60, bits: 10 }, 44: { o: 62, bits: 10 },
  48: { o: 23, n: 4 }, 49: { o: 29, n: 4 }, 50: { o: 22, n: 3 }, 51: { o: 28, n: 3 }, 53: { o: 38, n: 3 },
  54: { o: (b) => [42, 44, 46][b[38]] ?? 42, bits: 10 }, 56: { o: 87, n: 3 }, 57: { o: 81, n: 3 }, 58: { o: 82, n: 3 },
  80: { o: 34, n: 2 }, 81: { o: 35, n: 2 }, 83: { o: 65, n: 3 }, 84: { o: 64, n: 3 },
  88: { o: 89, n: 5, base: 1 }, 89: { o: 100, n: 20 }, 90: { o: 106, n: 18 },
  92: { o: 88, n: 2 }, 93: { o: 99, n: 2 }, 94: { o: 105, n: 2 },
  96: { o: (b) => [90, 91, 92, 93, 94][b[89] - 1] ?? 90, n: (b) => [8, 3, 8, 8, 16][b[89] - 1] ?? 8 },
  103: { o: (b) => [39, 40, 41][b[38]] ?? 39, n: (b) => [4, 16, 16][b[38]] ?? 4 },
  104: { o: (b) => [48, 50, 52][b[38]] ?? 48, bits: 10 },
  105: { o: 101, bits: 10 }, 106: { o: 103, bits: 10 }, 107: { o: 151, bits: 10 }, 108: { o: 107, bits: 10 }, 109: { o: 109, bits: 10 }, 110: { o: 153, bits: 10 },
};
// When the XD plays its own sequence (its PLAY button), it sends Start, clock and Stop (with "En/Rx Transport" on):
// the Panel lights the step that sounds, for the selected program.
let xdSeq = null; // { tick } while the XD's sequencer runs by itself
xd.onRealtime = (b) => {
  if (xd.clockTimer) { // xd500 runs the clock: PLAY on the XD stops it
    if (b === 0xfc) { xd.hush(); renderSynth(); markPlayStep(); }
    return;
  }
  const i = lib ? selectedIndex() : null;
  if (b === 0xfa) {
    // The XD started its own sequence: xd500's Play buttons show Stop (and stop it)
    xdSeq = { tick: 0 };
    xd.hush();
    xd.xdRunning = true;
    xd.onStep = (n) => { if (n === null) { xdSeq = null; playStep = null; markPlayStep(); } }; // Stop in xd500
    xd.playing = 'seq';
    playingNow = i !== null ? { p: viewXd ? null : progAt(i), what: 'seq', slot: i } : null;
    renderSynth();
  } else if (b === 0xfc) {
    xdSeq = null; playStep = null;
    if (xd.xdRunning) { xd.xdRunning = false; xd.playing = false; playingNow = null; renderSynth(); }
    markPlayStep();
    return;
  }
  else if (b === 0xfb) { xdSeq = xdSeq || { tick: 0 }; return; }
  if (!xdSeq || i === null) return;
  const bin = viewXd ? synthKnown?.programs[i] : progAt(i)?.bin;
  if (!bin) return;
  const tps = Math.round(24 * (STEP_BEATS[bin[167]] || 0.25));
  if (b === 0xf8) xdSeq.tick++;
  const t = b === 0xfa ? 0 : xdSeq.tick;
  if (t % tps !== 0) return;
  const s = sequenceOf(bin);
  if (!s) return;
  playStep = { slot: i, k: s.index[(t / tps) % s.index.length] };
  markPlayStep();
};
let xdLsb = null; // the lowest 3 bits of the next 10-bit value
let xdBank = 0; // bank select before a program change
let xdPending = null; // { i, bin, o } waiting for the next frame (the XD sends many changes a second)
xd.onControl = (d) => {
  const kind = d[0] & 0xf0;
  if (kind === 0xc0) {
    const slot = xdBank * 100 + d[1];
    if (!lib || slot >= SLOTS) return;
    selection = new Set([slot]);
    anchor = slot;
    fromXdSelect = true;
    try { updateSelection(); } finally { fromXdSelect = false; }
    $('grid').children[slot]?.scrollIntoView({ block: 'nearest' });
    return;
  }
  const [, cc, vv] = d;
  if (cc === 63) { xdLsb = vv & 7; return; }
  if (cc === 32) { xdBank = vv; return; }
  const map = XD_CC[cc];
  if (!map || !panelOn || viewXd || panelTray !== null || !lib) { xdLsb = null; return; }
  const i = selectedIndex();
  if (i === null || isLocked(i)) { xdLsb = null; return; }
  const bin = (xdPending && xdPending.i === i ? xdPending.bin : lib.programs[i].bin).slice();
  const o = typeof map.o === 'function' ? map.o(bin) : map.o;
  if (map.bits === 10) {
    const v = (vv << 3) | (xdLsb ?? (vv >> 4)); // without the low bits: spread over the range
    bin[o] = v & 0xff; bin[o + 1] = (v >> 8) & 0xff;
  } else {
    const n = typeof map.n === 'function' ? map.n(bin) : map.n;
    bin[o] = n ? (map.base || 0) + Math.round((vv * (n - 1)) / 127) : Math.min(vv, map.max ?? 127);
  }
  xdLsb = null;
  if (!xdPending) requestAnimationFrame(() => { const p = xdPending; xdPending = null; if (p) applyEdit(p.i, p.bin, `xd${p.o}`, true, true); });
  xdPending = { i, bin, o };
};
const atOf = (el) => ({ o: Number(el.dataset.o), n: Number(el.dataset.n), base: Number(el.dataset.base) || 0 });
function redrawControl(el, bin) {
  const html = controlHtmlAt(bin, Number(el.dataset.o));
  if (!html) return;
  const t = document.createElement('template');
  t.innerHTML = html;
  el.innerHTML = t.content.firstElementChild.innerHTML;
}
$('cards').addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.knobctl[data-o]');
  if (!el || e.button !== 0) return;
  const i = editTarget();
  if (i === null) return;
  e.preventDefault();
  const at = atOf(el);
  const max = Number(el.dataset.max);
  const min = Number(el.dataset.min) || 0;
  const stepOf = Number(el.dataset.step) || 0, fineOf = Number(el.dataset.fine) || 1;
  const bin = lib.programs[i].bin.slice();
  const start = readControl(bin, at);
  const y0 = e.clientY;
  let value = start;
  el.setPointerCapture(e.pointerId);
  el.classList.add('turning');
  const move = (ev) => {
    let v;
    if (stepOf) {
      // A stepped knob (the tempo): one step per 3 px, landing on whole steps; Shift for the fine ones.
      const st = ev.shiftKey ? fineOf : stepOf;
      const n = Math.round((y0 - ev.clientY) / 3);
      v = ev.shiftKey ? start + n * st : Math.round(start / st) * st + n * st;
      v = Math.max(min, Math.min(max, v));
    } else {
      const speed = ev.shiftKey ? (max - min) / 1000 : (max - min) / 180; // a full turn in about 180 px, Shift for fine steps
      v = Math.max(min, Math.min(max, Math.round(start + (y0 - ev.clientY) * speed)));
    }
    if (v === value) return;
    value = v;
    writeControl(bin, at, v);
    redrawControl(el, bin);
    liveSend(bin.slice());
  };
  const up = () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.classList.remove('turning');
    if (value !== start) applyEdit(i, bin, at.o, false);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
});
// Double-click a knob: back to the value this sound had before its first change (as Revert, for one knob).
$('cards').addEventListener('dblclick', (e) => {
  const el = e.target.closest('.knobctl[data-o]');
  if (!el) return;
  const i = editTarget();
  if (i === null) return;
  const at = atOf(el);
  const base = editBase.get(i);
  const bin = lib.programs[i].bin.slice();
  if (!base || readControl(base.bin, at) === readControl(bin, at)) return;
  writeControl(bin, at, readControl(base.bin, at));
  applyEdit(i, bin, at.o, false);
});
$('cards').addEventListener('wheel', (e) => {
  const el = e.target.closest('.knobctl[data-o]');
  if (!el) return;
  e.preventDefault();
  const i = editTarget();
  if (i === null) return;
  const at = atOf(el);
  const max = Number(el.dataset.max);
  const min = Number(el.dataset.min) || 0;
  const bin = lib.programs[i].bin.slice();
  const cur = readControl(bin, at);
  const dir = e.deltaY < 0 ? 1 : -1;
  let v;
  if (el.dataset.step) {
    // A stepped knob (the tempo): to the next whole step, Shift for the fine ones.
    const st = e.shiftKey ? Number(el.dataset.fine) || 1 : Number(el.dataset.step);
    v = dir > 0 ? Math.floor(cur / st) * st + st : Math.ceil(cur / st) * st - st;
  } else {
    const step = e.shiftKey ? 1 : Math.max(1, Math.round((max - min) / 64));
    v = cur + dir * step;
  }
  v = Math.max(min, Math.min(max, v));
  if (v === readControl(bin, at)) return;
  writeControl(bin, at, v);
  applyEdit(i, bin, at.o, true);
}, { passive: false });
$('cards').addEventListener('click', (e) => {
  const li = e.target.closest('.swctl[data-o] li[data-i]');
  const ledEl = !li && e.target.closest('.ledctl[data-o]');
  if (!li && !ledEl) return;
  const el = li ? li.closest('.swctl') : ledEl;
  const i = editTarget();
  if (i === null) return;
  const at = atOf(el);
  const bin = lib.programs[i].bin.slice();
  const v = li ? at.base + Number(li.dataset.i) : (bin[at.o] ? 0 : 1);
  if (bin[at.o] === v) return;
  writeControl(bin, at, v);
  applyEdit(i, bin, at.o, false);
});

// ---------------- editing the sequencer ----------------
// Steppers (◂ value ▸: click, Shift = big steps, or the wheel), lights that switch a bit (step on/off, Enable, Smooth,
// trigger), a step's notes, the lanes' parameter, Clear, and drawing a lane's values. Same rules as the knobs: one undo
// step per change, a connected XD gets the result in its edit buffer.
let selStep = null; // the step whose notes are open for editing
let playStep = null; // { slot, k }: the step that sounds now
/** Light the step that sounds, when the Panel shows the program that plays; and set the Panel's play button. */
const CLOCK_SOURCES = ['Auto (USB)', 'Auto (MIDI)', 'Internal'];
/** Read the XD's global settings (for Clock Source and En/Rx Transport) and mark them in the Sequencer card. */
let checkingXd = false;
async function checkXdSettings(say = false) {
  if (!xd.connected) { if (say) toast('Connect the XD first.', true); return; }
  if (checkingXd || xd.playing) return;
  checkingXd = true;
  try {
    const g = (await xd.readGlobal())?.bin;
    markPlayStep();
    if (say && g) {
      const ok = g[17] !== 2 && g[18] !== 0;
      toast(ok ? 'The XD is set up for Play: Clock Source and En/Rx Transport are right.' : `On the XD, set in GLOBAL: ${[g[17] === 2 && 'Clock Source to Auto (USB)', g[18] === 0 && 'En/Rx Transport to On'].filter(Boolean).join(' and ')}.`, !ok);
    }
  } catch (err) { if (say) toast(`Couldn't read the XD's settings: ${err.message}`, true); } finally { checkingXd = false; }
}
function markPlayStep() {
  // The XD's settings that Play needs, as last read from it
  const g = xd.lastGlobal?.bin || synthKnown?.global;
  if (!xd.lastGlobal && xd.connected && $('cards').querySelector('.seqnote')) queueMicrotask(() => checkXdSettings());
  const chk = $('cards').querySelector('.seqcheck');
  if (chk) chk.disabled = !xd.connected;
  const gl = $('cards').querySelector('.seqglobal');
  if (gl) gl.disabled = !xd.connected;
  for (const li of $('cards').querySelectorAll('.seqnote li[data-g]')) {
    const k = Number(li.dataset.g);
    const v = g && g.length > k ? g[k] : null;
    const ok = v === null ? null : k === 17 ? v !== 2 : v !== 0;
    li.classList.toggle('ok', ok === true);
    li.classList.toggle('bad', ok === false);
    li.querySelector('.gnow').textContent = v === null ? '' : ok ? ' ✓' : ` — now ${k === 17 ? CLOCK_SOURCES[v] ?? v : 'Off'}`;
  }
  const shown = panelOn && panelTray === null ? selectedIndex() : null;
  for (const li of $('cards').querySelectorAll('.stepgrid li.now')) li.classList.remove('now');
  if (playStep && playStep.slot === shown) $('cards').querySelector(`.stepgrid li[data-step="${playStep.k}"]`)?.classList.add('now');
  const btn = $('cards').querySelector('.seqplay');
  if (btn) {
    const on = xd.playing === 'seq' && playingNow && playingNow.slot === shown;
    btn.classList.toggle('on', !!on);
    if (btn.dataset.state !== String(!!on)) { // rebuilt only when it changes: a rebuild between press and release loses the click
      btn.dataset.state = String(!!on);
      btn.innerHTML = `${icon(on ? 'stop' : 'play')}<span>${on ? 'Stop' : 'Play'}</span>`;
    }
    btn.dataset.tip = on ? 'Stop the sequence (Space or Esc)' : (xd.connected ? 'Play this sequence on the XD, in a loop (Space)' : 'Connect the XD to play the sequence');
    btn.disabled = !xd.connected;
  }
}
function stepperValue(bin, el) {
  const o = Number(el.dataset.o), n = Number(el.dataset.n), mask = Number(el.dataset.mask);
  return n === 2 ? bin[o] | (bin[o + 1] << 8) : mask ? bin[o] & mask : bin[o];
}
function setStepper(bin, el, v) {
  const o = Number(el.dataset.o), n = Number(el.dataset.n), mask = Number(el.dataset.mask);
  if (n === 2) { bin[o] = v & 0xff; bin[o + 1] = (v >> 8) & 0xff; } else if (mask) bin[o] = (bin[o] & ~mask) | (v & mask); else bin[o] = v;
}
function nudge(el, dir, big) {
  const i = editTarget();
  if (i === null) return;
  const bin = lib.programs[i].bin.slice();
  const step = big ? Number(el.dataset.big) : Number(el.dataset.unit) || 1; // BPM: 1 per click, 10 with Shift
  const v = Math.max(Number(el.dataset.min), Math.min(Number(el.dataset.max), stepperValue(bin, el) + dir * step));
  if (v === stepperValue(bin, el)) return;
  setStepper(bin, el, v);
  applyEdit(i, bin, `st${el.dataset.o}`, true);
}
$('cards').addEventListener('click', (e) => {
  const arrow = e.target.closest('.stepper button');
  if (arrow) return nudge(arrow.parentElement, arrow.classList.contains('sup') ? 1 : -1, e.shiftKey);
  if (e.target.closest('.seqcheck')) { checkXdSettings(true); return; }
  if (e.target.closest('.seqglobal')) { if (xd.connected) $('globalBtn').click(); else toast('Connect the XD first.', true); return; }
  if (e.target.closest('.seqplay')) {
    const i = selectedIndex();
    if (i !== null && panelTray === null) play(progAt(i), i, 'seq');
    else if (panelTray !== null && tray[panelTray]) play(tray[panelTray], null, 'seq');
    return;
  }
  const act = e.target.closest('[data-act]');
  if (act && act.tagName !== 'SELECT') {
    const i = editTarget();
    if (i === null) return;
    const bin = lib.programs[i].bin.slice();
    const what = act.dataset.act;
    if (what === 'bit') {
      bin[Number(act.dataset.o)] ^= 1 << Number(act.dataset.bit);
    } else if (what === 'laneClear') {
      const s = Number(act.dataset.s);
      bin[174 + 2 * s] = 0; bin[175 + 2 * s] = 0; bin[182 + 2 * s] = 0; bin[183 + 2 * s] = 0;
      for (let k = 0; k < 16; k++) setMotionPoints(bin, k, s, [0, 0, 0, 0, 0]);
    } else if (what === 'noteDel') {
      const o = 190 + 52 * Number(act.dataset.k) + Number(act.dataset.v);
      bin[o] = 0; bin[o + 8] = 0; bin[o + 16] = 0;
    } else if (what === 'noteAdd') {
      const o = 190 + 52 * Number(act.dataset.k);
      const v = [0, 1, 2, 3, 4, 5, 6, 7].find((x) => !bin[o + 8 + x]);
      if (v === undefined) return;
      const last = [7, 6, 5, 4, 3, 2, 1, 0].find((x) => bin[o + 8 + x]);
      bin[o + v] = last !== undefined ? Math.min(127, (bin[o + last] & 0x7f) + 4) : 60; // a new note: above the last one, or middle C
      bin[o + 8 + v] = 100;
      bin[o + 16 + v] = 0x80 | bin[169]; // the default gate, triggered on this step
      bin[170 + (Number(act.dataset.k) >> 3)] |= 1 << (Number(act.dataset.k) & 7); // and the step plays
    } else return;
    applyEdit(i, bin, `${what}${act.dataset.o ?? ''}${act.dataset.bit ?? ''}${act.dataset.s ?? ''}`, false);
    return;
  }
  // A click on a step (not on its light) opens its notes, or closes them again.
  const cell = e.target.closest('.stepgrid li[data-step]');
  if (cell) {
    const k = Number(cell.dataset.step);
    selStep = selStep === k ? null : k;
    renderPanel();
  }
});
$('cards').addEventListener('wheel', (e) => {
  const el = e.target.closest('.stepper');
  if (!el) return;
  e.preventDefault();
  nudge(el, e.deltaY < 0 ? 1 : -1, e.shiftKey);
}, { passive: false });
// The mouse wheel steps through a list's choices (in the Panel and in Global settings) and moves a switch:
// wheel up = the next choice down the list, or one position up on a switch (the higher one, as on the XD).
function wheelSelect(e) {
  const sel = e.target.closest('select');
  if (!sel || sel.disabled) return;
  e.preventDefault();
  const opts = [...sel.options];
  let k = sel.selectedIndex;
  do k += e.deltaY > 0 ? 1 : -1; while (k >= 0 && k < opts.length && opts[k].disabled);
  if (k < 0 || k >= opts.length) return;
  sel.selectedIndex = k;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}
$('cards').addEventListener('wheel', (e) => {
  if (e.target.closest('select')) return wheelSelect(e);
  const el = e.target.closest('.swctl[data-o]');
  if (!el) return;
  e.preventDefault();
  const i = editTarget();
  if (i === null) return;
  const at = atOf(el);
  const bin = lib.programs[i].bin.slice();
  const v = bin[at.o] + (e.deltaY < 0 ? 1 : -1);
  if (v < at.base || v > at.base + Number(el.dataset.max)) return;
  writeControl(bin, at, v);
  applyEdit(i, bin, at.o, true);
}, { passive: false });
$('globalCols').addEventListener('wheel', (e) => { if (e.target.closest('select.gsel')) wheelSelect(e); }, { passive: false });
// Choices from a list (effect types, sub types, multi engine select)
$('cards').addEventListener('change', (e) => {
  const el = e.target.closest('select.psel[data-o]');
  if (!el) return;
  const i = editTarget();
  if (i === null) { renderPanel(); return; }
  const bin = lib.programs[i].bin.slice();
  bin[Number(el.dataset.o)] = Number(el.value);
  applyEdit(i, bin, `sel${el.dataset.o}`, false);
});
$('cards').addEventListener('change', (e) => {
  const sel = e.target.closest('select[data-act="laneParam"]');
  if (!sel) return;
  const i = editTarget();
  if (i === null) { renderPanel(); return; }
  const s = Number(sel.dataset.s);
  const id = Number(sel.value);
  const bin = lib.programs[i].bin.slice();
  if (!id) {
    bin[174 + 2 * s] = 0; bin[175 + 2 * s] = 0; bin[182 + 2 * s] = 0; bin[183 + 2 * s] = 0;
    for (let k = 0; k < 16; k++) setMotionPoints(bin, k, s, [0, 0, 0, 0, 0]);
  } else {
    // A new lane starts enabled and smooth, playing on no step yet: it changes nothing until you draw in it.
    if (!bin[175 + 2 * s]) { bin[174 + 2 * s] = isSwitchMotion(id) ? 1 : 3; bin[182 + 2 * s] = 0; bin[183 + 2 * s] = 0; }
    bin[175 + 2 * s] = id;
  }
  applyEdit(i, bin, `lane${s}`, false);
});
const laneReadout = Object.assign(document.createElement('div'), { className: 'lanereadout', hidden: true });
document.body.append(laneReadout);
// Drawing a lane: drag over it. Each step has 5 points (smooth lanes glide between them); without Smooth one value per step.
$('cards').addEventListener('pointerdown', (e) => {
  const svg = e.target.closest('svg.lgraph[data-s]');
  if (!svg || e.button !== 0) return;
  const i = editTarget();
  if (i === null) return;
  e.preventDefault();
  const s = Number(svg.dataset.s);
  const bin = lib.programs[i].bin.slice();
  const id = bin[175 + 2 * s];
  const max = motionMax(id);
  const smooth = !!(bin[174 + 2 * s] & 2) && !isSwitchMotion(id);
  const len = bin[166];
  const box = $('cards');
  box.setPointerCapture(e.pointerId);
  const paint = (ev) => {
    const g = $('cards').querySelector(`.lane[data-s="${s}"] svg.lgraph`);
    const r = g.getBoundingClientRect();
    const fx = Math.max(0, Math.min(0.9999, (ev.clientX - r.left) / r.width));
    const fy = Math.max(0, Math.min(1, (r.bottom - ev.clientY - r.height * 0.04) / (r.height * 0.92)));
    const k = Math.floor(fx * 16);
    if (k >= len) return;
    const v = Math.round(fy * max);
    const pts = (() => {
      const o = 190 + 52 * k + 24 + 7 * s;
      return [0, 1, 2, 3, 4].map((j) => (bin[o + j] << 2) | ((j < 4 ? bin[o + 5] >> (2 * j) : bin[o + 6]) & 3));
    })();
    if (smooth) pts[Math.round((fx * 16 - k) * 4)] = v; else pts.fill(v);
    setMotionPoints(bin, k, s, pts);
    bin[182 + 2 * s + (k >> 3)] |= 1 << (k & 7); // the lane plays on this step
    bin[172 + (k >> 3)] |= 1 << (k & 7); // and the step carries motion
    // The value under the pointer, in a backlit readout next to it.
    const ro = motionReadout(id, v);
    laneReadout.innerHTML = `<small>STEP ${k + 1} · ${escapeHtml(ro.name)}</small><b>${escapeHtml(ro.value)}</b>`;
    laneReadout.hidden = false;
    laneReadout.style.left = `${Math.min(innerWidth - laneReadout.offsetWidth - 8, ev.clientX + 14)}px`;
    laneReadout.style.top = `${Math.max(8, ev.clientY - laneReadout.offsetHeight - 12)}px`;
    const lane = $('cards').querySelector(`.lane[data-s="${s}"]`);
    const t = document.createElement('template');
    t.innerHTML = laneHtml(bin, s, len);
    lane.replaceWith(t.content.firstElementChild);
    liveSend(bin.slice());
  };
  paint(e);
  const move = (ev) => paint(ev);
  const up = () => {
    box.removeEventListener('pointermove', move);
    box.removeEventListener('pointerup', up);
    box.removeEventListener('pointercancel', up);
    laneReadout.hidden = true;
    applyEdit(i, bin, `draw${s}`, false);
  };
  box.addEventListener('pointermove', move);
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
});

// Tooltips inside the Panel's cards float above everything (the cards clip their content, so the usual tooltip
// would be cut off). Same look as all other tooltips.
const floatTip = Object.assign(document.createElement('div'), { className: 'floattip' });
document.body.append(floatTip);
let floatTimer = null;
$('cards').addEventListener('pointerover', (e) => {
  const el = e.target.closest('[data-tip]');
  clearTimeout(floatTimer);
  if (!el || !el.dataset.tip) { floatTip.classList.remove('show'); return; }
  floatTimer = setTimeout(() => {
    floatTip.textContent = el.dataset.tip;
    floatTip.classList.toggle('wide', el.dataset.tip.length > 40);
    const r = el.getBoundingClientRect();
    floatTip.style.left = '0px'; floatTip.style.top = '0px';
    floatTip.classList.add('show');
    const w = floatTip.offsetWidth;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const below = r.bottom + 9 + floatTip.offsetHeight < innerHeight;
    floatTip.style.left = `${left}px`;
    floatTip.style.top = `${below ? r.bottom + 9 : r.top - 9 - floatTip.offsetHeight}px`;
  }, 250);
});
$('cards').addEventListener('pointerleave', () => { clearTimeout(floatTimer); floatTip.classList.remove('show'); });
$('cards').addEventListener('pointerdown', () => { clearTimeout(floatTimer); floatTip.classList.remove('show'); });

/** Step the open section left or right ([ and ]). */
function stepCard(dir) {
  const ids = [...$('cards').children].map((c) => c.dataset.card);
  if (!ids.length) return;
  const at = ids.findIndex((id) => openCards.has(id));
  openCards = new Set([ids[(Math.max(at, 0) + dir + ids.length) % ids.length]]);
  savePanel();
  renderPanel();
}

// Status bar: where things stand, and the one obvious next step.
let statusDo = null;
function renderStatus() {
  const bar = $('statusbar');
  let text = '';
  let action = null; // [label, function]
  if (synthKnown) rememberSynth();
  if (lib && synthKnown) {
    const n = lib.programs.filter((p, i) => !sameBytes(p.bin, synthKnown.programs[i])).length;
    const extra = [favoritesDiffer(synthKnown.favorites) && 'favourites', tuningDiffs().length && 'tunings'].filter(Boolean);
    const asOf = ` (XD as read at ${readAt(synthKnown.at || Date.now())})`;
    if (n || extra.length) {
      const parts = [n && `${n} slot${n > 1 ? 's' : ''}`, ...extra].filter(Boolean);
      text = `${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')} in the library differ from the XD, marked •${asOf}.`;
      action = xd.connected ? ['Send changes', () => { selection.clear(); updateSelection(); $('sendBtn').click(); }] : ['Connect XD', () => $('connectBtn').click()];
    } else if (dirty) {
      text = `Everything is on the XD${asOf}. The library file isn't saved yet.`;
      action = ['Save library', save];
    } else {
      text = `✓ The XD and the library match${asOf}, and the file is saved.`;
    }
  } else if (lib && xd.connected) {
    text = 'Pull from the XD to see what\'s on it and compare.';
    action = ['Pull from XD', () => $('pullBtn').click()];
  } else if (lib && dirty) {
    text = 'The library has unsaved changes.';
    action = ['Save library', save];
  } else if (lib) {
    text = 'Connect the XD to compare, play or send programs.';
    action = ['Connect XD', () => $('connectBtn').click()];
  } else if (waitingLibrary) {
    text = `Your library: ${waitingLibrary.name}`;
    action = [`Open ${waitingLibrary.name}`, openWaitingLibrary];
  }
  bar.hidden = !text;
  $('statusText').textContent = text;
  $('statusAction').hidden = !action;
  if (action) $('statusAction').textContent = action[0];
  statusDo = action && action[1];
}
$('statusAction').addEventListener('click', () => statusDo && statusDo());

function slotElement(p, label, extraClass = '') {
  const li = document.createElement('li');
  li.className = `slot ${extraClass}`;
  li.draggable = true;
  li.innerHTML = '<div class="num"></div><div class="name"></div><div class="badges"></div>';
  li.querySelector('.num').textContent = label;
  li.querySelector('.name').textContent = programName(p) || '(no name)';
  return li;
}

function renderGrid() {
  const grid = $('grid');
  grid.replaceChildren();
  if (!lib) return;

  const q = $('search').value.trim().toLowerCase();
  const dupesOnly = $('dupesOnly').checked && !panelOn; // hidden in the Panel, so not applied there
  const counts = new Map();
  lib.programs.forEach((p) => counts.set(keyOf(p), (counts.get(keyOf(p)) || 0) + 1));
  const favs = favLabelMap();

  const diffOnly = $('diffOnly').checked && !panelOn; // hidden in the Panel, so not applied there
  const list = viewXd ? xdPrograms() : lib.programs;
  if (viewXd) { counts.clear(); list.forEach((p) => counts.set(keyOf(p), (counts.get(keyOf(p)) || 0) + 1)); }
  const xdFavs = new Map();
  if (viewXd) synthKnown.favorites?.forEach((slot, k) => xdFavs.set(slot, [...(xdFavs.get(slot) || []), k + 1]));
  $('bank').classList.toggle('xdview', viewXd);
  if (!viewXd) $('xdBanner').classList.remove('show');
  if (viewXd) $('xdWhen').textContent = readAt(synthKnown.at || Date.now());

  const frag = document.createDocumentFragment();
  list.forEach((p, i) => {
    const li = slotElement(p, slotLabel(i));
    li.dataset.index = i;
    if (viewXd) li.draggable = false;
    const isDupe = counts.get(keyOf(p)) > 1 && !isFree(p); // empty Init Programs are alike by nature
    if (selection.has(i)) li.classList.add('selected');
    // Dot: with a known XD, "differs from the XD (not sent yet)"; otherwise "changed since the file was opened".
    const other = otherAt(i);
    const differs = synthKnown ? !!other : p.id !== loadedIds[i];
    if (differs) {
      li.classList.add('changed');
      if (other) li.querySelector('.name').insertAdjacentHTML('afterend', `<div class="other"><span>${other.label}</span> ${escapeHtml(programName(other.p) || '(no name)')}</div>`);
    }
    if ((q && !programName(p).toLowerCase().includes(q)) || (dupesOnly && !isDupe) || (diffOnly && !differs)) li.classList.add('dim');

    const badges = li.querySelector('.badges');
    const favNums = viewXd ? xdFavs.get(i) : favs.get(p);
    if (favNums) badges.insertAdjacentHTML('beforeend', `<span class="badge-fav">★${favNums.join(',')}</span>`);
    if (isDupe) badges.insertAdjacentHTML('beforeend', '<span class="badge-dupe" title="Identical sound exists in another slot">≡</span>');
    if (isFree(p)) { li.classList.add('free'); li.title = li.title || 'Free: an empty Init Program. Programs dropped here fill the free slots from here on'; }
    if (isLocked(i)) {
      li.classList.add('locked');
      badges.insertAdjacentHTML('beforeend', `<span class="badge-lock" title="Locked: xd500 never overwrites this slot on the XD">${icon('lock')}</span>`);
    }
    frag.append(li);
  });
  grid.append(frag);
}

/** Voice mode, waves, multi engine and joystick of one program, as Korg's librarian lists them. */
function renderFacts(p) {
  const box = $('dFacts');
  box.hidden = !p;
  if (!p) return;
  const f = programFacts(p.bin);
  // A user oscillator: show its name when the units on the XD were read.
  let multi = f.multi;
  if (f.multiType === 'USER' && unitsKnown) {
    const st = unitsKnown.modules.osc?.slots[f.multiSlot];
    if (st && !st.empty) multi = `USER ${st.name}`;
  }
  const rows = [['Voice mode', f.voiceMode], ['VCO 1', f.vco1], ['VCO 2', f.vco2], ['Multi', multi], ['Joystick', `+ ${f.joyPlus} / − ${f.joyMinus}`]];
  box.replaceChildren(...rows.map(([k, v]) => {
    const d = document.createElement('div');
    d.innerHTML = '<dt></dt><dd></dd>';
    d.querySelector('dt').textContent = k;
    d.querySelector('dd').textContent = v;
    return d;
  }));
}

function renderDetails() {
  const form = $('detailsForm');
  const sel = [...selection].sort((a, b) => a - b);
  if (!lib || !sel.length) {
    form.hidden = true;
    $('detailsEmpty').hidden = false;
    $('detailsEmpty').textContent = 'Select a program to see its details.';
    return;
  }
  form.hidden = false;
  $('detailsEmpty').hidden = true;
  const multi = sel.length > 1;
  $('dName').hidden = multi;
  document.querySelector('.slotline').classList.toggle('multi', multi);
  $('dButtons').hidden = multi;
  $('dMultiNote').hidden = !multi;
  $('dNameError').textContent = '';
  renderFacts(multi ? null : progAt(sel[0]));
  $('detailsForm').classList.toggle('xdview', viewXd);
  $('clearBtn').hidden = viewXd;
  document.querySelector('.subfold').hidden = viewXd; // the XD keeps no programmer or comment
  const allLocked = sel.every(isLocked);
  $('lockBtn').innerHTML = icon(allLocked ? 'lock' : 'lockOpen');
  $('lockBtn').classList.toggle('on', allLocked);
  $('lockBtn').dataset.tip = allLocked
    ? `Unlock ${multi ? 'these slots' : 'this slot'} (L)`
    : `Lock ${multi ? 'these slots' : 'this slot'}: xd500 will never overwrite ${multi ? 'them' : 'it'} on the XD (L)`;
  $('lockBtn').setAttribute('aria-label', allLocked ? 'Unlock' : 'Lock');
  $('clearBtn').disabled = sel.some(isLocked) || sel.every((i) => isFree(lib.programs[i]));
  $('clearBtn').dataset.tip = multi ? 'Clear these slots: make them empty Init Programs (undo works)' : 'Clear this slot: make it an empty Init Program (undo works)';
  $('dName').disabled = viewXd || (!multi && isLocked(sel[0]));
  $('dName').title = viewXd ? 'This is the XD\'s version: rename in Library' : $('dName').disabled ? 'Locked slot: unlock to rename' : 'Click to rename (12 characters)';

  // Programmer/comment: one value if all selected programs share it, otherwise "(mixed)".
  const progs = sel.map((i) => lib.programs[i]);
  const common = (key) => (progs.every((p) => p[key] === progs[0][key]) ? progs[0][key] : null);
  for (const [id, key] of [['dProgrammer', 'programmer'], ['dComment', 'comment']]) {
    if (document.activeElement === $(id)) continue;
    const v = common(key);
    $(id).value = v ?? '';
    $(id).placeholder = v === null ? '(mixed)' : '';
  }
  // An orange mark on the heading when there's something in Programmer or Comment (also while the section is folded)
  {
    const has = (key) => progs.some((p) => p[key]);
    const what = [has('programmer') && 'a Programmer', has('comment') && 'a Comment'].filter(Boolean);
    $('notesMark').classList.toggle('on', what.length > 0);
    $('notesMark').dataset.tip = what.length ? `${multi ? 'Some of these programs have' : 'This program has'} ${what.join(' and ')}` : '';
  }

  if (multi) {
    $('dSlot').textContent = `${sel.length} programs selected — drag one to move them as a block`;
    $('dFav').textContent = '';
    return;
  }
  const i = sel[0];
  const p = progAt(i);
  $('dSlot').textContent = viewXd ? `XD ${slotLabel(i)}` : slotLabel(i);
  const f = viewXd ? synthKnown.favorites?.map((s, k) => (s === i ? k + 1 : 0)).filter(Boolean) : favLabelMap().get(p);
  $('dFav').textContent = f ? `★ ${f.join(', ')}` : '';
  $('dFav').title = f ? `Favourite ${f.join(', ')}` : '';
  if (document.activeElement !== $('dName')) $('dName').value = programName(p);
}

function renderFavs() {
  const box = $('favs');
  box.replaceChildren();
  if (!lib?.favorites) {
    box.innerHTML = '<p class="muted small">Open a library to see favourites.</p>';
    return;
  }
  const index = new Map(lib.programs.map((p, i) => [p, i]));
  lib.favorites.forEach((bank, b) => bank.forEach((p, pos) => {
    const el = document.createElement('div');
    el.className = 'fav';
    el.dataset.bank = b;
    el.dataset.pos = pos;
    const i = index.get(p);
    el.innerHTML = '<span class="fnum"></span><span class="fname"></span>';
    el.querySelector('.fnum').textContent = `★${b * bank.length + pos + 1}${i !== undefined ? ' · ' + slotLabel(i) : ''}`;
    el.querySelector('.fname').textContent = p ? programName(p) : '—';
    if (synthKnown?.favorites && synthKnown.favorites[b * bank.length + pos] !== (i ?? 0)) {
      el.classList.add('changed');
      el.dataset.tip = `Differs from the XD (there: ${slotLabel(synthKnown.favorites[b * bank.length + pos])}) · drop a program here to assign`;
    }
    if (!el.dataset.tip) el.dataset.tip = `${p ? programName(p) : 'Empty'} · click to select · drop a program here to assign`;
    box.append(el);
  }));
}

function renderTunings() {
  const box = $('tunings');
  box.replaceChildren();
  if (!lib?.scales && !lib?.octaves) {
    box.innerHTML = '<p class="muted small">Pull from the XD or open a full library to see the user scales and octaves.</p>';
    return;
  }
  const diffs = new Set(xd.connected ? tuningDiffs().map(({ kind, n }) => `${kind}${n}`) : []);
  for (const [kind, key] of TUNING_KINDS) {
    (lib[key] || []).forEach((t, n) => {
      const el = document.createElement('div');
      el.className = 'tune';
      const custom = !isPlainTuning(t.bin);
      el.innerHTML = '<span class="fnum"></span><span class="fname"></span>';
      el.querySelector('.fnum').textContent = `${kind === 'scale' ? 'S' : 'O'}${n + 1}`;
      el.querySelector('.fname').textContent = custom ? 'custom' : 'equal';
      el.classList.toggle('custom', custom);
      el.classList.toggle('changed', diffs.has(`${kind}${n}`));
      el.dataset.tip = `${tuningLabel(kind, n)}: ${custom ? 'custom tuning' : 'equal temperament (unchanged)'}` +
        (diffs.has(`${kind}${n}`) ? ' · differs from the XD; goes with "Send changes"' : '');
      box.append(el);
    });
  }
}

let trayShown = 0;
function renderTray() {
  // Something new landed in the tray: show it for a moment if the tray is closed.
  if (tray.length > trayShown) { const t = document.querySelector('.fold[data-fold="tray"]'); if (t && typeof openFold === 'function' && !foldOf(t).open) { openFold(t); closeFoldSoon(t, 6000); } }
  trayShown = tray.length;
  const list = $('tray');
  list.replaceChildren();
  tray.forEach((p, k) => {
    const li = slotElement(p, p.pack ? `${p.pack.length > 22 ? p.pack.slice(0, 21) + '…' : p.pack} · ${k + 1}` : (p.programmer ? `by ${p.programmer}` : 'from file'));
    if (p.pack) li.title = `From sound pack "${p.pack}"`;
    li.dataset.tray = k;
    if (traySel.has(k)) li.classList.add('selected');
    if (xd.connected) li.insertAdjacentHTML('beforeend', `<button class="tplay" title="Play on XD">${icon('play')}</button>`);
    list.append(li);
  });
  traySel = new Set([...traySel].filter((k) => k < tray.length));
  $('trayCount').textContent = traySel.size ? `${traySel.size} of ${tray.length} picked` : tray.length || '';
  $('clearTray').hidden = !tray.length;
}

// ---------------- selection & inline rename ----------------
$('grid').addEventListener('click', (e) => {
  const li = e.target.closest('.slot');
  if (!li || e.target.tagName === 'INPUT') return;
  const i = Number(li.dataset.index);
  // A click on the name of the one selected slot edits it right there (double-click and F2 work too).
  if (!e.shiftKey && !e.ctrlKey && !e.metaKey && selection.size === 1 && selection.has(i) && e.target.closest('.name')) {
    return startRename(li);
  }
  if (e.shiftKey && anchor !== null) {
    const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)];
    if (!(e.ctrlKey || e.metaKey)) selection.clear();
    for (let k = a; k <= b; k++) selection.add(k);
  } else if (e.ctrlKey || e.metaKey) {
    selection.has(i) ? selection.delete(i) : selection.add(i);
    anchor = i;
  } else {
    selection = new Set([i]);
    anchor = i;
  }
  updateSelection();
});

// Only toggles highlight classes, so the grid isn't rebuilt between the clicks of a double-click.
function updateSelection() {
  [...$('grid').children].forEach((li, i) => li.classList.toggle('selected', selection.has(i)));
  xdFollow();
  panelTray = null;
  selStep = null;
  renderDetails();
  renderSynth();
  renderPanel();
}

$('grid').addEventListener('dblclick', (e) => {
  const li = e.target.closest('.slot');
  if (li) startRename(li);
});
function startRename(li) {
  if (viewXd) return toast('This is the XD as read. Switch to Library to rename or change programs.');
  if (li.querySelector('input.rename')) return; // already editing
  const i = Number(li.dataset.index);
  if (refuseLocked([i], 'renamed')) return;
  const nameEl = li.querySelector('.name');
  const input = Object.assign(document.createElement('input'), {
    className: 'rename', value: programName(lib.programs[i]), maxLength: NAME_LENGTH, spellcheck: false,
  });
  nameEl.replaceWith(input);
  li.draggable = false;
  input.focus();
  input.select();
  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    if (!keep || rename(i, input.value)) render();
    else { done = false; input.focus(); }
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') finish(true);
    if (ev.key === 'Escape') finish(false);
    ev.stopPropagation();
  });
  input.addEventListener('blur', () => finish(true));
}

// ---------------- details panel ----------------
const selectedIndex = () => (selection.size === 1 ? [...selection][0] : null);

// Clear: the selected slots get the XD's empty Init Program (undo brings them back). Locked slots are left alone.
$('clearBtn').addEventListener('click', () => {
  const sel = [...selection].sort((a, b) => a - b);
  if (!sel.length || refuseLocked(sel, 'cleared')) return;
  const todo = sel.filter((i) => !isFree(lib.programs[i]));
  if (!todo.length) return toast(sel.length > 1 ? 'These slots are already empty.' : 'This slot is already empty.');
  commit(() => { for (const i of todo) setSlot(i, initProgram()); });
  toast(`Cleared ${todo.length > 1 ? `${todo.length} slots` : `slot ${slotLabel(todo[0])}`}: now an empty Init Program. Undo (Ctrl+Z) brings ${todo.length > 1 ? 'them' : 'it'} back; the XD changes only when you send.`);
});
$('lockBtn').addEventListener('click', () => {
  const sel = [...selection];
  if (sel.length) setLocked(sel, !sel.every(isLocked));
});
$('dName').addEventListener('input', () => {
  const i = selectedIndex();
  const bad = invalidNameChars($('dName').value, i !== null ? programName(lib.programs[i]) : '');
  $('dNameError').textContent = bad.length ? `The XD can't display: ${bad.join(' ')}` : '';
});
$('dName').addEventListener('change', () => {
  const i = selectedIndex();
  if (i !== null && !rename(i, $('dName').value)) $('dName').focus();
});
// Programmer/comment apply to every selected program; only the field you changed is touched.
for (const [id, key] of [['dProgrammer', 'programmer'], ['dComment', 'comment']]) {
  $(id).addEventListener('change', () => {
    if (!lib || !selection.size) return;
    const value = $(id).value;
    const slots = [...selection];
    commit(() => {
      for (const i of slots) {
        const p = lib.programs[i];
        if (p[key] === value) continue;
        setSlot(i, editInfo(p, key === 'programmer' ? value : p.programmer, key === 'comment' ? value : p.comment));
      }
    });
    if (slots.length > 1) toast(`${key === 'programmer' ? 'Programmer' : 'Comment'} set for ${slots.length} programs`);
  });
}
$('detailsForm').addEventListener('submit', (e) => e.preventDefault());
$('exportBtn').addEventListener('click', () => {
  const i = selectedIndex();
  if (i !== null) exportProgram(progAt(i));
});
$('toTrayBtn').addEventListener('click', () => {
  const i = selectedIndex();
  if (i === null) return;
  tray.push(clone(progAt(i)));
  renderTray();
  toast('Copied to the tray');
});

// ---------------- favourites ----------------
$('favs').addEventListener('click', (e) => {
  const el = e.target.closest('.fav');
  if (!el || !lib) return;
  const p = lib.favorites[el.dataset.bank][el.dataset.pos];
  const i = lib.programs.indexOf(p);
  if (i < 0) return;
  selection = new Set([i]);
  anchor = i;
  render();
  $('grid').children[i]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
});

// ---------------- tray ----------------
$('clearTray').addEventListener('click', () => { tray = []; traySel.clear(); renderTray(); });
// Pick sounds in the tray like slots in the grid: click, Ctrl-click to add, Shift-click for a range; drag them together.
$('tray').addEventListener('click', (e) => {
  const li = e.target.closest('.slot');
  if (!li || e.target.closest('.tplay')) return;
  const k = Number(li.dataset.tray);
  if (e.shiftKey && trayAnchor !== null) {
    const [a, b] = [Math.min(trayAnchor, k), Math.max(trayAnchor, k)];
    if (!(e.ctrlKey || e.metaKey)) traySel.clear();
    for (let x = a; x <= b; x++) traySel.add(x);
  } else if (e.ctrlKey || e.metaKey) {
    traySel.has(k) ? traySel.delete(k) : traySel.add(k);
    trayAnchor = k;
  } else {
    traySel = traySel.size === 1 && traySel.has(k) ? new Set() : new Set([k]);
    trayAnchor = k;
  }
  [...$('tray').children].forEach((el) => el.classList.toggle('selected', traySel.has(Number(el.dataset.tray))));
  $('trayCount').textContent = traySel.size ? `${traySel.size} of ${tray.length} picked` : tray.length || '';
  if (traySel.has(k)) { panelTray = k; renderPanel(); }
});
$('tray').addEventListener('dblclick', (e) => {
  const li = e.target.closest('.slot');
  if (li) exportProgram(tray[Number(li.dataset.tray)]);
});

// ---------------- drag & drop ----------------
function clearDropMarks() {
  document.querySelectorAll('.drop-before, .drop-on').forEach((el) => el.classList.remove('drop-before', 'drop-on'));
}
const isFileDrag = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

document.addEventListener('dragstart', (e) => {
  const li = e.target.closest?.('.slot');
  if (!li) return;
  if (li.dataset.index !== undefined) {
    if (viewXd) { e.preventDefault(); return; }
    const i = Number(li.dataset.index);
    if (!selection.has(i)) { selection = new Set([i]); anchor = i; renderDetails(); }
    drag = { from: 'grid', indices: [...selection] };
    document.querySelectorAll('#grid .selected').forEach((el) => el.classList.add('dragging'));
    li.classList.add('dragging');
  } else {
    const k = Number(li.dataset.tray);
    if (!traySel.has(k)) { traySel = new Set([k]); trayAnchor = k; }
    drag = { from: 'tray', indices: [...traySel].sort((a, b) => a - b) };
  }
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('text/plain', 'xdlib');
});
document.addEventListener('dragend', () => {
  drag = null;
  clearDropMarks();
  document.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
});

// Grid: drop targets are the slots (insert before / drop on) and the empty area (insert at end).
$('bank').addEventListener('dragover', (e) => {
  if (!lib || viewXd || (!drag && !isFileDrag(e))) return;
  e.preventDefault();
  e.stopPropagation();
  $('dropveil').classList.remove('show');
  clearDropMarks();
  const li = e.target.closest('.slot');
  if (!li) return;
  const insert = drag?.from === 'grid' && mode === 'insert' && !e.altKey;
  li.classList.add(insert ? 'drop-before' : 'drop-on');
  e.dataTransfer.dropEffect = drag?.from === 'grid' && !e.altKey ? 'move' : 'copy';
});
$('bank').addEventListener('drop', (e) => {
  if (!lib || viewXd) return;
  e.preventDefault();
  e.stopPropagation();
  clearDropMarks();
  $('dropveil').classList.remove('show');
  const li = e.target.closest('.slot');
  const target = li ? Number(li.dataset.index) : lib.programs.length;

  if (!drag && e.dataTransfer.files.length) {
    droppedEntries(e.dataTransfer).then((es) => openFiles(es, li ? target : null));
  } else if (drag?.from === 'tray') {
    if (!li) return;
    placeOnSlots(drag.indices.map((k) => tray[k]), target, { freeOnly: isFree(lib.programs[target]) });
  } else if (drag?.from === 'grid') {
    if (e.altKey) { if (li) copyOnto(drag.indices, target); }
    else if (mode === 'swap' && li) moveSwap(drag.indices, target);
    else moveInsert(drag.indices, target);
  }
  drag = null;
});

// Tray: accepts programs dragged out of the grid (copied) and files.
const trayPanel = document.querySelector('.tray-panel');
trayPanel.addEventListener('dragover', (e) => {
  if (drag?.from === 'tray') return;
  if (!drag && !isFileDrag(e)) return;
  e.preventDefault();
  e.stopPropagation();
  $('dropveil').classList.remove('show');
  e.dataTransfer.dropEffect = 'copy';
});
trayPanel.addEventListener('drop', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (drag?.from === 'grid') {
    tray.push(...drag.indices.sort((a, b) => a - b).map((i) => clone(lib.programs[i])));
    renderTray();
    toast(`Copied ${drag.indices.length} to the tray`);
  } else if (!drag && e.dataTransfer.files.length) {
    droppedEntries(e.dataTransfer).then((es) => openFiles(es));
  }
  drag = null;
});

// Favourites: accept one program from the grid.
$('favs').addEventListener('dragover', (e) => {
  const el = e.target.closest('.fav');
  if (!el || drag?.from !== 'grid') return;
  e.preventDefault();
  e.stopPropagation();
  clearDropMarks();
  el.classList.add('drop-on');
});
$('favs').addEventListener('drop', (e) => {
  const el = e.target.closest('.fav');
  if (!el || drag?.from !== 'grid') return;
  e.preventDefault();
  e.stopPropagation();
  clearDropMarks();
  assignFavorite(Number(el.dataset.bank), Number(el.dataset.pos), Math.min(...drag.indices));
  drag = null;
});

// Anywhere else: files open (library replaces, programs go to the tray).
window.addEventListener('dragover', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  $('dropveil').classList.add('show');
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('dropveil').classList.remove('show');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  $('dropveil').classList.remove('show');
  if (e.dataTransfer.files.length) droppedEntries(e.dataTransfer).then((es) => openFiles(es));
});

/** Dropped files, with their file handles where the browser offers them (Chromium). Call during the drop event. */
function droppedEntries(dt) {
  const files = [...dt.files];
  const items = [...(dt.items || [])].filter((i) => i.kind === 'file');
  const handles = items.map((i) => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null)));
  return Promise.all(handles).then((hs) => files.map((file, k) => ({ file, handle: hs[k] && hs[k].kind === 'file' ? hs[k] : null })));
}

// Open…: with the File System Access API we get the file itself, so Save can write straight back into it.
$('fileInput').closest('label').addEventListener('click', async (e) => {
  if (!window.showOpenFilePicker) return; // fall back to the plain file input
  e.preventDefault();
  try {
    const startIn = await rememberedFolder();
    const handles = await window.showOpenFilePicker({
      multiple: true,
      id: 'xdlib-open',
      ...(startIn ? { startIn } : {}),
      types: [{ description: 'minilogue xd files', accept: { 'application/octet-stream': ['.mnlgxdlib', '.mnlgxdprog', '.mnlgxdpreset'] } }],
    });
    openFiles(await Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle }))));
  } catch (err) {
    if (err.name !== 'AbortError') toast(`Could not open: ${err.message}`, true);
  }
});

// ---------------- toolbar & keyboard ----------------
$('fileInput').addEventListener('change', (e) => {
  openFiles([...e.target.files]);
  e.target.value = '';
});
$('saveBtn').addEventListener('click', (e) => save(e.shiftKey));
$('saveAsBtn').addEventListener('click', () => save(true));
$('undoBtn').addEventListener('click', undo);
$('redoBtn').addEventListener('click', redo);
$('search').addEventListener('input', renderGrid);
$('dupesOnly').addEventListener('change', renderGrid);
$('diffOnly').addEventListener('change', renderGrid);
$('viewLib').addEventListener('click', () => setView(false));
$('viewXd').addEventListener('click', () => setView(true));
$('xdPullAgain').addEventListener('click', () => (xd.connected ? $('pullBtn').click() : $('connectBtn').click()));
document.querySelectorAll('.seg').forEach((b) => b.addEventListener('click', () => {
  mode = b.dataset.mode;
  document.querySelectorAll('.seg').forEach((x) => x.classList.toggle('active', x === b));
}));

document.addEventListener('keydown', (e) => {
  const typing = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); return; }
  if (typing) return;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if (e.key === 'Escape' && xd.playing) { xd.hush(); renderSynth(); }
  else if (e.key === 'Escape') { selection.clear(); render(); }
  else if (e.key === ' ' && selectedIndex() !== null && xd.connected) { e.preventDefault(); play(progAt(selectedIndex()), selectedIndex()); }
  else if (e.key.toLowerCase() === 'p' && !mod) setPanel(!panelOn);
  else if ((e.key === '[' || e.key === ']') && panelOn) stepCard(e.key === ']' ? 1 : -1);
  else if (e.key.toLowerCase() === 'l' && !mod && selection.size) { const sel = [...selection]; setLocked(sel, !sel.every(isLocked)); }
  else if (e.key === 'F2' && selectedIndex() !== null && !viewXd) {
    $('grid').children[selectedIndex()]?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  }
  else if (e.key.startsWith('Arrow') && lib && !mod) { e.preventDefault(); moveCursor(e.key, e.shiftKey); }
});

// Arrow keys walk through the slots: left/right one slot, up/down one row (one slot in the panel's list).
// Shift extends the selection. Slots hidden by the search are stepped over.
let cursor = null;
function moveCursor(key, extend) {
  const tiles = [...$('grid').children];
  const shown = tiles.map((li, i) => (li.offsetParent ? i : -1)).filter((i) => i >= 0);
  if (!shown.length) return;
  const top = tiles[shown[0]].offsetTop;
  const cols = Math.max(1, shown.filter((i) => tiles[i].offsetTop === top).length);
  const from = cursor !== null && selection.has(cursor) ? cursor : (selectedIndex() ?? [...selection].pop() ?? null);
  let at = from === null ? 0 : Math.max(0, shown.indexOf(from));
  if (from !== null) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[key] ?? 0;
    at = Math.min(shown.length - 1, Math.max(0, at + step));
  }
  const i = shown[at];
  if (extend && anchor !== null) {
    selection = new Set();
    for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) selection.add(k);
  } else {
    selection = new Set([i]);
    anchor = i;
  }
  cursor = i;
  updateSelection();
  tiles[i].scrollIntoView({ block: 'nearest' });
}

window.addEventListener('beforeunload', (e) => {
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
});

// ---------------- synth (USB / Web MIDI) ----------------
function renderSynth() {
  $('connectBtn').textContent = xd.connected ? 'Disconnect' : 'Connect XD';
  $('synthStatus').hidden = !xd.connected;
  $('synthStatus').textContent = xd.label;
  $('pullBtn').hidden = !xd.connected;
  $('unitsBtn').hidden = !xd.connected;
  $('globalBtn').hidden = !xd.connected;
  $('sendBtn').hidden = !xd.connected;
  $('sendBtn').disabled = !lib;
  $('sendBtn').querySelector('.lbl').textContent = lib && selection.size ? `Send ${selection.size}` : 'Send';
  $('sendBtn').dataset.tip = lib && selection.size
    ? `Send the ${selection.size} selected slot${selection.size > 1 ? 's' : ''} to the XD (a backup is made first)`
    : 'Send to the XD: the slots that differ, favourites and tunings (a backup is made first)';
  // Two play buttons on the Program row: a note, and the program's own sequence. The one that sounds shows Stop.
  const sel = lib && selectedIndex() !== null ? progAt(selectedIndex()) : null;
  const seq = sel ? sequenceOf(sel.bin) : null;
  for (const [id, what, idle, tip] of [
    ['playNoteBtn', 'note', 'note', 'Play a note with this program on the XD, without storing it'],
    ['playSeqBtn', 'seq', 'play', seq ? `Play this program's sequence on the XD in a loop (${seq.noteCount} notes at ${seq.bpm} BPM), without storing it (Space)` : 'This program has no sequence'],
  ]) {
    const on = xd.playing === what && (!playingNow || playingNow.p === sel || (playingNow.slot != null && playingNow.slot === selectedIndex()));
    $(id).hidden = !xd.connected;
    $(id).innerHTML = icon(on ? 'stop' : idle);
    $(id).dataset.tip = on ? 'Stop (Space)' : tip;
    $(id).classList.toggle('on', on);
    $(id).disabled = what === 'seq' && !seq && !on;
  }
  markPlayStep();
}
xd.onchange = () => render();

// Reconnect by itself after a reload, if MIDI + sysex access was already allowed for xd500.
// (Never asks: when permission isn't granted yet, the Connect button does that.)
async function autoConnect() {
  try {
    const perm = await navigator.permissions?.query({ name: 'midi', sysex: true });
    if (perm?.state !== 'granted') return;
    const info = await xd.connect();
    toast('Reconnected to the XD');
  } catch { /* synth off or unplugged: stay quiet, Connect is still there */ }
  renderSynth();
}

$('connectBtn').addEventListener('click', async () => {
  if (xd.connected) { xd.disconnect(); toast('Disconnected'); return; }
  $('connectBtn').disabled = true;
  $('connectBtn').textContent = 'Searching…';
  try {
    const info = await xd.connect();
    toast(`Connected to the XD (MIDI channel ${info.channel + 1})`);
  } catch (err) {
    toast(err.message, true);
  } finally {
    $('connectBtn').disabled = false;
    renderSynth();
  }
});

// Play: put the program on the XD (not stored) and make it sound — its own sequence once through when it has
// one, otherwise a middle C. Pressing Play again while it sounds stops it.
// `slot`: the grid slot it comes from; when the XD holds the very same program there, the XD is switched to that
// slot first, so its display shows the right number.
let playingNow = null; // { p, what } while something sounds
async function play(p, slot = null, what = 'auto') {
  if (!xd.connected) return toast('Connect the XD first', true);
  // Stop — unless it's another program or the other button: then stop and start that one.
  if (xd.playing) {
    const same = playingNow && (playingNow.p === p || (slot !== null && playingNow.slot === slot)) && (what === 'auto' || playingNow.what === what);
    xd.hush();
    renderSynth();
    if (same) return;
  }
  try {
    const seq = what === 'note' ? null : sequenceOf(p.bin);
    if (what === 'seq' && !seq) return toast(`${programName(p) || 'This program'} has no sequence. Use the note button.`);
    const onXd = slot !== null && synthKnown && sameBytes(p.bin, synthKnown.programs[slot]);
    if (slot !== null) { xd.selectProgram(slot); xdFollowed = slot; await new Promise((r) => setTimeout(r, 150)); }
    if (!onXd) { await xd.audition(p.bin); }
    xdHolds = p.bin.slice();
    const name = programName(p) || 'program';
    // A sequence runs on the XD's own sequencer, driven by xd500's MIDI clock, so it sounds exactly as on the XD
    // (motion, swing, ARP). With the XD's Clock Source on Internal it can't follow: xd500 plays the notes itself.
    // The XD follows xd500's clock only with GLOBAL Clock Source on Auto, and starts and stops on it only with
    // "En/Rx Transport" on: read its settings as they are now.
    let g = null;
    if (seq) { try { g = (await xd.readGlobal())?.bin ?? null; } catch { g = synthKnown?.global ?? null; } }
    const clockOff = !!g && g[17] === 2;
    const transportOff = !!g && g[18] === 0;
    if (seq && !clockOff && !transportOff) {
      toast(`▶ ${name}: its sequence runs on the XD in a loop (${seq.bpm} BPM). Stop it with ■, Space or Esc.${onXd ? '' : ' Not stored on the XD.'}`);
      const cur = () => (slot !== null && lib ? progAt(playingNow?.slot ?? slot) : p).bin;
      const done = xd.runClock({
        bpm: () => (cur()[164] | (cur()[165] << 8)) / 10,
        ticksPerStep: () => Math.round(24 * (STEP_BEATS[cur()[167]] || 0.25)),
        onStep: (n) => {
          if (n === null) { playStep = null; markPlayStep(); return; }
          const s = sequenceOf(cur());
          playStep = s ? { slot: playingNow?.slot ?? slot, k: s.index[n % s.index.length] } : null;
          markPlayStep();
        },
      });
      xd.playing = 'seq';
      playingNow = { p, what: 'seq', slot };
      renderSynth();
      await done;
      return;
    }
    if (seq) {
      const fix = [clockOff && 'Clock Source to Auto (USB)', transportOff && 'En/Rx Transport to On'].filter(Boolean).join(' and ');
      toast(`▶ ${name}: xd500 plays its notes on the XD (${seq.noteCount} notes, ${seq.bpm} BPM), without motion or swing, because the XD doesn't take Start and Stop from xd500. To hear the XD's own sequencer, set in the XD's GLOBAL settings: ${fix}.`, true);
    } else toast(`♪ ${name}: one note on the XD.${onXd ? '' : ' Not stored on the XD.'}`);
    // While it loops, every pass takes the sequence as it is now (so edits in the Panel are heard), and the Panel
    // shows the step that sounds.
    const live = () => {
      const now = slot !== null && lib ? progAt(slot) : null;
      return now ? sequenceOf(now.bin) : null;
    };
    const done = xd.perform(seq, { source: live, onStep: (k) => { playStep = k === null ? null : { slot, k }; markPlayStep(); } });
    xd.playing = seq ? 'seq' : 'note';
    playingNow = { p, what: xd.playing, slot };
    renderSynth();
    await done;
  } catch (err) {
    toast(`Could not play: ${err.message}`, true);
  } finally {
    renderSynth();
  }
}
// ---------------- presets (xd500-files/presets) ----------------
// Like the "Preset Data" window of Korg's librarian: a set of sounds to pick from. The files in the presets
// folder next to the backups are listed; choosing one puts its sounds in the tray (empty Init Programs left out).
const PRESET_EXT = /\.(mnlgxdlib|mnlgxdpreset|mnlgxdprog)$/i;
async function presetFiles() {
  const dir = await usableFolder();
  if (!dir) return null;
  try {
    const sub = await dir.getDirectoryHandle('presets');
    const out = [];
    for await (const [name, h] of sub.entries()) if (h.kind === 'file' && PRESET_EXT.test(name)) out.push(h);
    // Factory presets first, then by name
    return out.sort((a, b) => (/factory/i.test(b.name) - /factory/i.test(a.name)) || a.name.localeCompare(b.name));
  } catch { return []; }
}
async function showPresetMenu() {
  const menu = $('presetMenu');
  if (!menu.hidden) { menu.hidden = true; return; }
  const files = await presetFiles();
  menu.replaceChildren();
  const note = (t) => { const p = document.createElement('p'); p.className = 'muted small'; p.textContent = t; menu.append(p); };
  if (files === null) note('Choose your backup folder first (it is asked for when you Send); its presets folder is listed here.');
  else if (!files.length) note('No preset files yet. Put .mnlgxdlib or .mnlgxdpreset files in the presets folder next to your backups.');
  for (const h of files || []) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menuitem';
    b.textContent = h.name.replace(PRESET_EXT, '');
    b.addEventListener('click', () => { menu.hidden = true; loadPreset(h); });
    menu.append(b);
  }
  menu.hidden = false;
}
async function loadPreset(handle) {
  try {
    const file = await handle.getFile();
    const data = await openLibraryFile(new Uint8Array(await file.arrayBuffer()), file.name);
    const pack = data.preset?.name || file.name.replace(PRESET_EXT, '');
    const author = data.preset?.author?.trim() || '';
    const sounds = data.programs.filter((p) => !isFree(p)).map((p) => {
      const q = { ...p, pack };
      return q.programmer && q.comment ? q : editInfo(q, q.programmer || author, q.comment || `From ${pack}`);
    });
    tray.push(...sounds);
    renderTray();
    toast(`${sounds.length} sounds from ${pack} added to the tray. Pick them there and drag them onto free (dashed) slots.`);
  } catch (err) {
    toast(`Couldn't load ${handle.name}: ${err.message}`, true);
  }
}
$('presetBtn').addEventListener('click', (e) => { e.stopPropagation(); showPresetMenu(); });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#presetMenu, #presetBtn')) $('presetMenu').hidden = true; });

// ---------------- snapshots (xd500-files/snapshots) ----------------
// A snapshot is the whole library as it is now (programs, Programmer/Comment, favourites, tunings), kept under a
// name as an ordinary .mnlgxdlib file. Going back to one is a single step that undo reverses.
const SNAP_DIR = 'snapshots';
const SNAP_RE = /^(\d{8})-(\d{4})(\d{2})? (.*)\.mnlgxdlib$/i;
let snapDirNow = null; // the folder chosen this session, in case the browser can't remember it
async function snapshotFolder(ask) {
  const dir = (await usableFolder()) || snapDirNow;
  if (dir || !ask) return dir;
  if (!folderSupported()) { toast('Snapshots need a folder to live in, and this browser can\'t give xd500 one. Use Save as… instead.', true); return null; }
  if (!(await confirmBox('Where to keep snapshots?', 'Snapshots go in a "snapshots" folder inside your xd500-files folder (the one your backups go to). Choose that folder.', 'Choose folder'))) return null;
  snapDirNow = await chooseFolder();
  return snapDirNow;
}
async function snapshotFiles(dir) {
  try {
    const sub = await dir.getDirectoryHandle(SNAP_DIR);
    const out = [];
    for await (const [name, h] of sub.entries()) if (h.kind === 'file' && SNAP_RE.test(name)) out.push(h);
    return { sub, files: out.sort((a, b) => b.name.localeCompare(a.name)) }; // newest first
  } catch { return { sub: null, files: [] }; }
}
const snapWhen = (name) => {
  const [, d, t] = name.match(SNAP_RE);
  const date = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
  return `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })} ${t.slice(0, 2)}:${t.slice(2)}`;
};
const snapName = (name) => name.match(SNAP_RE)[4];

async function showSnapMenu() {
  const menu = $('snapMenu');
  if (!menu.hidden) { menu.hidden = true; return; }
  const dir = await snapshotFolder(false);
  const { sub, files } = dir ? await snapshotFiles(dir) : { files: [] };
  menu.replaceChildren();
  const take = document.createElement('button');
  take.type = 'button';
  take.className = 'menuitem take';
  take.disabled = !lib;
  take.innerHTML = `${icon('camera')}<span>Take a snapshot…</span>`;
  take.addEventListener('click', () => { menu.hidden = true; takeSnapshot(); });
  menu.append(take);
  const note = (t) => { const p = document.createElement('p'); p.className = 'muted small'; p.textContent = t; menu.append(p); };
  if (!lib) note('Open a library first.');
  if (!files.length) note(dir ? 'No snapshots yet.' : 'Snapshots are kept in xd500-files/snapshots. The folder is asked for with your first snapshot.');
  for (const h of files) {
    const row = document.createElement('div');
    row.className = 'snaprow';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menuitem';
    b.disabled = !lib;
    b.dataset.tip = 'Go back to this snapshot (undo works)';
    b.innerHTML = '<span class="snapname"></span><span class="snapwhen"></span>';
    b.querySelector('.snapname').textContent = snapName(h.name);
    b.querySelector('.snapwhen').textContent = snapWhen(h.name);
    b.addEventListener('click', () => { menu.hidden = true; restoreSnapshot(h); });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn icon snapdel';
    del.setAttribute('aria-label', 'Delete snapshot');
    del.dataset.tip = 'Delete this snapshot';
    del.dataset.tipRight = '';
    del.innerHTML = icon('trash');
    del.addEventListener('click', async () => {
      menu.hidden = true;
      if (!(await confirmBox(`Delete the snapshot "${snapName(h.name)}"?`, `${snapWhen(h.name)}. The file is removed from xd500-files/snapshots. This can't be undone.`, 'Delete'))) return;
      await removeFile(sub, h.name);
      toast(`Deleted the snapshot "${snapName(h.name)}".`);
    });
    row.append(b, del);
    menu.append(row);
  }
  menu.hidden = false;
}

async function takeSnapshot() {
  if (!lib) return;
  const dir = await snapshotFolder(true);
  if (!dir) return;
  $('snapNameInput').value = '';
  const ok = await ask('snapBox', { snapCancel: false, snapTake: true });
  if (!ok) return;
  const label = ($('snapNameInput').value.trim() || 'Snapshot').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);
  const file = `${stamp()}${String(new Date().getSeconds()).padStart(2, '0')} ${label}.mnlgxdlib`;
  try {
    await writeFile(await subfolder(dir, SNAP_DIR), file, await saveLibrary(lib));
    toast(`Snapshot "${label}" taken: the whole library as it is now${dirty ? ', unsaved changes included' : ''}. Go back to it from the Snapshots menu.`);
  } catch (err) {
    toast(`Couldn't take the snapshot: ${err.message}`, true);
  }
}
$('snapNameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('snapTake').click(); } });

async function restoreSnapshot(handle) {
  const name = snapName(handle.name);
  if (!(await confirmBox(`Go back to "${name}"?`, `The library takes the programs, favourites and tunings of this snapshot (${snapWhen(handle.name)}). Locked slots stay as they are. Undo (Ctrl+Z) brings the current state back; the XD changes only when you send.`, 'Go back'))) return;
  await restoreLibraryFile(handle, `the snapshot "${name}"`);
}
/** The library takes the programs, favourites and tunings of a .mnlgxdlib file (locked slots kept); one undo step. */
async function restoreLibraryFile(handle, what) {
  try {
    const file = await handle.getFile();
    const data = await openLibraryFile(new Uint8Array(await file.arrayBuffer()), handle.name);
    if (data.programs.length !== SLOTS) throw new Error(`it holds ${data.programs.length} programs instead of ${SLOTS}`);
    let changed = 0;
    commit(() => {
      // A slot whose sound is the same stays as it is (with its Programmer and Comment). A backup of the XD has no
      // Programmer/Comment (the XD doesn't keep them): then the library's ones stay with the sound.
      const programs = data.programs.map((p, i) => {
        const cur = lib.programs[i];
        if (isLocked(i) || sameBytes(p.bin, cur.bin) && (!(p.programmer || p.comment) || (p.programmer === cur.programmer && p.comment === cur.comment))) return cur;
        if (!(p.programmer || p.comment) && (cur.programmer || cur.comment)) return makeProgram(p.bin.slice(), cur.infoRaw);
        return p;
      });
      changed = programs.filter((p, i) => !sameBytes(p.bin, lib.programs[i].bin) || p.programmer !== lib.programs[i].programmer || p.comment !== lib.programs[i].comment).length;
      lib.programs = programs;
      // Favourites point at programs: point them at the program now in that slot (a kept one may be another object)
      const inSlot = new Map(data.programs.map((p, i) => [p, programs[i]]));
      lib.favorites = data.favorites ? data.favorites.map((bank) => bank.map((p) => (p && inSlot.has(p) ? inSlot.get(p) : p))) : lib.favorites;
      if (data.scales) lib.scales = data.scales;
      if (data.octaves) lib.octaves = data.octaves;
    });
    toast(`Back to ${what} (${changed} slot${changed === 1 ? '' : 's'} changed). Undo brings the previous state back; Send changes puts it on the XD.`);
  } catch (err) {
    toast(`Couldn't open ${what}: ${err.message}`, true);
  }
}

// ---------------- backups (xd500-files/before-send) ----------------
// Made by xd500 itself: before every Send (the XD as it was, for the slots about to be overwritten, in a complete
// library) and before a Pull over unsent changes (the library as it was). Going back is the same as for a snapshot.
const BACKUP_RE = /^minilogue-xd-(\d{8})-(\d{4})(\d{2})?-before-(send|pull)\.mnlgxdlib$/i;
async function showBackupMenu() {
  const menu = $('backupMenu');
  if (!menu.hidden) { menu.hidden = true; return; }
  const dir = (await usableFolder()) || snapDirNow;
  let files = [];
  if (dir) {
    try {
      const sub = await dir.getDirectoryHandle(BACKUP_SUBFOLDER);
      for await (const [name, h] of sub.entries()) if (h.kind === 'file' && BACKUP_RE.test(name)) files.push(h);
    } catch { /* no backups yet */ }
  }
  files = files.sort((a, b) => b.name.localeCompare(a.name)); // newest first
  menu.replaceChildren();
  const note = (t) => { const p = document.createElement('p'); p.className = 'muted small'; p.textContent = t; menu.append(p); };
  note('Made by xd500 before every Send (what the XD held) and before a Pull over unsent changes (your library). Going back puts it in the library; Send changes puts it on the XD.');
  if (!lib) note('Open a library first.');
  if (!files.length) note(dir ? 'No backups yet.' : 'Backups are kept in xd500-files/before-send. The folder is asked for with your first Send.');
  for (const h of files) {
    const [, d, t, s, kind] = h.name.match(BACKUP_RE);
    const date = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
    const when = `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })} ${t.slice(0, 2)}:${t.slice(2)}${s ? ':' + s : ''}`;
    const label = kind.toLowerCase() === 'send' ? 'Before Send' : 'Before Pull';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menuitem';
    b.disabled = !lib;
    b.dataset.tip = kind.toLowerCase() === 'send' ? 'The XD as it was just before this Send. Go back to it (undo works)' : 'Your library as it was just before this Pull. Go back to it (undo works)';
    b.innerHTML = '<span class="snapname"></span><span class="snapwhen"></span>';
    b.querySelector('.snapname').textContent = label;
    b.querySelector('.snapwhen').textContent = when;
    b.addEventListener('click', async () => {
      menu.hidden = true;
      if (!(await confirmBox(`Go back to the backup of ${when}?`, `${label}: the library takes its programs, favourites and tunings. Locked slots stay as they are. Undo (Ctrl+Z) brings the current state back; the XD changes only when you send.`, 'Go back'))) return;
      await restoreLibraryFile(h, `the backup of ${when}`);
    });
    menu.append(b);
  }
  menu.hidden = false;
}
$('backupBtn').addEventListener('click', (e) => { e.stopPropagation(); showBackupMenu(); });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#backupMenu, #backupBtn, #confirmBox')) $('backupMenu').hidden = true; });
$('snapBtn').addEventListener('click', (e) => { e.stopPropagation(); showSnapMenu(); });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#snapMenu, #snapBtn, #confirmBox, #snapBox')) $('snapMenu').hidden = true; });

$('playNoteBtn').addEventListener('click', () => { const i = selectedIndex(); if (i !== null) play(progAt(i), i, 'note'); });
$('playSeqBtn').addEventListener('click', () => { const i = selectedIndex(); if (i !== null) play(progAt(i), i, 'seq'); });
$('tray').addEventListener('click', (e) => {
  const b = e.target.closest('.tplay');
  if (!b) return;
  e.stopPropagation();
  play(tray[Number(b.closest('.slot').dataset.tray)]);
});

// Pull: read everything from the synth. Read-only — nothing on the synth changes.
// What in xd500 isn't on the XD yet (or, before the first pull, what changed since the file was opened).
function unsentChanges() {
  if (!lib) return null;
  if (synthKnown) {
    const n = lib.programs.filter((p, i) => !sameBytes(p.bin, synthKnown.programs[i])).length;
    const extra = [favoritesDiffer(synthKnown.favorites) && 'the favourites', tuningDiffs().length && 'user scales/octaves'].filter(Boolean);
    return n || extra.length ? [n && `${n} slot${n > 1 ? 's' : ''}`, ...extra].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1') : null;
  }
  if (!dirty) return null;
  const n = lib.programs.filter((p, i) => p.id !== loadedIds[i]).length;
  return n ? `${n} changed slot${n > 1 ? 's' : ''}` : 'Your changes';
}

/** Keep the working copy in before-send/ before a pull replaces it (only when a folder is remembered). → file name or null */
async function backupBeforePull() {
  try {
    const dir = await usableFolder();
    if (!dir) return null;
    const name = `minilogue-xd-${stamp()}${String(new Date().getSeconds()).padStart(2, '0')}-before-pull.mnlgxdlib`;
    await writeFile(await subfolder(dir, BACKUP_SUBFOLDER), name, await saveLibrary(lib));
    return `${BACKUP_SUBFOLDER}/${name}`;
  } catch { return null; }
}

let pullBackup = null; // set when "Pull anyway" kept a copy
$('pullBtn').addEventListener('click', async () => {
  if (!lib) return pull('new');
  pullBackup = null;
  const what = unsentChanges();
  if (what) {
    const many = /slots|favourites|scales| and /.test(what) || what === 'Your changes';
    $('pullWarnText').textContent = `${what[0].toUpperCase()}${what.slice(1)} in xd500 ${many ? 'are' : 'is'} not on the XD yet. Pulling replaces ${many ? 'them' : 'it'} with what's on the XD.`;
    $('pullWarnSave').hidden = !dirty;
    const choice = await ask('pullWarn', { pullWarnCancel: null, pullWarnSend: 'send', pullWarnSave: 'save', pullWarnGo: 'go' });
    if (!choice) return;
    if (choice === 'send') return $('sendBtn').click();
    if (choice === 'save' && !(await save())) return;
    if (choice === 'go') pullBackup = (await backupBeforePull()) || 'undo';
  }
  $('pullChoiceNote').textContent =
    `Compare (recommended): slots, favourites and tunings where the XD differs from ${lib.fileName} take the XD's version (undo works). ` +
    'Programmer and Comment stay as they are. ' +
    'New library: a fresh copy of the XD only, without Programmer or Comment (the XD doesn\'t store those).';
  $('pullChoice').showModal();
});
$('pullCancelChoice').addEventListener('click', () => $('pullChoice').close());
$('pullMerge').addEventListener('click', () => { $('pullChoice').close(); pull('merge'); });
$('pullNew').addEventListener('click', () => { $('pullChoice').close(); pull('new'); });

let pullStopped = false;
$('pullStop').addEventListener('click', () => { pullStopped = true; });
$('pullProgress').addEventListener('cancel', (e) => { e.preventDefault(); pullStopped = true; });

const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const stamp = () => {
  const d = new Date();
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
};

// Read everything from the synth, with the progress dialog. Throws Error('stopped') if Stop is pressed.
async function readAll(title) {
  xd.hush(); // a looping sequence would get in the way of reading
  pullStopped = false;
  $('progressTitle').textContent = title;
  $('pullBar').style.width = '0%';
  $('pullCount').textContent = `0 / ${SLOTS}`;
  $('pullName').textContent = 'favourites…';
  if (!$('pullProgress').open) $('pullProgress').showModal();
  let global = null;
  try { global = await xd.readGlobal(); } catch { /* favourites are optional */ }
  const programs = [];
  for (let n = 0; n < SLOTS; n++) {
    if (pullStopped) throw new Error('stopped');
    const p = makeProgram(await xd.readProgram(n));
    programs.push(p);
    progress(n + 1, SLOTS, programName(p));
  }
  // User scales and octaves. If the XD doesn't answer, the pull still counts (programs are what matter most).
  const tunings = { scales: [], octaves: [] };
  let tuningError = null;
  let tuningTrace = '';
  const tuningStart = Date.now();
  try {
    for (const [kind, key] of TUNING_KINDS) {
      for (let n = 0; n < 6; n++) {
        if (pullStopped) throw new Error('stopped');
        tunings[key].push(await xd.readTuning(kind, n));
        const k = (kind === 'scale' ? 0 : 6) + n + 1;
        $('pullCount').textContent = `tunings ${k} / 12`;
        $('pullName').textContent = tuningLabel(kind, n);
      }
    }
  } catch (err) {
    if (err.message === 'stopped') throw err;
    tuningError = err.message;
    tuningTrace = `xd500 ${VERSION} · ${xd.label} · MIDI channel ${xd.channel + 1}\nAsking for the user scales/octaves:\n${xd.traceText(tuningStart) || '(nothing sent or received)'}`;
    tunings.scales = null;
    tunings.octaves = null;
  }
  return { programs, favorites: global?.favorites ?? null, global: global?.bin ?? null, ...tunings, tuningError, tuningTrace };
}

/** Remember what the XD holds (from a full read). */
const knowSynth = (all) => ({
  programs: all.programs.map((p) => p.bin), favorites: all.favorites, global: all.global,
  scales: all.scales, octaves: all.octaves, at: Date.now(),
});

function progress(done, total, label) {
  $('pullBar').style.width = `${(done / total) * 100}%`;
  $('pullCount').textContent = `${done} / ${total}`;
  $('pullName').textContent = label;
}

async function pull(how) {
  if (how === 'new' && dirty && !pullBackup && !confirm('You have unsaved changes. Pull into a new library anyway?')) return;
  try {
    const all = await readAll('Pulling from XD…');
    const { programs, favorites } = all;
    synthKnown = knowSynth(all);
    const tuneNote = all.tuningError ? ` The user scales/octaves couldn't be read (${all.tuningError}) — see Details in the Log.` : '';
    const extras = [favorites && 'favourites', all.scales && 'tunings'].filter(Boolean).join(' and ');

    if (how === 'new') {
      loadLibrary(newLibrary(programs, favorites, synthTunings()), `minilogue-xd-${stamp()}.mnlgxdlib`);
      dirty = true;
      render();
      toast(`Pulled ${SLOTS} programs${extras ? (extras.includes(' and ') ? `, ${extras}` : ` and ${extras}`) : ''}. Save to keep this backup.${tuneNote}`, !!tuneNote, all.tuningTrace);
    } else {
      let changed = 0;
      const extraChanged = [];
      commit(() => {
        programs.forEach((p, i) => {
          if (!sameBytes(lib.programs[i].bin, p.bin)) { setSlot(i, p); changed++; }
        });
        if (favorites && (lib.favorites || lib.programs.length === SLOTS) && (!lib.favorites || favoritesDiffer(favorites))) {
          const banks = [favorites.slice(0, 8), favorites.slice(8, 16)];
          lib.favorites = banks.map((bank) => bank.map((i) => lib.programs[i] || null));
          extraChanged.push('favourites');
        }
        for (const [kind, key] of TUNING_KINDS) {
          if (!all[key]) continue;
          const diff = !lib[key] || all[key].some((bin, n) => !lib[key][n] || !sameBytes(bin, lib[key][n].bin));
          if (!diff) continue;
          lib[key] = all[key].map((bin, n) => ({ bin, infoRaw: lib[key]?.[n]?.infoRaw }));
          extraChanged.push(`user ${kind}s`);
        }
        if (!changed && !extraChanged.length) return false;
      });
      const what = [changed && `${changed} slot${changed > 1 ? 's' : ''}`, ...extraChanged].filter(Boolean).join(', ');
      toast((what
        ? `Taken from the XD: ${what} (differed from ${lib.fileName}). Undo puts your version back${pullBackup && pullBackup !== 'undo' ? `; a copy is also in ${pullBackup}` : ''}.`
        : `The XD matches ${lib.fileName}.`) + tuneNote, !!tuneNote, all.tuningTrace);
    }
  } catch (err) {
    toast(err.message === 'stopped' ? 'Pull stopped. Nothing was changed.' : `Pull failed: ${err.message}`, err.message !== 'stopped');
  } finally {
    $('pullProgress').close();
  }
}

// ---------------- send to synth ----------------
// Scope: the selected slots, or (nothing selected) all slots plus favourites and user scales/octaves.
// 1. xd500 knows the synth's contents from this session's pull (reads all 500 once if not)
// 2. the slots that differ are read again as they are now and saved in a backup (nothing is written if that fails)
// 3. after confirmation only those slots are written, then read back to check
// To undo: open the backup and send it.

const ask = (dialogId, buttons) => new Promise((resolve) => {
  const dlg = $(dialogId);
  const done = (value) => { dlg.close(); cleanup(); resolve(value); };
  const handlers = Object.entries(buttons).map(([id, value]) => {
    const h = () => done(value);
    $(id).addEventListener('click', h);
    return [id, h];
  });
  const onCancel = (e) => { e.preventDefault(); done(null); };
  dlg.addEventListener('cancel', onCancel);
  const cleanup = () => {
    handlers.forEach(([id, h]) => $(id).removeEventListener('click', h));
    dlg.removeEventListener('cancel', onCancel);
  };
  dlg.showModal();
});

/** Where the backup goes: a folder handle, 'download', or null (cancelled). */
async function backupTarget() {
  if (!folderSupported()) return 'download';
  const dir = await usableFolder();
  if (dir) return dir;
  const choice = await ask('folderChoice', { folderPick: 'pick', folderDownload: 'download', folderCancel: null });
  if (choice !== 'pick') return choice;
  return (await chooseFolder()) || null;
}

let sending = false;
$('sendBtn').addEventListener('click', async () => {
  if (!lib || !xd.connected || sending) return;
  sending = true;
  try { await send(); } finally { sending = false; render(); }
});

async function send() {
  const target = await backupTarget();
  if (!target) return;
  const wanted = lib.programs.slice(); // what xd500 has now; the dialogs are modal, so this can't change meanwhile
  const wantedFavs = favNumbers();
  const wantedTunings = { scales: lib.scales?.slice() ?? null, octaves: lib.octaves?.slice() ?? null };
  const picked = selection.size > 0;
  const scope = picked ? [...selection].sort((x, y) => x - y) : [...Array(SLOTS).keys()];

  // 1. Find the slots that differ, and back up what they hold on the synth now
  const fileName = `minilogue-xd-${stamp()}${String(new Date().getSeconds()).padStart(2, '0')}-before-send.mnlgxdlib`;
  let backupName = fileName;
  // A backup only matters if something gets written; otherwise remove it again (folder only).
  let backupDir = null; // the before-send subfolder, once created
  const dropBackup = () => (backupDir ? removeFile(backupDir, fileName) : Promise.resolve());
  let changes;
  let favChange = false;
  let tuneChanges = [];
  let total = 0;
  let lockedSkipped = [];
  const changedOnSynth = [];
  try {
    if (!synthKnown) {
      // Once per session (or after reconnecting): read the whole synth so xd500 knows what's there.
      synthKnown = knowSynth(await readAll('Reading the XD once…'));
    }
    changes = scope.filter((i) => !sameBytes(wanted[i].bin, synthKnown.programs[i]));
    lockedSkipped = changes.filter(isLocked);
    changes = changes.filter((i) => !isLocked(i));
    if (!picked) {
      favChange = favoritesDiffer(synthKnown.favorites) && !!synthKnown.global;
      tuneChanges = tuningDiffs();
    }
    if (changes.length || favChange || tuneChanges.length) {
      // Read the slots that will be overwritten as they are right now: that's what the backup must hold.
      pullStopped = false;
      $('progressTitle').textContent = 'Backing up the XD slots to overwrite…';
      if (!$('pullProgress').open) $('pullProgress').showModal();
      for (const [k, i] of changes.entries()) {
        if (pullStopped) throw new Error('stopped');
        const now = await xd.readProgram(i);
        if (!sameBytes(now, synthKnown.programs[i])) changedOnSynth.push(i);
        synthKnown.programs[i] = now;
        progress(k + 1, changes.length, `${slotLabel(i)} ${programName({ bin: now })}`);
      }
      changes = changes.filter((i) => !sameBytes(wanted[i].bin, synthKnown.programs[i]));
      // Favourites live in the global settings: read them fresh; the write changes only the favourites in it.
      if (favChange) {
        $('pullName').textContent = 'favourites';
        const g = await xd.readGlobal();
        if (g.favorites.some((n, k) => n !== synthKnown.favorites[k])) changedOnSynth.push('favourites');
        synthKnown.global = g.bin;
        synthKnown.favorites = g.favorites;
        favChange = favoritesDiffer(g.favorites);
      }
      for (const { kind, n } of tuneChanges) {
        if (pullStopped) throw new Error('stopped');
        $('pullName').textContent = tuningLabel(kind, n);
        const key = kind === 'scale' ? 'scales' : 'octaves';
        const now = await xd.readTuning(kind, n);
        if (!sameBytes(now, synthKnown[key][n])) changedOnSynth.push(tuningLabel(kind, n));
        synthKnown[key][n] = now;
      }
      tuneChanges = tuningDiffs();
    }
    $('pullProgress').close();
    total = changes.length + tuneChanges.length + (favChange ? 1 : 0);
    if (!total && lockedSkipped.length) {
      return toast(`Nothing to send: the only differences are in locked slot${lockedSkipped.length > 1 ? 's' : ''} ${lockedSkipped.map(slotLabel).join(', ')}.`);
    }
    if (!total) {
      return toast(picked
        ? `The selected slot${scope.length > 1 ? 's match' : ' matches'} the XD — nothing to send.`
        : 'The XD already matches xd500 — nothing to send.');
    }
    // The backup is a complete library: this session's synth contents with the slots just read.
    const bytes = await saveLibrary(newLibrary(synthKnown.programs.map((bin) => makeProgram(bin)), synthKnown.favorites, synthTunings()));
    if (target === 'download') download(bytes, fileName);
    else {
      backupDir = await subfolder(target, BACKUP_SUBFOLDER);
      if (locked.size) saveSettings(settings, { dir: target });
      await writeFile(backupDir, fileName, bytes);
      backupName = `${target.name}/${BACKUP_SUBFOLDER}/${backupName}`;
    }
  } catch (err) {
    $('pullProgress').close();
    return toast(err.message === 'stopped'
      ? 'Stopped. Nothing was written to the XD.'
      : `Backup failed, so nothing was written to the XD: ${err.message}`, err.message !== 'stopped');
  }
  const synth = { programs: synthKnown.programs.map((bin) => ({ bin })), favorites: synthKnown.favorites };

  // 2. Note what the user should know
  const extrasNote = picked && (favoritesDiffer(synth.favorites) || tuningDiffs().length)
    ? 'Favourites and user scales/octaves go with "Send changes" (nothing selected). '
    : '';
  const synthNote = changedOnSynth.length
    ? `Changed on the XD since your pull: ${changedOnSynth.map((x) => (typeof x === 'number' ? slotLabel(x) : x)).join(', ')} — that version is in the backup. `
    : '';
  const lockNote = lockedSkipped.length
    ? `Locked, so left alone: ${lockedSkipped.map(slotLabel).join(', ')}. `
    : '';
  const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
  const whatText = changes.length === total ? plural(total, 'slot') : plural(total, 'change');

  // 3. Confirm
  $('sendTitle').textContent = `Write ${whatText} to the XD?`;
  $('sendBackup').innerHTML = 'Backup of the XD saved: <b></b>';
  $('sendBackup').querySelector('b').textContent = backupName;
  $('sendList').replaceChildren(...changes.map((i) => {
    const li = document.createElement('li');
    li.innerHTML = '<span class="n"></span><span class="old"></span><span class="arrow">→</span><span class="new"></span>';
    li.querySelector('.n').textContent = slotLabel(i);
    li.querySelector('.old').textContent = programName(synth.programs[i]) || '(no name)';
    li.querySelector('.new').textContent = programName(wanted[i]) || '(no name)';
    if (programName(synth.programs[i]) === programName(wanted[i])) li.querySelector('.new').textContent += ' (edited)';
    return li;
  }), ...tuneChanges.map(({ kind, n }) => {
    const key = kind === 'scale' ? 'scales' : 'octaves';
    return changeRow('♪', `${kind === 'scale' ? 'Scale' : 'Octave'} ${n + 1}: ${tuningText(synthKnown[key][n])}`, tuningText(wantedTunings[key][n].bin));
  }), ...(favChange ? [changeRow('★', 'favourites on the XD', `${wantedFavs.filter((v, k) => v !== synthKnown.favorites[k]).length} changed`)] : []));
  $('sendNote').textContent = `${synthNote}${lockNote}${extrasNote}Only these are overwritten. To undo, open the backup and send it.`;
  $('sendGo').textContent = `Write ${whatText}`;
  // Keep the library file in step with the XD: offered when the library has unsaved changes and a file of its own.
  const canSaveToo = dirty && !!lib.handle;
  $('sendSaveRow').hidden = !canSaveToo;
  $('sendSaveText').textContent = `Also save ${lib.fileName} (it has unsaved changes)`;
  try { $('sendSave').checked = localStorage.getItem('xdlib-send-save') !== 'no'; } catch { /* default: on */ }
  if (await ask('sendConfirm', { sendGo: true, sendCancel: false }) !== true) {
    await dropBackup();
    return toast('Cancelled. Nothing was written to the XD.');
  }
  const saveToo = canSaveToo && $('sendSave').checked;
  if (canSaveToo) { try { localStorage.setItem('xdlib-send-save', saveToo ? 'yes' : 'no'); } catch { /* not remembered */ } }

  // 4. Write, then read back
  const written = [];
  // Once something is written this backup is needed; then keep only the newest backups.
  const tidy = () => (backupDir && written.length ? tidyBackups(target, backupDir, KEEP_BACKUPS).catch(() => {}) : null);
  pullStopped = false;
  $('progressTitle').textContent = 'Writing to XD…';
  $('pullProgress').showModal();
  try {
    for (const [k, i] of changes.entries()) {
      if (pullStopped) throw new Error('stopped');
      progress(k, changes.length, `${slotLabel(i)} ${programName(wanted[i])}`);
      await xd.writeProgram(i, wanted[i].bin);
      written.push(i);
      synthKnown.programs[i] = wanted[i].bin;
      progress(k + 1, changes.length, `${slotLabel(i)} ${programName(wanted[i])}`);
    }
    for (const { kind, n } of tuneChanges) {
      if (pullStopped) throw new Error('stopped');
      const key = kind === 'scale' ? 'scales' : 'octaves';
      $('pullName').textContent = tuningLabel(kind, n);
      await xd.writeTuning(kind, n, wantedTunings[key][n].bin);
      written.push(tuningLabel(kind, n));
      synthKnown[key][n] = wantedTunings[key][n].bin;
    }
    if (favChange) {
      $('pullName').textContent = 'favourites';
      const g = withFavorites(synthKnown.global, wantedFavs);
      await xd.writeGlobal(g);
      written.push('favourites');
      synthKnown.global = g;
      synthKnown.favorites = wantedFavs.slice();
    }
    tidy();
    $('progressTitle').textContent = 'Checking…';
    const wrong = []; // [slot, bytes read back]
    const wrongExtra = []; // tunings / favourites that read back different
    for (const { kind, n } of tuneChanges) {
      const key = kind === 'scale' ? 'scales' : 'octaves';
      const got = await xd.readTuning(kind, n);
      synthKnown[key][n] = got;
      if (!sameBytes(got, wantedTunings[key][n].bin)) wrongExtra.push(tuningLabel(kind, n));
    }
    if (favChange) {
      const g = await xd.readGlobal();
      synthKnown.global = g.bin;
      synthKnown.favorites = g.favorites;
      if (g.favorites.some((v, k) => v !== wantedFavs[k])) wrongExtra.push('favourites');
    }
    const slotsWritten = written.filter((x) => typeof x === 'number');
    for (const [k, i] of slotsWritten.entries()) {
      progress(k + 1, slotsWritten.length, `checking ${slotLabel(i)}`);
      let got = await xd.readProgram(i);
      if (!sameBytes(got, wanted[i].bin)) {
        await new Promise((r) => setTimeout(r, 800)); // the synth may still be saving: ask once more
        got = await xd.readProgram(i);
      }
      synthKnown.programs[i] = got;
      if (!sameBytes(got, wanted[i].bin)) wrong.push([i, got]);
    }
    $('pullProgress').close();
    synthKnown.at = Date.now(); // what was just written was read back: that's how the XD is now
    rememberSynth();
    // Writing a slot doesn't change the sound the XD is playing (its edit buffer), and selecting the program it's
    // already on doesn't reload it. So when the XD is on one of the written slots, put the version just stored there
    // in its edit buffer.
    if (xdFollowed !== null && changes.includes(xdFollowed)) {
      const stored = synthKnown.programs[xdFollowed].slice();
      try { await xd.audition(stored); xdHolds = stored; } catch { xdHolds = null; }
    }
    if (wrongExtra.length && !wrong.length) {
      return toast(`Written, but ${wrongExtra.join(', ')} read back different. Backup: ${backupName}`, true);
    }
    if (wrong.length) {
      let report = '';
      if (target !== 'download') {
        report = `xdlib-check-${stamp()}${String(new Date().getSeconds()).padStart(2, '0')}.txt`;
        try { await writeFile(backupDir || target, report, new TextEncoder().encode(checkReport(wrong, wanted, backupName))); }
        catch { report = ''; }
      }
      return toast(`Written, but slot${wrong.length > 1 ? 's' : ''} ${wrong.map(([i]) => slotLabel(i)).join(', ')} ` +
        `${wrongExtra.length ? `and ${wrongExtra.join(', ')} ` : ''}read back different${report ? ` (details: ${target.name}/${BACKUP_SUBFOLDER}/${report})` : ''}. Backup: ${backupName}`, true);
    }
    let savedNote = '';
    if (saveToo) savedNote = (await save(false, { quiet: true })) ? ` Saved ${lib.fileName} too.` : ' The library file is NOT saved yet.';
    else if (dirty) savedNote = ' The library file is not saved yet (Ctrl+S).';
    toast(`Done: wrote and checked ${whatText}. Backup: ${backupName}.${savedNote}`);
  } catch (err) {
    $('pullProgress').close();
    const what = written.length
      ? `${written.length} of ${total} were written (${written.map((x) => (typeof x === 'number' ? slotLabel(x) : x)).join(', ')})`
      : 'Nothing was written';
    if (!written.length) await dropBackup();
    else tidy();
    toast(`${err.message === 'stopped' ? 'Stopped' : `Writing failed: ${err.message}`}. ${what}.` +
      (written.length ? ` To undo, open the backup ${backupName} and send it.` : ''), true);
  }
}

function changeRow(n, oldText, newText) {
  const li = document.createElement('li');
  li.innerHTML = '<span class="n"></span><span class="old"></span><span class="arrow">→</span><span class="new"></span>';
  li.querySelector('.n').textContent = n;
  li.querySelector('.old').textContent = oldText;
  li.querySelector('.new').textContent = newText;
  return li;
}
const tuningText = (bin) => (isPlainTuning(bin) ? 'equal' : 'custom');

/** Text report of the bytes that came back different after writing (for working out why). */
function checkReport(wrong, wanted, backupName) {
  const hex = (b) => b.toString(16).padStart(2, '0');
  let out = `xd500 ${VERSION} — read-back check after Send to XD, ${new Date().toISOString()}\n` +
    `Backup made before sending: ${backupName}\n\n`;
  for (const [i, got] of wrong) {
    const sent = wanted[i].bin;
    const diffs = [];
    for (let k = 0; k < Math.max(sent.length, got.length); k++) if (sent[k] !== got[k]) diffs.push(k);
    out += `Slot ${slotLabel(i)} "${programName(wanted[i])}": ${diffs.length} byte(s) differ (sent ${sent.length}, got ${got.length} bytes)\n`;
    out += 'offset  sent  got\n';
    for (const k of diffs) out += `${String(k).padStart(6)}  ${sent[k] === undefined ? '--' : hex(sent[k])}    ${got[k] === undefined ? '--' : hex(got[k])}\n`;
    out += `\nsent: ${Array.from(sent, hex).join('')}\ngot:  ${Array.from(got, hex).join('')}\n\n`;
  }
  return out;
}


// ---------------- PWA ----------------
// Installable app + offline use. Network first, so a running server always wins (see sw.js).
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service worker not registered:', err));
}
// Installed xd500 can be chosen as the app for .mnlgxdlib / .mnlgxdprog / .mnlgxdpreset files (Chromium).
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (params) => {
    if (!params.files?.length) return;
    openFiles(await Promise.all(params.files.map(async (handle) => ({ file: await handle.getFile(), handle }))));
  });
}

// ---------------- update notice ----------------
// While xd500 is open, look for a newer version (every minute and when the window gets focus).
// Offline the service worker answers with the same files, so no notice appears.
let laterFor = null;
async function checkForUpdate() {
  try {
    const text = await (await fetch('js/version.js', { cache: 'no-store' })).text();
    const latest = (text.match(/VERSION = '([^']+)'/) || [])[1];
    if (!latest || latest === VERSION || latest === laterFor) return;
    $('updateVersion').textContent = latest;
    $('update').hidden = false;
  } catch { /* no server: nothing to check */ }
}
$('updateReload').addEventListener('click', () => {
  if (dirty && !confirm('You have unsaved changes. Reload anyway? (Cancel, then Save first.)')) return;
  dirty = false; // already confirmed; skip the browser's own leave-page question
  location.reload();
});
$('updateLater').addEventListener('click', () => { laterFor = $('updateVersion').textContent; $('update').hidden = true; });
setInterval(checkForUpdate, 60_000);
window.addEventListener('focus', checkForUpdate);
// After an update: say which version is running now.
try {
  const before = localStorage.getItem('xdlib-version');
  if (before && before !== VERSION) setTimeout(() => toast(`Updated to ${VERSION} (was ${before})`), 300);
  localStorage.setItem('xdlib-version', VERSION);
} catch { /* storage unavailable */ }

$('toast').addEventListener('click', () => $('toast').classList.remove('show'));
// Reopen your library (e.g. bens-xd.mnlgxdlib) when xd500 starts.
async function reopenLibrary() {
  const handle = await rememberedLibraryFile();
  if (!handle || lib) return;
  if (await allowed(handle, 'read')) {
    try { openFiles([{ file: await handle.getFile(), handle }]); return; } catch {
      // Renamed or moved (for example the folder it is in): say so, and forget the old place.
      forgetLibraryFile();
      toast(`${handle.name} isn't where it was (renamed or moved?). Open it once with Open… and xd500 remembers the new place.`, true);
      return;
    }
  }
  waitingLibrary = handle; // the browser wants a click before it allows reading it
  renderStatus();
}
async function openWaitingLibrary() {
  const handle = waitingLibrary;
  if (!handle || !(await allowed(handle, 'readwrite', true))) return toast('xd500 may not open that file. Use Open… instead.', true);
  try { openFiles([{ file: await handle.getFile(), handle }]); } catch (err) { toast(`Could not open ${handle.name}: ${err.message}`, true); }
}

// ---------------- user oscillators and effects ----------------
// Step 1: look into the XD's user slots and back them up (read-only). What the XD answers goes into the
// Log in detail, because Korg's description of these messages is incomplete.
let unitsKnown = null; // { api, modules: { osc: { info, slots: [status|null] } } }

function renderUnits() {
  const cols = $('unitCols');
  cols.replaceChildren();
  for (const m of MODULES) {
    const known = unitsKnown?.modules[m.key];
    const col = document.createElement('div');
    col.className = 'unitcol';
    const used = known ? known.slots.filter((s) => s && !s.empty).length : 0;
    col.innerHTML = `<h3><span></span><span class="free"></span></h3><ol></ol>`;
    col.querySelector('h3 span').textContent = m.name;
    col.querySelector('.free').textContent = known ? `${used} of ${m.slots} used` : '';
    const ol = col.querySelector('ol');
    for (let n = 0; n < m.slots; n++) {
      const st = known?.slots[n];
      const li = document.createElement('li');
      li.className = `unitslot ${!known || st?.unknown ? 'unknown' : !st || st.empty ? 'empty' : ''}`;
      li.dataset.module = m.key;
      li.dataset.slot = n;
      if (unitSel && unitSel.m === m && unitSel.n === n) li.classList.add('sel');
      if (pendingUnit && pendingUnit.moduleId === m.id) li.classList.add('target');
      li.innerHTML = '<span class="n"></span><span class="nm"></span><span class="v"></span>';
      li.querySelector('.n').textContent = String(n + 1).padStart(2, '0');
      li.querySelector('.nm').textContent = !known ? '·' : st?.unknown ? 'not understood' : !st || st.empty ? 'empty' : st.name;
      if (st && !st.empty) {
        li.querySelector('.v').textContent = `v${st.version}`;
        li.title = `${m.one} slot ${n + 1}: ${st.name} · version ${st.version} · API ${st.api} · developer ${st.devId.toString(16)} · unit id ${st.prgId.toString(16)}`;
      }
      ol.append(li);
    }
    cols.append(col);
  }
  $('unitsBackup').disabled = !unitsKnown || !MODULES.some((m) => unitsKnown.modules[m.key].slots.some((s) => s && !s.empty));
  renderUnitSel();
}

// ----- step 2: one slot at a time — look closer, load a file into it, save it, clear it -----
let unitSel = null;      // { m, n } the slot picked in the view
let pendingUnit = null;  // a unit file that was opened and waits for a slot
const unitData = new Map(); // "osc:3" → the unit's data as read from the XD (for the details and for Save)
const unitKey = (m, n) => `${m.key}:${n}`;
const slotName = (m, n) => `${m.one.toLowerCase()} slot ${n + 1}`;
const unitStatusOf = (m, n) => unitsKnown?.modules[m.key].slots[n];
const unitUsed = (m, n) => { const st = unitStatusOf(m, n); return !!st && !st.empty; };

function renderUnitSel() {
  const box = $('unitSel');
  box.hidden = !unitSel || !unitsKnown;
  if (box.hidden) return;
  const { m, n } = unitSel;
  const st = unitStatusOf(m, n);
  const used = unitUsed(m, n);
  $('unitSelTitle').textContent = `${m.one} ${n + 1}: ${used ? st.name : 'empty'}`;
  const data = unitData.get(unitKey(m, n));
  let info = used ? `version ${st.version}` : 'Load a unit file into it.';
  if (used && data) {
    const d = describeUnitData(data);
    const params = d.params.map((x) => `${x.name} ${x.min}–${x.max}${x.type}`).join(', ');
    info = `version ${d.version} · ${d.loadSize} bytes of code · built for ${platformName(d.platform)}, SDK ${d.api}${params ? ` · parameters: ${params}` : ' · no parameters'}`;
  }
  $('unitSelInfo').textContent = info;
  $('unitSave').hidden = !used;
  $('unitClear').hidden = !used;
}

/** The whole data of one slot, from the XD. */
async function readUnitData(m, n) {
  const raw = await unitAsk(slotDataRequest(xd.channel, m.id, n), UFN.SLOT_DATA, 15000);
  const d = parseSlotData(raw);
  if (!d || !d.fits) throw new Error('the XD sent data xd500 does not understand');
  unitData.set(unitKey(m, n), Uint8Array.from(d.data));
  return { raw, data: unitData.get(unitKey(m, n)) };
}
async function refreshUnitSlot(m, n) {
  const raw = await unitAsk(slotStatusRequest(xd.channel, m.id, n), UFN.SLOT_STATUS);
  unitsKnown.modules[m.key].slots[n] = parseSlotStatus(raw);
  unitData.delete(unitKey(m, n));
}

async function selectUnitSlot(m, n) {
  unitSel = { m, n };
  renderUnits();
  if (pendingUnit) {
    if (pendingUnit.moduleId !== m.id) return toast(`"${pendingUnit.name}" is a ${moduleById(pendingUnit.moduleId).one.toLowerCase()}: pick a slot in that column.`, true);
    const unit = pendingUnit;
    return loadUnitInto(m, n, unit);
  }
  if (unitUsed(m, n) && !unitData.has(unitKey(m, n)) && xd.connected) {
    try { await readUnitData(m, n); if (unitSel?.m === m && unitSel.n === n) renderUnitSel(); } catch { /* details stay short */ }
  }
}

/** Ask yes/no in xd500's own dialog (works on top of the units view). */
function confirmBox(title, text, okLabel, note = '') {
  return new Promise((resolve) => {
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = text;
    $('confirmNote').textContent = note;
    $('confirmNote').hidden = !note;
    $('confirmYes').textContent = okLabel;
    const done = (v) => { $('confirmBox').close(); $('confirmYes').onclick = $('confirmNo').onclick = $('confirmBox').oncancel = null; resolve(v); };
    $('confirmYes').onclick = () => done(true);
    $('confirmNo').onclick = () => done(false);
    $('confirmBox').oncancel = () => done(false);
    $('confirmBox').showModal();
  });
}

/** Keep a copy of what is in a slot before xd500 changes it: units/before-change/… (or a download). → where it went */
async function backupUnitSlot(m, n) {
  const st = unitStatusOf(m, n);
  const { raw } = await readUnitData(m, n);
  const name = `${stamp()}_${m.key}_${String(n + 1).padStart(2, '0')}_${(st.name || 'unit').replace(/[^\w.-]+/g, '_')}.syx`;
  const dir = await usableFolder();
  if (dir) {
    const sub = await subfolder(await subfolder(dir, 'units'), 'before-change');
    await writeFile(sub, name, raw);
    return `${dir.name}/units/before-change/${name}`;
  }
  download(raw, name);
  return name;
}

/** Turn an opened file into a unit ready to send: { name, version, moduleId, data, from } */
async function unitFromFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.syx$/i.test(file.name)) {
    const d = parseSlotData(bytes);
    if (!d || !d.fits || !looksLikeUnitData(d.data)) throw new Error(`${file.name} is not a user unit saved from an XD`);
    const info = describeUnitData(d.data);
    return { name: info.name, version: info.version, moduleId: info.module, data: Uint8Array.from(d.data), from: file.name };
  }
  const u = await openUnitFile(bytes, file.name);
  return { name: u.name, version: u.version, moduleId: u.moduleId, data: buildUnitData(u), from: file.name };
}

/** Send one "store this unit" message and return the XD's verdict: { ok, code, text }. */
function sendUnitMessage(msg) {
  return xd.ask(msg, (m) => parseStatus(m), 30000, 0);
}

/** Is what the XD holds (data read from it) the same unit as `want`? Header and code count, not the reserved tail. */
function sameUnit(have, want) {
  if (!have || have.length < 1024 || want.length < 1024) return false;
  const keep = 1024 + describeUnitData(want).loadSize;
  return have.length >= keep && want.length >= keep && want.subarray(0, keep).every((b, i) => b === have[i]);
}

/**
 * Store a unit in a slot and check it by reading it back → true when identical. Throws when the XD refuses.
 * Uses the way of sending the XD accepted before; without one it tries the variants (a refusal stores nothing).
 */
async function storeUnit(m, n, data, name, lines) {
  const proven = settings.unitWrite;
  const variants = proven ? [proven] : UNIT_WRITE_VARIANTS;
  let accepted = null;
  let last = null;
  let skipLead = null;
  for (const v of variants) {
    if (v.lead === skipLead) continue;
    const st = await sendUnitMessage(slotDataMessage(xd.channel, m.id, n, data, v));
    last = st;
    lines.push(`${m.key} ${n + 1} "${name}": sent with lead ${v.lead}, checksum over ${v.crc} → XD: ${st.text} (${st.code.toString(16)})`);
    if (st.ok) { accepted = v; break; }
    if ([0x29, 0x2a].includes(st.code)) break;          // wrong platform / SDK version: no variant will change that
    if (st.code !== 0x28) skipLead = v.lead;            // not a checksum complaint: this layout is wrong, try the other
  }
  if (!accepted) {
    await refreshUnitSlot(m, n).catch(() => {});
    throw new Error(last && [0x29, 0x2a].includes(last.code)
      ? `the XD refused "${name}": ${last.text} (it is built for something this XD can't run)`
      : `the XD refused "${name}" (answer: ${last ? last.text : 'none'}). Nothing was stored`);
  }
  await new Promise((r) => setTimeout(r, 400));
  await refreshUnitSlot(m, n);
  const now = unitStatusOf(m, n);
  const back = (await readUnitData(m, n)).data;
  const same = sameUnit(back, data);
  lines.push(`   read back: "${now?.name}" v${now?.version}, ${back.length} bytes, ${same ? 'identical' : 'DIFFERENT'}`);
  if (!proven) { settings.unitWrite = accepted; saveSettings(settings); }
  return same;
}

async function loadUnitInto(m, n, unit) {
  if (!xd.connected) return toast('Connect the XD first.', true);
  const lines = [`xd500 ${VERSION} · ${xd.label}`, `"${unit.name}" v${unit.version} from ${unit.from} → ${slotName(m, n)}; ${unit.data.length} bytes`];
  try {
    if (unit.moduleId !== m.id) throw new Error(`"${unit.name}" is a ${moduleById(unit.moduleId).one.toLowerCase()}, and this is a ${m.one.toLowerCase()} slot`);
    const info = unitsKnown.modules[m.key].info;
    const d = describeUnitData(unit.data);
    if (info && d.loadSize > info.maxProgramSize) throw new Error(`"${unit.name}" is too large for a ${m.one.toLowerCase()} slot (${d.loadSize} bytes, the XD takes ${info.maxProgramSize})`);
    const used = unitUsed(m, n);
    const proven = settings.unitWrite; // the way of sending that the XD accepted before
    if (!proven && used) {
      pendingUnit = unit;
      renderUnits();
      return toast('For the very first load, pick an EMPTY slot. xd500 has to find out how the XD wants units sent, and an empty slot can\'t lose anything. After that any slot works.', true);
    }
    const old = used ? unitStatusOf(m, n) : null;
    const yes = await confirmBox(
      old ? `Replace "${old.name}" with "${unit.name}"?` : `Load "${unit.name}" into ${slotName(m, n)}?`,
      old ? `${m.one} slot ${n + 1} now holds "${old.name}" v${old.version}. It is saved to a file first, then replaced by "${unit.name}" v${unit.version}.`
        : `"${unit.name}" v${unit.version} goes into the empty ${slotName(m, n)}. Nothing else on the XD changes.`,
      old ? 'Back up and replace' : 'Load',
      proven ? '' : 'First load: xd500 tries the possible ways of sending. The XD refuses the wrong ones without storing anything; the one it accepts is remembered.');
    if (!yes) return;
    pendingUnit = null;
    $('unitsFile').hidden = true;
    $('unitsStatus').textContent = `Loading "${unit.name}" into ${slotName(m, n)}…`;
    if (old) lines.push(`Backup of "${old.name}": ${await backupUnitSlot(m, n)}`);

    const same = await storeUnit(m, n, unit.data, unit.name, lines);
    unitSel = { m, n };
    $('unitsStatus').textContent = same ? `"${unit.name}" is in ${slotName(m, n)}, checked.` : `"${unit.name}" was sent to ${slotName(m, n)}, but reads back different.`;
    toast(same ? `Loaded "${unit.name}" into ${slotName(m, n)} and checked it.` : `"${unit.name}" was accepted by the XD but reads back different in ${slotName(m, n)}. Clear the slot if it misbehaves.`, !same, lines.join('\n'));
  } catch (err) {
    $('unitsStatus').textContent = `Not loaded: ${err.message}`;
    toast(`Loading "${unit.name}" failed: ${err.message}.`, true, lines.join('\n'));
  } finally {
    renderUnits();
  }
}

async function clearUnitSlot() {
  if (!unitSel || !xd.connected) return;
  const { m, n } = unitSel;
  const st = unitStatusOf(m, n);
  if (!unitUsed(m, n)) return;
  if (!(await confirmBox(`Clear ${slotName(m, n)}?`, `"${st.name}" v${st.version} is saved to a file first, then removed from the XD. Programs that use it will be silent or dry until a unit is in that slot again.`, 'Back up and clear'))) return;
  const lines = [`xd500 ${VERSION} · ${xd.label}`];
  try {
    const where = await backupUnitSlot(m, n);
    lines.push(`Backup: ${where}`);
    const res = await xd.ask(clearSlotMessage(xd.channel, m.id, n), (msg) => parseStatus(msg), 15000, 0);
    lines.push(`clear → XD: ${res.text} (${res.code.toString(16)})`);
    if (!res.ok) throw new Error(`the XD answered "${res.text}"`);
    await refreshUnitSlot(m, n);
    const gone = !unitUsed(m, n);
    $('unitsStatus').textContent = gone ? `Cleared ${slotName(m, n)}. Backup: ${where}` : `The XD confirmed, but ${slotName(m, n)} still shows a unit.`;
    toast(gone ? `Cleared ${slotName(m, n)} ("${st.name}"). Backup: ${where}` : `Clearing ${slotName(m, n)}: the XD confirmed but the slot still holds a unit.`, !gone, lines.join('\n'));
  } catch (err) {
    toast(`Clearing ${slotName(m, n)} failed: ${err.message}.`, true, lines.join('\n'));
  } finally {
    renderUnits();
  }
}

async function saveUnitSlot() {
  if (!unitSel || !xd.connected) return;
  const { m, n } = unitSel;
  try {
    const { raw } = await readUnitData(m, n);
    const name = `${m.key}_${String(n + 1).padStart(2, '0')}_${(unitStatusOf(m, n).name || 'unit').replace(/[^\w.-]+/g, '_')}.syx`;
    download(raw, name);
    toast(`Saved ${name}`);
  } catch (err) { toast(`Saving the unit failed: ${err.message}`, true); }
}

$('unitCols').addEventListener('click', (e) => {
  const li = e.target.closest('.unitslot');
  if (!li || !unitsKnown) return;
  selectUnitSlot(MODULES.find((m) => m.key === li.dataset.module), Number(li.dataset.slot));
});
$('unitLoad').addEventListener('click', () => { if (unitSel) $('unitFileInput').click(); });
$('unitFileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !unitSel) return;
  try { await loadUnitInto(unitSel.m, unitSel.n, await unitFromFile(file)); } catch (err) { toast(err.message, true); }
});
$('unitClear').addEventListener('click', clearUnitSlot);
$('unitSave').addEventListener('click', saveUnitSlot);

/** Send a request and take the first XD message with function `fn` (an error status rejects). */
const unitAsk = (msg, fn, timeout = 2000) => xd.ask(msg, (m) => (bodyOf(m, fn) ? Uint8Array.from(m) : null), timeout, 1);

async function readUnits() {
  if (!xd.connected) return toast('Connect the XD first.', true);
  const total = 1 + MODULES.reduce((n, m) => n + 1 + m.slots, 0);
  let done = 0;
  const step = (label) => { done++; $('unitsBar').style.width = `${(done / total) * 100}%`; $('unitsStatus').textContent = label; };
  const lines = [`xd500 ${VERSION} · ${xd.label} · MIDI channel ${xd.channel + 1}`];
  $('unitsBarWrap').hidden = false;
  $('unitsRead').disabled = true;
  const result = { api: null, modules: {} };
  const started = Date.now();
  let silent = 0; // requests in a row without an answer: after a few, stop instead of waiting through all slots
  const miss = (err) => { silent = /timeout/.test(err.message) ? silent + 1 : 0; if (silent >= 3) throw new Error('the XD does not answer these requests'); };
  try {
    try {
      const raw = await unitAsk(apiVersionRequest(xd.channel), UFN.API_VERSION);
      result.api = parseApiVersion(raw);
      lines.push(`API version: ${raw.length} bytes  ${hex(raw, 16)}  → platform ${result.api?.platform}, ${result.api?.version}`);
    } catch (err) { lines.push(`API version: ${err.message}`); miss(err); }
    step('Asked for the unit API version');
    for (const m of MODULES) {
      const mod = { info: null, slots: [] };
      result.modules[m.key] = mod;
      try {
        const raw = await unitAsk(moduleInfoRequest(xd.channel, m.id), UFN.MODULE_INFO);
        mod.info = parseModuleInfo(raw);
        lines.push(`${m.key} info: ${raw.length} bytes  ${hex(raw, 24)}  → ${mod.info ? `max slot ${mod.info.maxSlotSize}, max program ${mod.info.maxProgramSize}, slots ${mod.info.slotCount}` : 'not understood'}`);
      } catch (err) { lines.push(`${m.key} info: ${err.message}`); miss(err); }
      step(`${m.name}…`);
      let emptyShown = false;
      for (let n = 0; n < m.slots; n++) {
        try {
          const raw = await unitAsk(slotStatusRequest(xd.channel, m.id, n), UFN.SLOT_STATUS);
          const st = parseSlotStatus(raw);
          silent = 0;
          mod.slots.push(st);
          if (!st.empty || st.unknown || !emptyShown) { // the first empty one is listed too, to show what an empty reply looks like
            lines.push(`${m.key} ${String(n + 1).padStart(2, '0')}: ${raw.length} bytes, lead [${hex(st.lead)}]  ${st.unknown ? 'NOT UNDERSTOOD' : st.empty ? 'EMPTY' : `"${st.name}" v${st.version} api ${st.api} platform ${st.platform} module ${st.module}`}\n      data ${hex(st.raw, 40)}`);
            if (st.empty) emptyShown = true;
          }
        } catch (err) {
          mod.slots.push(null);
          if (!emptyShown) { lines.push(`${m.key} ${String(n + 1).padStart(2, '0')}: ${err.message} (further ones like this not listed)`); emptyShown = true; }
          miss(err);
        }
        step(`${m.name}: slot ${n + 1} of ${m.slots}`);
      }
    }
    unitsKnown = result;
    unitData.clear();
    lines.push('First messages:', xd.traceText(started).split('\n').slice(0, 8).join('\n'));
    const used = MODULES.map((m) => `${m.name.toLowerCase()} ${result.modules[m.key].slots.filter((s) => s && !s.empty).length}`).join(', ');
    $('unitsStatus').textContent = `On the XD: ${used}.${result.api ? ` Unit API ${result.api.version}.` : ''}`;
    toast(`Read the XD's user slots: ${used}.`, false, lines.join('\n'));
  } catch (err) {
    $('unitsStatus').textContent = `Reading stopped: ${err.message}`;
    lines.push('MIDI messages:', xd.traceText(started));
    toast(`Reading the user slots failed: ${err.message}`, true, lines.join('\n'));
  } finally {
    $('unitsBarWrap').hidden = true;
    $('unitsRead').disabled = false;
    renderUnits();
  }
}

/** Read the full data of every used slot → { entries (one .syx per unit + units.json), count, lines }. */
async function readAllUnits(label = 'Reading') {
  const jobs = [];
  for (const m of MODULES) unitsKnown.modules[m.key].slots.forEach((st, n) => { if (st && !st.empty) jobs.push({ m, n, st }); });
  const lines = [`xd500 ${VERSION} · ${xd.label}`];
  const entries = [];
  const index = { xdlib: VERSION, synth: xd.label, date: new Date().toISOString(), api: unitsKnown.api, units: [] };
  $('unitsBarWrap').hidden = false;
  try {
    for (const [k, { m, n, st }] of jobs.entries()) {
      $('unitsStatus').textContent = `${label} ${m.one.toLowerCase()} ${n + 1}: ${st.name}…`;
      $('unitsBar').style.width = `${(k / Math.max(jobs.length, 1)) * 100}%`;
      const { raw, data } = await readUnitData(m, n);
      const file = `${m.key}_${String(n + 1).padStart(2, '0')}_${st.name.replace(/[^\w.-]+/g, '_') || 'unit'}.syx`;
      entries.push({ name: file, data: raw });
      index.units.push({ module: m.key, slot: n + 1, name: st.name, version: st.version, api: st.api, devId: st.devId, prgId: st.prgId, file, bytes: raw.length });
      lines.push(`${m.key} ${String(n + 1).padStart(2, '0')} "${st.name}" v${st.version}: ${data.length} bytes`);
    }
  } finally {
    $('unitsBarWrap').hidden = true;
  }
  entries.push({ name: 'units.json', data: new TextEncoder().encode(JSON.stringify(index, null, 2) + '\n') });
  return { entries, count: jobs.length, lines };
}

/** Save a units backup zip into the backup folder's units/ (or as a download) → where it went. */
async function saveUnitsZip(entries, name) {
  const bytes = await writeZip(entries);
  const dir = await usableFolder();
  if (dir) {
    await writeFile(await subfolder(dir, 'units'), name, bytes);
    return `${dir.name}/units/${name}`;
  }
  download(bytes, name);
  return name;
}

async function backupUnits() {
  if (!xd.connected || !unitsKnown) return;
  if (!MODULES.some((m) => unitsKnown.modules[m.key].slots.some((s) => s && !s.empty))) return toast('No user units on the XD to back up.');
  $('unitsBackup').disabled = true;
  let lines = [];
  try {
    const all = await readAllUnits();
    lines = all.lines;
    const where = await saveUnitsZip(all.entries, `xd-units-${stamp()}.zip`);
    $('unitsStatus').textContent = `Backed up ${all.count} unit${all.count > 1 ? 's' : ''}: ${where}`;
    toast(`Backed up ${all.count} user unit${all.count > 1 ? 's' : ''} from the XD: ${where}`, false, lines.join('\n'));
  } catch (err) {
    $('unitsStatus').textContent = `Backup stopped: ${err.message}`;
    toast(`Backing up the user units failed: ${err.message}. Nothing on the XD was changed.`, true, lines.join('\n'));
  } finally {
    renderUnits();
  }
}

// ----- restore a whole backup -----
let restoreStop = false;

/** Read a units backup zip → Map "osc:3" → { m, n, name, version, data } */
async function readUnitsBackup(file) {
  const entries = await readZip(new Uint8Array(await file.arrayBuffer()));
  const idx = entries.find((e) => e.name === 'units.json');
  let listed = [];
  try { listed = idx ? JSON.parse(new TextDecoder().decode(idx.data)).units || [] : []; } catch { listed = []; }
  const out = new Map();
  for (const e of entries) {
    if (!/\.syx$/i.test(e.name)) continue;
    const d = parseSlotData(e.data);
    if (!d || !d.fits || !looksLikeUnitData(d.data)) continue;
    const info = describeUnitData(d.data);
    const m = moduleById(info.module);
    const fromIndex = listed.find((u) => u.file === e.name);
    const fromName = e.name.match(/^[a-z]+_(\d+)_/);
    const n = (fromIndex ? fromIndex.slot : fromName ? Number(fromName[1]) : 0) - 1;
    if (!m || !(n >= 0 && n < m.slots)) continue;
    out.set(unitKey(m, n), { m, n, name: info.name, version: info.version, data: Uint8Array.from(d.data) });
  }
  if (!out.size) throw new Error(`${file.name} holds no user units xd500 can read (pick an xd-units-….zip made by "Back up to file")`);
  return out;
}

async function restoreUnits(file) {
  if (!xd.connected) return toast('Connect the XD first.', true);
  let lines = [`xd500 ${VERSION} · ${xd.label}`, `Restore from ${file.name}`];
  $('unitsRestore').disabled = true;
  try {
    const backup = await readUnitsBackup(file);
    if (!unitsKnown) await readUnits();
    // 1. Read what the XD holds now: needed to compare, and it becomes the "before restore" backup.
    const now = await readAllUnits('Comparing with');
    lines = lines.concat(now.lines.slice(1));

    // 2. What would change?
    const rows = [];
    for (const m of MODULES) {
      for (let n = 0; n < m.slots; n++) {
        const want = backup.get(unitKey(m, n));
        const used = unitUsed(m, n);
        const have = used ? unitStatusOf(m, n) : null;
        if (want && used && sameUnit(unitData.get(unitKey(m, n)), want.data)) continue;
        if (want) rows.push({ m, n, kind: used ? 'replace' : 'load', want, have, on: true });
        else if (used) rows.push({ m, n, kind: 'clear', have, on: false });
      }
    }
    const doable = rows.filter((r) => r.kind !== 'clear');
    if (!rows.length) {
      $('unitsStatus').textContent = `The XD already holds exactly the units of ${file.name}.`;
      return toast(`Nothing to restore: the XD already matches ${file.name}.`);
    }

    // 3. Let the user choose
    const list = $('restoreList');
    const sync = () => {
      const n = rows.filter((r) => r.on).length;
      $('restoreGo').textContent = n ? `Restore ${n} slot${n > 1 ? 's' : ''}` : 'Nothing ticked';
      $('restoreGo').disabled = !n;
    };
    const draw = () => {
      list.replaceChildren(...rows.map((r) => {
        const li = document.createElement('li');
        li.innerHTML = '<label><input type="checkbox"><span class="n"></span><span class="what"></span></label>';
        const box = li.querySelector('input');
        box.checked = r.on;
        box.addEventListener('change', () => { r.on = box.checked; sync(); });
        li.querySelector('.n').textContent = `${m3(r.m)} ${r.n + 1}`;
        li.querySelector('.what').textContent = r.kind === 'load' ? `load "${r.want.name}" v${r.want.version} (slot is empty now)`
          : r.kind === 'replace' ? `"${r.have.name}" v${r.have.version}  →  "${r.want.name}" v${r.want.version}`
          : `clear "${r.have.name}" v${r.have.version} (not in the backup)`;
        if (r.kind === 'clear') li.classList.add('clear');
        return li;
      }));
      sync();
    };
    const extra = rows.filter((r) => r.kind === 'clear').length;
    $('restoreTitle').textContent = `Restore units from ${file.name}?`;
    $('restoreNote').textContent = `${doable.length} slot${doable.length === 1 ? '' : 's'} differ${doable.length === 1 ? 's' : ''} from the backup.` +
      (extra ? ` ${extra} unit${extra > 1 ? 's are' : ' is'} on the XD but not in the backup: left alone unless you tick ${extra > 1 ? 'them' : 'it'}.` : '') +
      ' The units on the XD now are saved to a new backup file first.';
    $('restoreExactRow').hidden = !extra;
    $('restoreExact').checked = false;
    $('restoreExact').onchange = () => { rows.forEach((r) => { if (r.kind === 'clear') r.on = $('restoreExact').checked; }); draw(); };
    draw();
    $('unitsStatus').textContent = 'Choose what to restore…';
    const go = await new Promise((resolve) => {
      const done = (v) => { $('restoreBox').close(); resolve(v); };
      $('restoreGo').onclick = () => done(true);
      $('restoreCancel').onclick = () => done(false);
      $('restoreBox').oncancel = () => done(false);
      $('restoreBox').showModal();
    });
    const todo = rows.filter((r) => r.on);
    if (!go || !todo.length) { $('unitsStatus').textContent = 'Restore cancelled. Nothing was changed.'; return; }

    // 4. Backup of the present state, then write
    const where = await saveUnitsZip(now.entries, `xd-units-${stamp()}-before-restore.zip`);
    lines.push(`Backup before restore: ${where}`);
    restoreStop = false;
    $('unitsBarWrap').hidden = false;
    $('unitsStop').hidden = false;
    const done = [];
    const wrong = [];
    try {
      for (const [k, r] of todo.entries()) {
        if (restoreStop) break;
        $('unitsBar').style.width = `${(k / todo.length) * 100}%`;
        const what = r.kind === 'clear' ? `Clearing ${slotName(r.m, r.n)}` : `Restoring "${r.want.name}" to ${slotName(r.m, r.n)}`;
        $('unitsStatus').textContent = `${what} (${k + 1} of ${todo.length})…`;
        if (r.kind === 'clear') {
          const res = await xd.ask(clearSlotMessage(xd.channel, r.m.id, r.n), (msg) => parseStatus(msg), 15000, 0);
          lines.push(`${r.m.key} ${r.n + 1}: clear → XD: ${res.text}`);
          if (!res.ok) throw new Error(`clearing ${slotName(r.m, r.n)}: the XD answered "${res.text}"`);
          await refreshUnitSlot(r.m, r.n);
        } else if (!(await storeUnit(r.m, r.n, r.want.data, r.want.name, lines))) {
          wrong.push(`${m3(r.m)} ${r.n + 1}`);
        }
        done.push(r);
      }
    } finally {
      $('unitsBarWrap').hidden = true;
      $('unitsStop').hidden = true;
    }
    const left = todo.length - done.length;
    const text = `Restored ${done.length} of ${todo.length} slot${todo.length > 1 ? 's' : ''} from ${file.name}` +
      (left ? ` (stopped; ${left} not done)` : '') + (wrong.length ? `; read back different: ${wrong.join(', ')}` : ', all checked') + `. Before-restore backup: ${where}`;
    $('unitsStatus').textContent = text;
    toast(text, !!wrong.length || !!left, lines.join('\n'));
  } catch (err) {
    $('unitsStatus').textContent = `Restore stopped: ${err.message}`;
    toast(`Restoring units stopped: ${err.message}. Units already restored stay; the rest is unchanged.`, true, lines.join('\n'));
  } finally {
    $('unitsRestore').disabled = false;
    renderUnits();
  }
}
const m3 = (m) => ({ osc: 'Osc', modfx: 'Mod', delfx: 'Delay', revfx: 'Reverb' }[m.key]);

/** A unit file was opened or dropped: it waits until you click the slot it should go into. */
async function showUnitFile(file) {
  try {
    const unit = await unitFromFile(file);
    const m = moduleById(unit.moduleId);
    pendingUnit = unit;
    const d = describeUnitData(unit.data);
    const text = `${file.name}: ${m.one.toLowerCase()} "${unit.name}", version ${unit.version}, ${d.loadSize} bytes of code.`;
    $('unitsFile').hidden = false;
    $('unitsFile').textContent = `${text} Click a slot under ${m.name} to load it there (Esc or Close to forget it).`;
    if (!$('units').open) { $('units').showModal(); if (!unitsKnown && xd.connected) readUnits(); }
    renderUnits();
    toast(text);
  } catch (err) {
    toast(err.message, true);
  }
}

// The line at the top of the units view is a notification: red when something went wrong, "…" while busy.
new MutationObserver(() => {
  const t = $('unitsStatus').textContent;
  $('unitsStatus').classList.toggle('error', /^(Not loaded|Reading stopped|Backup stopped|Restore stopped)|reads back different|read back different|still shows|not done\)/.test(t));
  $('unitsStatus').classList.toggle('busy', /…$/.test(t));
}).observe($('unitsStatus'), { childList: true, characterData: true, subtree: true });
$('unitsBtn').addEventListener('click', () => { renderUnits(); $('units').showModal(); if (!unitsKnown && xd.connected) readUnits(); });
$('unitsClose').addEventListener('click', () => $('units').close());
$('units').addEventListener('close', () => { pendingUnit = null; $('unitsFile').hidden = true; });
$('unitsRead').addEventListener('click', readUnits);
$('unitsBackup').addEventListener('click', backupUnits);
$('unitsRestore').addEventListener('click', () => $('unitsRestoreInput').click());
$('unitsRestoreInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restoreUnits(f); });
$('unitsStop').addEventListener('click', () => { restoreStop = true; $('unitsStatus').textContent = 'Stopping after this unit…'; });

// ---------------- collapsible sections in the right column ----------------
// Pinned = stays open. Unpinned = stays closed; it opens only while you use it (click the heading, or drag
// something over it) and closes by itself when you're done: the pointer leaves it, or the drag ends.
// The Program section is always open. Which sections are pinned is remembered in this browser.
const FOLD_KEY = 'xdlib-panels';
let foldState = {};
try { foldState = JSON.parse(localStorage.getItem(FOLD_KEY) || '{}'); } catch { foldState = {}; }
const folds = [...document.querySelectorAll('.side .fold')];
const foldOf = (el) => (foldState[el.dataset.fold] ||= { pinned: el.dataset.fold !== 'tray' });
// The tray folds away by default (Ben, 20261124.28): its heading still shows how many sounds are in it.
if (!foldState.trayDefault28) { foldState.tray = { pinned: false }; foldState.trayDefault28 = { pinned: true }; }
const foldTimers = new Map();
let dragOpened = new Set();
for (const el of folds) foldOf(el).open = !!foldOf(el).pinned;

function applyFolds() {
  for (const el of folds) {
    const st = foldOf(el);
    if (st.pinned) st.open = true;
    el.classList.toggle('closed', !st.open);
    el.querySelector('h2').setAttribute('aria-expanded', String(st.open));
    const pin = el.querySelector('.pinbtn');
    pin.classList.toggle('on', st.pinned);
    pin.dataset.tip = st.pinned
      ? 'Pinned: stays open. Click to unpin; it then stays closed until you need it'
      : 'Pin: keep this section open. Unpinned, it opens while you use it and closes again by itself';
    pin.setAttribute('aria-pressed', String(st.pinned));
  }
  const pins = Object.fromEntries(Object.entries(foldState).map(([k, v]) => [k, { pinned: !!v?.pinned }]));
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(pins)); } catch { /* this session only */ }
}
function openFold(el) {
  clearTimeout(foldTimers.get(el));
  if (!foldOf(el).open) { foldOf(el).open = true; applyFolds(); }
}
/** Close an unpinned section after a moment, unless it's in use (pointer over it, typing in it, mid-drag). */
function closeFoldSoon(el, delay = 900) {
  clearTimeout(foldTimers.get(el));
  if (foldOf(el).pinned) return;
  foldTimers.set(el, setTimeout(() => {
    if (foldOf(el).pinned || !foldOf(el).open) return;
    if (el.matches(':hover') || el.contains(document.activeElement) && document.activeElement.matches('input, textarea') || drag) return closeFoldSoon(el, 1500);
    foldOf(el).open = false;
    applyFolds();
  }, delay));
}
for (const el of folds) {
  const h2 = el.querySelector('h2');
  // One inner wrapper, so the section can glide shut instead of snapping.
  const body = el.querySelector('.foldbody');
  const inner = Object.assign(document.createElement('div'), { className: 'foldinner' });
  inner.append(...body.childNodes);
  body.append(inner);
  h2.insertAdjacentHTML('beforeend', `<span class="foldspace"></span><button type="button" class="pinbtn" data-tip-right data-tip-wide aria-label="Pin section">${icon('pin')}</button><span class="foldchev">${icon('chevronDown')}</span>`);
  h2.tabIndex = 0;
  h2.setAttribute('role', 'button');
  const toggle = () => {
    if (foldOf(el).pinned) return; // pinned sections stay open
    if (foldOf(el).open) { clearTimeout(foldTimers.get(el)); foldOf(el).open = false; applyFolds(); } else openFold(el);
  };
  h2.addEventListener('click', (e) => {
    if (e.target.closest('.pinbtn')) {
      foldOf(el).pinned = !foldOf(el).pinned;
      applyFolds();
      return;
    }
    if (e.target.closest('.tipmark, .link')) return;
    toggle();
  });
  h2.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === h2) { e.preventDefault(); e.stopPropagation(); toggle(); } });
  el.addEventListener('pointerenter', () => clearTimeout(foldTimers.get(el)));
  el.addEventListener('pointerleave', () => closeFoldSoon(el));
  // Dragging something over a closed section opens it for the drop; it closes again when the drag is over.
  el.addEventListener('dragenter', () => { if (!foldOf(el).open) { dragOpened.add(el); openFold(el); } });
}
for (const type of ['dragend', 'drop']) {
  document.addEventListener(type, () => { const opened = dragOpened; dragOpened = new Set(); setTimeout(() => opened.forEach((el) => closeFoldSoon(el, 900)), 0); }, true);
}
applyFolds();

placeIcons();
renderLog();
readSettings();
loadValue(XD_KEY).then((v) => { if (v?.programs?.length === SLOTS && !synthKnown) { synthKnown = v; render(); } });
reopenLibrary();
autoConnect();
$('version').textContent = RELEASE;
$('version').dataset.tip = `xd500 ${RELEASE} · build ${VERSION} (the date of the last change, then its number that day)`;
document.title = `xd500 ${VERSION}`;
render();


// ---------------- the XD's GLOBAL settings (TABLE 1 of Korg's MIDI document) ----------------
// Read from the XD, changed here, written back as one global dump. The favourites (28–59) are left alone (they have
// their own place), and so is the MIDI channel: changing it would cut xd500 off. Before every write the settings as
// they were go to xd500-files/global/ (when a folder is known), and "Undo last write" puts them back.
const onOff = ['Off', 'On'];
const signed = (v) => (v > 127 ? v - 256 : v);
const GLOBAL_PARAMS = [
  ['Sound', [
    [4, 'Master tune', { min: -50, max: 50, signed: true, unit: ' ct' }],
    [5, 'Transpose', { min: -12, max: 12, signed: true }],
    [9, 'Velocity curve', ['Type 1', 'Type 2', 'Type 3', 'Type 4', 'Type 5', 'Type 6', 'Type 7', 'Type 8', 'Const 127']],
    [10, 'Knob mode', ['Jump', 'Catch', 'Scale']],
    [8, 'Local SW', onOff],
    [7, 'Damper polarity', ['−', '+']],
    [6, 'Metronome', onOff],
  ]],
  ['MIDI', [
    [16, 'MIDI channel', { readOnly: true }],
    [15, 'MIDI route', ['USB + MIDI', 'USB']],
    [17, 'Clock source', ['Auto (USB)', 'Auto (MIDI)', 'Internal']],
    [18, 'En/Rx Transport', onOff],
    [19, 'MIDI Rx Prog Chg', onOff], [20, 'MIDI Rx CC', onOff], [21, 'MIDI Rx PitchBend', onOff],
    [22, 'MIDI Tx Prog Chg', onOff], [23, 'MIDI Tx CC', onOff], [24, 'MIDI Tx PitchBend', onOff],
  ]],
  ['Sync', [
    [11, 'Sync In unit', ['16th note', '8th note']], [12, 'Sync Out unit', ['16th note', '8th note']],
    [13, 'Sync In polarity', ['Rise', 'Fall']], [14, 'Sync Out polarity', ['Rise', 'Fall']],
  ]],
  ['Other', [
    [25, 'Parameter display', ['Normal', 'All']],
    [26, 'Brightness', { min: 0, max: 9, show: (v) => String(v + 1) }],
    [27, 'Auto power off', onOff],
    [60, 'Poly chain', ['Off', 'Master', 'Slave']],
    [61, 'Oscilloscope', { values: [[2, 'On'], [1, 'Off']], same: { 0: 2 } }],
    [62, 'SHIFT + 1–16', ['Favorites', 'Active step']],
  ]],
];
const GLOBAL_TIPS = {
  16: 'The XD\'s MIDI channel. Change it on the XD itself: xd500 talks to the XD on this channel.',
  17: 'Auto: the XD follows a MIDI clock when one comes in (xd500\'s Play needs this).',
  18: 'Start/Stop from and to other gear (xd500\'s Play needs this On).',
  20: 'xd500 sends knob changes to the XD as control changes: keep this On.',
  23: 'The XD sends its knob changes, so xd500 follows them: keep this On.',
  22: 'The XD tells xd500 when you choose a program on it.',
  19: 'xd500 switches the XD to the slot you select.',
};
const editableGlobal = new Set(GLOBAL_PARAMS.flatMap(([, rows]) => rows.filter(([, , o]) => !o?.readOnly).map(([k]) => k)));
let globalRead = null; // the settings as read from the XD
let globalEdit = null; // with your changes
let globalBefore = null; // as they were before the last write (for Undo)
const gShow = (k, v, opt) => {
  if (Array.isArray(opt)) return opt[v] ?? `? ${v}`;
  if (opt?.values) { const w = opt.same?.[v] ?? v; return opt.values.find(([x]) => x === w)?.[1] ?? `? ${v}`; }
  if (opt?.readOnly) return k === 16 ? String(v + 1) : String(v);
  if (opt?.show) return opt.show(v);
  const n = opt?.signed ? signed(v) : v;
  return `${n > 0 && opt?.signed ? '+' : ''}${n}${opt?.unit || ''}`;
};
function renderGlobal() {
  const box = $('globalCols');
  if (!globalEdit) { box.replaceChildren(); $('globalWrite').disabled = true; $('globalRevert').disabled = true; return; }
  const changed = [...editableGlobal].filter((k) => globalEdit[k] !== globalRead[k]);
  box.innerHTML = GLOBAL_PARAMS.map(([title, rows]) => `<section class="gcol"><h3>${title}</h3>${rows.map(([k, name, opt]) => {
    const v = globalEdit[k], was = globalRead[k], diff = v !== was;
    let ctl;
    if (opt?.readOnly) ctl = `<b class="gro">${escapeHtml(gShow(k, v, opt))}</b>`;
    else if (Array.isArray(opt) || opt?.values) {
      const list = Array.isArray(opt) ? opt.map((l, i) => [i, l]) : opt.values;
      const cur = opt?.same?.[v] ?? v;
      ctl = `<select class="gsel" data-k="${k}">${list.map(([x, l]) => `<option value="${x}"${x === cur ? ' selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select>`;
    } else {
      ctl = `<span class="stepper gstep" data-k="${k}"><button type="button" class="sdown" aria-label="Down">◂</button><b>${escapeHtml(gShow(k, v, opt))}</b><button type="button" class="sup" aria-label="Up">▸</button></span>`;
    }
    const tip = GLOBAL_TIPS[k] ? ` data-tip="${escapeHtml(GLOBAL_TIPS[k])}" data-tip-wide` : '';
    return `<div class="grow${diff ? ' diff' : ''}"><span${tip}>${escapeHtml(name)}</span><span class="gwas">${diff ? `XD ${escapeHtml(gShow(k, was, opt))}` : ''}</span>${ctl}</div>`;
  }).join('')}</section>`).join('');
  $('globalWrite').disabled = !changed.length || !xd.connected;
  $('globalRevert').disabled = !changed.length;
  $('globalStatus').classList.remove('error');
  $('globalStatus').textContent = changed.length
    ? `${changed.length} setting${changed.length > 1 ? 's' : ''} changed here: Write to XD puts ${changed.length > 1 ? 'them' : 'it'} on the XD (the settings as they are now are kept first).`
    : `The XD's global settings as read at ${readAt(globalReadAt)}. Favourites have their own section; the MIDI channel is changed on the XD itself.`;
  $('globalUndo').hidden = !globalBefore;
}
let globalReadAt = 0;
async function readGlobalSettings() {
  if (!xd.connected) return;
  $('globalStatus').textContent = 'Reading the XD\'s global settings…';
  try {
    const g = await xd.readGlobal();
    if (!g?.bin || g.bin.length < 63 || String.fromCharCode(...g.bin.subarray(0, 4)) !== 'GLOB') throw new Error('the XD sent something unexpected');
    globalRead = g.bin.slice(); globalEdit = g.bin.slice(); globalReadAt = Date.now();
    if (synthKnown) synthKnown.global = g.bin.slice();
    renderGlobal();
    markPlayStep();
  } catch (err) {
    $('globalStatus').textContent = `Couldn't read the global settings: ${err.message}`;
    $('globalStatus').classList.add('error');
  }
}
function setGlobal(k, v) {
  const opt = GLOBAL_PARAMS.flatMap(([, r]) => r).find(([x]) => x === k)?.[2];
  if (opt && !Array.isArray(opt) && !opt.values && !opt.readOnly) {
    const n = Math.max(opt.min, Math.min(opt.max, v));
    globalEdit[k] = opt.signed ? n & 0xff : n;
  } else globalEdit[k] = v;
  renderGlobal();
}
$('globalCols').addEventListener('change', (e) => { const s = e.target.closest('.gsel'); if (s) setGlobal(Number(s.dataset.k), Number(s.value)); });
$('globalCols').addEventListener('click', (e) => {
  const b = e.target.closest('.gstep button');
  if (!b) return;
  const k = Number(b.parentElement.dataset.k);
  const opt = GLOBAL_PARAMS.flatMap(([, r]) => r).find(([x]) => x === k)[2];
  const cur = opt.signed ? signed(globalEdit[k]) : globalEdit[k];
  setGlobal(k, cur + (b.classList.contains('sup') ? 1 : -1) * (e.shiftKey ? 5 : 1));
});
$('globalCols').addEventListener('wheel', (e) => {
  const st = e.target.closest('.gstep');
  if (!st) return;
  e.preventDefault();
  const k = Number(st.dataset.k);
  const opt = GLOBAL_PARAMS.flatMap(([, r]) => r).find(([x]) => x === k)[2];
  const cur = opt.signed ? signed(globalEdit[k]) : globalEdit[k];
  setGlobal(k, cur + (e.deltaY < 0 ? 1 : -1));
}, { passive: false });
async function writeGlobalSettings(target, label) {
  if (!xd.connected || xd.playing) return toast(xd.playing ? 'Stop the sequence first.' : 'Connect the XD first.', true);
  $('globalWrite').disabled = true;
  try {
    // Read again right before writing: only the settings changed here differ, the rest (favourites too) stays as the XD has it.
    const fresh = await xd.readGlobal();
    const out = fresh.bin.slice();
    for (const k of editableGlobal) if (target[k] !== globalRead[k]) out[k] = target[k];
    const before = fresh.bin.slice();
    try {
      const dir = await usableFolder();
      if (dir) await writeFile(await subfolder(dir, 'global'), `xd-global-${stamp()}${String(new Date().getSeconds()).padStart(2, '0')}-before-write.syx`, globalDumpBytes(before));
    } catch { /* the in-memory copy still allows Undo */ }
    await xd.writeGlobal(out, { may: (i) => editableGlobal.has(i), what: 'Global settings' });
    const check = await xd.readGlobal();
    const wrong = [...editableGlobal].filter((k) => check.bin[k] !== out[k]);
    globalBefore = before;
    globalRead = check.bin.slice(); globalEdit = check.bin.slice(); globalReadAt = Date.now();
    if (synthKnown) synthKnown.global = check.bin.slice();
    renderGlobal(); markPlayStep();
    toast(wrong.length ? `Written, but ${wrong.length} setting${wrong.length > 1 ? 's' : ''} read back different.` : label, wrong.length > 0);
  } catch (err) {
    toast(`Couldn't write the global settings: ${err.message}`, true);
    renderGlobal();
  }
}
const globalDumpBytes = (bin) => globalDump(xd.channel, bin); // the XD's own global dump: can be sent back as it is
$('globalBtn').addEventListener('click', () => { globalRead = null; globalEdit = null; renderGlobal(); $('globalBox').showModal(); readGlobalSettings(); });
$('globalClose').addEventListener('click', () => $('globalBox').close());
$('globalRead').addEventListener('click', readGlobalSettings);
$('globalRevert').addEventListener('click', () => { if (globalRead) { globalEdit = globalRead.slice(); renderGlobal(); } });
$('globalWrite').addEventListener('click', () => {
  const n = [...editableGlobal].filter((k) => globalEdit[k] !== globalRead[k]).length;
  writeGlobalSettings(globalEdit, `Wrote ${n} global setting${n > 1 ? 's' : ''} to the XD and read ${n > 1 ? 'them' : 'it'} back. Undo last write puts the previous settings back.`);
});
$('globalUndo').addEventListener('click', async () => {
  if (!globalBefore) return;
  if (!(await confirmBox('Undo the last write?', 'The XD\'s global settings go back to how they were before your last write (favourites stay as they are now).', 'Undo'))) return;
  const back = globalBefore;
  globalBefore = null;
  await writeGlobalSettings(back, 'The global settings are back to how they were.');
  globalBefore = null; $('globalUndo').hidden = true;
});
