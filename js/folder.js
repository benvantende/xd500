// The backup folder: a folder on your computer where xd500 saves backups by itself
// (for example xd500-files). Uses the browser's File System Access API (Chrome/Chromium/Edge).
// The folder is remembered in IndexedDB; the browser may ask once per session to allow writing.

const DB = 'xdlib';
const STORE = 'settings';
const KEY = 'backupFolder';
const LIBRARY_KEY = 'libraryFile';

function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

export const folderSupported = () => typeof window.showDirectoryPicker === 'function';

/** The remembered folder (or null). Doesn't ask for anything. */
export async function rememberedFolder() {
  try { return (await idb('readonly', (s) => s.get(KEY))) || null; } catch { return null; }
}

/**
 * The remembered folder with write permission, or null.
 * Call it straight from a click: the browser may show its "allow editing?" question.
 */
export async function usableFolder() {
  const dir = await rememberedFolder();
  if (!dir) return null;
  try {
    const ok = (await dir.queryPermission({ mode: 'readwrite' })) === 'granted'
      || (await dir.requestPermission({ mode: 'readwrite' })) === 'granted';
    if (!ok) return null;
  } catch { return null; }
  if (await stillThere(dir)) return dir;
  await forgetFolder(); // renamed, moved or deleted: ask for it again next time
  return null;
}

/** A remembered folder keeps its permission after it was renamed or moved, but can't be used any more. */
export async function stillThere(dir) {
  try { for await (const _ of dir.entries()) break; return true; } catch { return false; }
}
export async function forgetFolder() {
  try { await idb('readwrite', (s) => s.delete(KEY)); } catch { /* nothing remembered */ }
}
export async function forgetLibraryFile() {
  try { await idb('readwrite', (s) => s.delete(LIBRARY_KEY)); } catch { /* nothing remembered */ }
}

/** Let the user pick the folder (needs a click). Returns the folder, or null if cancelled. */
export async function chooseFolder() {
  try {
    const dir = await window.showDirectoryPicker({ id: 'xdlib-backups', mode: 'readwrite', startIn: 'documents' });
    try { await idb('readwrite', (s) => s.put(dir, KEY)); } catch { /* can't remember it: still use it now */ }
    return dir;
  } catch (err) {
    if (err.name === 'AbortError') return null;
    throw err;
  }
}

/** Remove a file xd500 wrote itself (used for backups that turned out not to be needed). */
export async function removeFile(dir, name) {
  try { await dir.removeEntry(name); } catch { /* already gone */ }
}

/** Write a file into the folder. Refuses to overwrite an existing file. */
export async function writeFile(dir, name, bytes) {
  try {
    await dir.getFileHandle(name); // exists already
    throw new Error(`${name} already exists in ${dir.name}`);
  } catch (err) {
    if (err.name !== 'NotFoundError') throw err;
  }
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(bytes);
  await w.close();
}

/** A subfolder of the backup folder (created if needed). */
export function subfolder(dir, name) {
  return dir.getDirectoryHandle(name, { create: true });
}

const isSendBackup = (name) => name.endsWith('-before-send.mnlgxdlib');

/**
 * Keep the before-send backups tidy: move any that sit in the main folder into the subfolder
 * (older xd500 versions saved them there), then keep only the newest `keep` in the subfolder.
 * Names start with the date and time, so sorting by name sorts by age.
 */
export async function tidyBackups(dir, sub, keep = 10) {
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind !== 'file' || !isSendBackup(name)) continue;
    try {
      if (typeof handle.move === 'function') await handle.move(sub);
      else {
        const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
        await writeFile(sub, name, bytes);
        await dir.removeEntry(name);
      }
    } catch { /* leave it where it is */ }
  }
  const names = [];
  for await (const [name, handle] of sub.entries()) if (handle.kind === 'file' && isSendBackup(name)) names.push(name);
  names.sort();
  for (const name of names.slice(0, Math.max(0, names.length - keep))) {
    try { await sub.removeEntry(name); } catch { /* ignore */ }
  }
}

// ---------- your library file (e.g. bens-xd.mnlgxdlib): reopened when xd500 starts ----------

/** Remember the library file you work with. */
export async function rememberLibraryFile(handle) {
  try { await idb('readwrite', (s) => s.put(handle, LIBRARY_KEY)); } catch { /* can't remember: fine */ }
}

/** The remembered library file (or null). Doesn't ask for anything. */
export async function rememberedLibraryFile() {
  try { return (await idb('readonly', (s) => s.get(LIBRARY_KEY))) || null; } catch { return null; }
}

/** Is the browser allowed to use this file? With ask=true (needs a click) it may ask the user. */
export async function allowed(handle, mode = 'readwrite', ask = false) {
  try {
    if ((await handle.queryPermission({ mode })) === 'granted') return true;
    return ask && (await handle.requestPermission({ mode })) === 'granted';
  } catch { return false; }
}

// ---------------- settings (xdlib-settings.json) ----------------
// Kept as xdlib-settings.json in the backup folder (so it lives with your backups and is easy to read),
// with a copy in the browser for when the folder can't be read without asking.
const SETTINGS_KEY = 'settings';
export const SETTINGS_FILE = 'xdlib-settings.json';

/** → { settings, from: 'file' | 'browser' | 'none' }. Doesn't ask for anything. */
export async function loadSettings() {
  let cached = null;
  try { cached = await idb('readonly', (s) => s.get(SETTINGS_KEY)); } catch { /* none */ }
  const dir = await rememberedFolder();
  if (dir) {
    try {
      if ((await dir.queryPermission({ mode: 'read' })) === 'granted') {
        const file = await (await dir.getFileHandle(SETTINGS_FILE)).getFile();
        const settings = JSON.parse(await file.text());
        try { await idb('readwrite', (s) => s.put(settings, SETTINGS_KEY)); } catch { /* cache only */ }
        return { settings, from: 'file' };
      }
    } catch { /* no file yet, or not readable: use the browser copy */ }
  }
  return { settings: cached || {}, from: cached ? 'browser' : 'none' };
}

/**
 * Store the settings in the browser and, when the folder may be written, in xdlib-settings.json.
 * `dir`: a folder that's already allowed (e.g. during Send). `ask`: may show the browser's permission question.
 * → true when the file was written.
 */
export async function saveSettings(settings, { dir = null, ask = false } = {}) {
  try { await idb('readwrite', (s) => s.put(settings, SETTINGS_KEY)); } catch { /* still try the file */ }
  const d = dir || await rememberedFolder();
  if (!d) return false;
  try {
    let state = await d.queryPermission({ mode: 'readwrite' });
    if (state !== 'granted' && ask) state = await d.requestPermission({ mode: 'readwrite' });
    if (state !== 'granted') return false;
    const fh = await d.getFileHandle(SETTINGS_FILE, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(settings, null, 2) + '\n');
    await w.close();
    return true;
  } catch { return false; }
}

/** Keep a value in this browser (IndexedDB). Used for the XD's last known contents. */
export async function storeValue(key, value) {
  try { await idb('readwrite', (s) => s.put(value, key)); } catch { /* private mode: this session only */ }
}
export async function loadValue(key) {
  try { return await idb('readonly', (s) => s.get(key)); } catch { return undefined; }
}
