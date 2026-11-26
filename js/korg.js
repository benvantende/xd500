// Korg minilogue xd librarian file formats.
//
// .mnlgxdlib   full backup: FileInformation.xml + 500 programs (Prog_NNN.prog_bin / .prog_info)
//              + FavoriteData.fav_data + user scales (TunS_*) + octave tunings (TunO_*)
// .mnlgxdprog  one program, same structure
// .mnlgxdpreset sound pack, same family
//
// A program binary is 1024 bytes and starts with "PROG"; bytes 4..15 hold the 12-character name.

import { readZip, writeZip } from './zip.js';

export const PROGRAM_SIZE = 1024;
export const NAME_OFFSET = 4;
export const NAME_LENGTH = 12;
export const PRODUCT = 'minilogue xd';

const CRLF = '\r\n';
const enc = new TextEncoder();
const dec = new TextDecoder();

// Characters allowed in a program name: the list in Korg's MIDI implementation (note P1),
// plus '+' and '<', which real sound packs use (Ultimate Patches ends 327 names with '<').
// Characters already in a program's name are always allowed when renaming it.
export const NAME_CHARS = " !#$%&'()*+,-./0123456789:<?ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

let nextId = 1;

/** A program: raw 1024-byte binary plus programmer/comment info. */
export function makeProgram(bin, infoRaw) {
  const info = parseInfo(infoRaw);
  return { id: nextId++, bin, infoRaw, programmer: info.programmer, comment: info.comment };
}

export function programName(p) {
  let s = '';
  for (let i = NAME_OFFSET; i < NAME_OFFSET + NAME_LENGTH; i++) {
    const c = p.bin[i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

/**
 * Returns the characters in `name` the synth can't display ([] if all fine).
 * `alsoAllowed`: extra characters to accept, e.g. the program's current name.
 */
export function invalidNameChars(name, alsoAllowed = '') {
  return [...new Set([...name].filter((c) => !NAME_CHARS.includes(c) && !alsoAllowed.includes(c)))];
}

/** Returns a new program object with the name changed (binary is copied, original untouched). */
export function renameProgram(p, name) {
  if (name.length > NAME_LENGTH) throw new Error(`Name can be at most ${NAME_LENGTH} characters`);
  const bad = invalidNameChars(name, programName(p));
  if (bad.length) throw new Error(`The minilogue xd can't display: ${bad.join(' ')}`);
  const bin = p.bin.slice();
  for (let i = 0; i < NAME_LENGTH; i++) bin[NAME_OFFSET + i] = i < name.length ? name.charCodeAt(i) : 0;
  return { ...p, id: nextId++, bin };
}

/** Returns a new program object with programmer/comment changed. */
export function editInfo(p, programmer, comment) {
  return { ...p, id: nextId++, programmer, comment, infoRaw: buildInfo(programmer, comment) };
}

/** Same sound? Compares the binaries byte for byte. */
export function programKey(p) {
  let h = 2166136261;
  for (let i = 0; i < p.bin.length; i++) h = Math.imul(h ^ p.bin[i], 16777619);
  return (h >>> 0).toString(16);
}

// ---------- XML helpers ----------

const xmlEscape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmlUnescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function parseInfo(raw) {
  const text = raw ? dec.decode(raw) : '';
  const get = (tag) => {
    const m = text.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
    return m ? xmlUnescape(m[1]) : '';
  };
  return { programmer: get('Programmer'), comment: get('Comment') };
}

function buildInfo(programmer, comment) {
  return enc.encode(
    `<?xml version="1.0" encoding="UTF-8"?>${CRLF}${CRLF}<xd_ProgramInformation>${CRLF}` +
    `  <Programmer>${xmlEscape(programmer)}</Programmer>${CRLF}` +
    `  <Comment>${xmlEscape(comment)}</Comment>${CRLF}` +
    `</xd_ProgramInformation>${CRLF}`);
}

function parseFavorites(raw) {
  const text = dec.decode(raw);
  return [...text.matchAll(/<Bank>([\s\S]*?)<\/Bank>/g)].map((b) =>
    [...b[1].matchAll(/<Data>(\d+)<\/Data>/g)].map((d) => Number(d[1])));
}

function buildFavorites(banks) {
  let s = `<?xml version="1.0" encoding="UTF-8"?>${CRLF}${CRLF}<xd_Favorite>${CRLF}`;
  for (const bank of banks) {
    s += `  <Bank>${CRLF}`;
    for (const d of bank) s += `    <Data>${d}</Data>${CRLF}`;
    s += `  </Bank>${CRLF}`;
  }
  return enc.encode(s + `</xd_Favorite>${CRLF}`);
}

/** PresetInformation.xml of a .mnlgxdpreset sound pack. */
function parsePresetInfo(raw) {
  const text = dec.decode(raw);
  const get = (tag) => xmlUnescape((text.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`)) || [])[1] || '').trim();
  return {
    dataId: get('DataID'), name: get('Name'), author: get('Author'), version: get('Version'),
    numOfProg: Number(get('NumOfProg')) || 0, date: get('Date'), prefix: get('Prefix'), copyright: get('Copyright'),
  };
}

function programFileInformation(count) {
  let s = `<?xml version="1.0" encoding="UTF-8"?>${CRLF}${CRLF}<KorgMSLibrarian_Data>${CRLF}` +
    `  <Product>${PRODUCT}</Product>${CRLF}` +
    `  <Contents NumFavoriteData="0" NumProgramData="${count}" NumPresetInformation="0"${CRLF}` +
    `            NumTuneScaleData="0" NumTuneOctData="0">${CRLF}`;
  for (let i = 0; i < count; i++) {
    const n = String(i).padStart(3, '0');
    s += `    <ProgramData>${CRLF}      <Information>Prog_${n}.prog_info</Information>${CRLF}` +
      `      <ProgramBinary>Prog_${n}.prog_bin</ProgramBinary>${CRLF}    </ProgramData>${CRLF}`;
  }
  return enc.encode(s + `  </Contents>${CRLF}</KorgMSLibrarian_Data>${CRLF}`);
}

// ---------- Reading ----------

/**
 * Open any Korg minilogue xd librarian file.
 * Returns { kind, product, programs[], favorites (banks of program objects or null), entries[], warnings[] }.
 * `entries` keeps every file of the archive so saving can preserve everything we don't edit.
 */
export async function openLibraryFile(bytes, fileName = '') {
  const entries = await readZip(bytes);
  const byName = new Map(entries.map((e) => [e.name, e.data]));
  const fi = byName.get('FileInformation.xml');
  if (!fi) throw new Error('No FileInformation.xml inside — is this a Korg librarian file?');
  const fiText = dec.decode(fi);

  const product = (fiText.match(/<Product>([^<]*)<\/Product>/) || [])[1] || '';
  const warnings = [];
  if (product && product !== PRODUCT) warnings.push(`This file is for "${product}", not the minilogue xd.`);

  const programs = [];
  for (const m of fiText.matchAll(/<ProgramData>([\s\S]*?)<\/ProgramData>/g)) {
    const infoName = (m[1].match(/<Information>([^<]*)<\/Information>/) || [])[1];
    const binName = (m[1].match(/<ProgramBinary>([^<]*)<\/ProgramBinary>/) || [])[1];
    const bin = byName.get(binName);
    if (!bin) { warnings.push(`Missing ${binName}`); continue; }
    if (bin.length !== PROGRAM_SIZE) {
      warnings.push(`${binName} is ${bin.length} bytes (expected ${PROGRAM_SIZE}); skipped for now.`);
      continue;
    }
    programs.push(makeProgram(bin, byName.get(infoName)));
  }

  let favorites = null;
  const favFile = (fiText.match(/<FavoriteData>[\s\S]*?<File>([^<]*)<\/File>/) || [])[1];
  if (favFile && byName.has(favFile)) {
    favorites = parseFavorites(byName.get(favFile)).map((bank) => bank.map((i) => programs[i] || null));
  }

  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const kind = ext === 'mnlgxdlib' ? 'library'
    : ext === 'mnlgxdprog' ? 'program'
    : ext === 'mnlgxdpreset' ? 'preset'
    : programs.length === 500 ? 'library' : 'programs';

  // Sound packs: PresetInformation.xml names the pack and says how many programs are real.
  // The rest of the 500 slots are "Init Program" padding.
  let preset = null;
  const presetFile = (fiText.match(/<PresetInformation>[\s\S]*?<File>([^<]*)<\/File>/) || [])[1];
  if (presetFile && byName.has(presetFile)) {
    preset = parsePresetInfo(byName.get(presetFile));
    if (kind !== 'library' && preset.numOfProg > 0 && preset.numOfProg < programs.length) {
      programs.length = preset.numOfProg;
    }
    const pack = preset.name || fileName.replace(/\.[^.]*$/, '');
    for (const p of programs) p.pack = pack;
  }

  // User scales and user octaves (6 each): kept as { bin, infoRaw }.
  const tunings = (tag, binTag) => [...fiText.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => {
    const infoName = (m[1].match(/<Information>([^<]*)<\/Information>/) || [])[1];
    const binName = (m[1].match(new RegExp(`<${binTag}>([^<]*)</${binTag}>`)) || [])[1];
    return { bin: byName.get(binName), infoRaw: byName.get(infoName) };
  }).filter((t) => t.bin);
  const scales = tunings('TuneScaleData', 'TuneScaleBinary');
  const octaves = tunings('TuneOctData', 'TuneOctBinary');

  return {
    kind, product, programs, favorites, entries, warnings, fileInformation: fiText, preset,
    scales: scales.length ? scales : null, octaves: octaves.length ? octaves : null,
  };
}

// ---------- Writing ----------

/**
 * Save a full library. Everything except programs and favourites is written back unchanged,
 * in the original order, so tunings and anything we don't understand yet survive.
 */
export async function saveLibrary(lib) {
  const fiText = lib.fileInformation;
  const index = new Map(lib.programs.map((p, i) => [p, i]));
  const favNumbers = lib.favorites ? lib.favorites.flat().map((p) => (p && index.has(p) ? index.get(p) : 0)) : null;

  // A library that gained favourites or tunings (e.g. a pull added them) is rebuilt in Korg's full layout.
  const count = (tag) => (fiText.match(new RegExp(`<${tag}>`, 'g')) || []).length;
  const needsRebuild = (favNumbers && !count('FavoriteData'))
    || (lib.scales && count('TuneScaleData') !== lib.scales.length)
    || (lib.octaves && count('TuneOctData') !== lib.octaves.length);
  if (needsRebuild) {
    return writeZip(newLibrary(lib.programs, favNumbers, { scales: lib.scales, octaves: lib.octaves }).entries);
  }

  const names = (tag, binTag) => [...fiText.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => [
    (m[1].match(new RegExp(`<${binTag}>([^<]*)</${binTag}>`)) || [])[1],
    (m[1].match(/<Information>([^<]*)<\/Information>/) || [])[1],
  ]);
  const progNames = names('ProgramData', 'ProgramBinary');
  if (progNames.length !== lib.programs.length) throw new Error('Program count changed; cannot save into this library layout');

  const replace = new Map();
  lib.programs.forEach((p, i) => {
    const [binName, infoName] = progNames[i];
    replace.set(binName, p.bin);
    if (infoName) replace.set(infoName, p.infoRaw || buildInfo(p.programmer, p.comment));
  });
  const favFile = (fiText.match(/<FavoriteData>[\s\S]*?<File>([^<]*)<\/File>/) || [])[1];
  if (favFile && favNumbers) replace.set(favFile, buildFavorites([favNumbers.slice(0, 8), favNumbers.slice(8, 16)]));
  for (const [list, tag, binTag] of [[lib.scales, 'TuneScaleData', 'TuneScaleBinary'], [lib.octaves, 'TuneOctData', 'TuneOctBinary']]) {
    if (!list) continue;
    names(tag, binTag).forEach(([binName], i) => { if (list[i]) replace.set(binName, list[i].bin); });
  }

  const out = lib.entries.map((e) => ({ name: e.name, data: replace.has(e.name) ? replace.get(e.name) : e.data }));
  return writeZip(out);
}

/** Save one program as a .mnlgxdprog file. */
export async function saveProgram(p) {
  return writeZip([
    { name: 'Prog_000.prog_bin', data: p.bin },
    { name: 'Prog_000.prog_info', data: p.infoRaw || buildInfo(p.programmer, p.comment) },
    { name: 'FileInformation.xml', data: programFileInformation(1) },
  ]);
}

/**
 * Build a library in the layout Korg's librarian writes: favourites, 500 programs, 6 user scales, 6 user octaves.
 * `favoriteNumbers`: 16 program numbers (or null). `tunings`: { scales, octaves }, each 6 × { bin, infoRaw } (or null).
 * Rebuilding a Korg-made library from its own parts gives the same file contents (test/roundtrip.mjs checks).
 */
export function newLibrary(programs, favoriteNumbers = null, tunings = null) {
  const entries = [];
  const hasFav = Array.isArray(favoriteNumbers) && favoriteNumbers.length === 16;
  const scales = tunings?.scales || [];
  const octaves = tunings?.octaves || [];
  if (hasFav) entries.push({ name: 'FavoriteData.fav_data', data: buildFavorites([favoriteNumbers.slice(0, 8), favoriteNumbers.slice(8, 16)]) });

  let fi = `<?xml version="1.0" encoding="UTF-8"?>${CRLF}${CRLF}<KorgMSLibrarian_Data>${CRLF}` +
    `  <Product>${PRODUCT}</Product>${CRLF}` +
    `  <Contents NumFavoriteData="${hasFav ? 1 : 0}" NumProgramData="${programs.length}" NumPresetInformation="0"${CRLF}` +
    `            NumTuneScaleData="${scales.length}" NumTuneOctData="${octaves.length}">${CRLF}`;
  if (hasFav) fi += `    <FavoriteData>${CRLF}      <File>FavoriteData.fav_data</File>${CRLF}    </FavoriteData>${CRLF}`;

  programs.forEach((p, i) => {
    const n = String(i).padStart(3, '0');
    entries.push({ name: `Prog_${n}.prog_bin`, data: p.bin }, { name: `Prog_${n}.prog_info`, data: p.infoRaw || buildInfo(p.programmer || '', p.comment || '') });
    fi += `    <ProgramData>${CRLF}      <Information>Prog_${n}.prog_info</Information>${CRLF}` +
      `      <ProgramBinary>Prog_${n}.prog_bin</ProgramBinary>${CRLF}    </ProgramData>${CRLF}`;
  });
  for (const [list, pre, tag, binTag, kind] of [[scales, 'TunS', 'TuneScaleData', 'TuneScaleBinary', 'Scale'], [octaves, 'TunO', 'TuneOctData', 'TuneOctBinary', 'Oct']]) {
    list.forEach((t, i) => {
      const n = String(i).padStart(3, '0');
      entries.push({ name: `${pre}_${n}.${pre}_bin`, data: t.bin }, { name: `${pre}_${n}.${pre}_info`, data: t.infoRaw || buildTuneInfo(kind) });
      fi += `    <${tag}>${CRLF}      <Information>${pre}_${n}.${pre}_info</Information>${CRLF}` +
        `      <${binTag}>${pre}_${n}.${pre}_bin</${binTag}>${CRLF}    </${tag}>${CRLF}`;
    });
  }
  fi += `  </Contents>${CRLF}</KorgMSLibrarian_Data>${CRLF}`;
  entries.push({ name: 'FileInformation.xml', data: enc.encode(fi) });

  const favorites = hasFav
    ? [favoriteNumbers.slice(0, 8), favoriteNumbers.slice(8, 16)].map((bank) => bank.map((i) => programs[i] || null))
    : null;
  return {
    kind: 'library', product: PRODUCT, programs, favorites, entries, warnings: [], fileInformation: fi, preset: null,
    scales: scales.length ? scales : null, octaves: octaves.length ? octaves : null,
  };
}

function buildTuneInfo(kind) {
  return enc.encode(
    `<?xml version="1.0" encoding="UTF-8"?>${CRLF}${CRLF}<miniloguexd_Tune${kind}Information>${CRLF}` +
    `  <Programmer></Programmer>${CRLF}  <Comment></Comment>${CRLF}</miniloguexd_Tune${kind}Information>${CRLF}`);
}

export const SCALE_SIZE = 384;
export const OCTAVE_SIZE = 36;

/** Equal temperament (the XD's starting point): note n = semitone n, no fraction. */
export function isPlainTuning(bin) {
  for (let n = 0; n < bin.length / 3; n++) if (bin[3 * n] !== n || bin[3 * n + 1] || bin[3 * n + 2]) return false;
  return true;
}

export { buildInfo, buildFavorites };

// ---------------- the sequence stored in a program ----------------
// Offsets from Korg's TABLE 2: 'SQ' at 160, BPM ×10 at 164–165, step length 166, step resolution 167,
// step on/off bits 170–171, 16 step events of 52 bytes from 190: 8 notes, 8 velocities (0 = none), 8 gate times.
export const STEP_BEATS = [0.25, 0.5, 1, 2, 4]; // 1/16, 1/8, 1/4, 1/2, 1/1 in quarter notes

/**
 * → { bpm, stepSeconds, steps: [ [ { note, velocity, gate (0–1 of a step) } ] ], noteCount } or null when the
 * program has no usable sequence. Only the notes are read (no motion, no swing); enough to hear the sound in use.
 */
export function sequenceOf(bin) {
  // Header 'SQ' (firmware 2), or the older 'SEQD' that the XD converts by itself: the fields after it sit in the same places.
  const tag = String.fromCharCode(bin[160], bin[161], bin[162], bin[163]);
  if (bin.length < 1024 || !(tag.startsWith('SQ') || tag === 'SEQD')) return null;
  const bpm = (bin[164] | (bin[165] << 8)) / 10;
  const length = bin[166];
  const beats = STEP_BEATS[bin[167]];
  if (!(bpm >= 10 && bpm <= 300) || !(length >= 1 && length <= 16) || !beats) return null;
  const on = bin[170] | (bin[171] << 8); // step on/off
  const steps = [];
  const index = []; // the step number (0–15) of each entry in steps
  let noteCount = 0;
  // Firmware 2 can switch steps out of the loop entirely ("active step"); old data has all steps active.
  const active = tag === 'SEQD' ? 0xffff : (bin[162] | (bin[163] << 8));
  for (let k = 0; k < length; k++) {
    if (!((active >> k) & 1)) continue;
    const o = 190 + 52 * k;
    const notes = [];
    if ((on >> k) & 1) {
      for (let v = 0; v < 8; v++) {
        const velocity = bin[o + 8 + v];
        if (!velocity) continue;
        const g = bin[o + 16 + v] & 0x7f;
        notes.push({ note: bin[o + v] & 0x7f, velocity, gate: g > 72 ? 1 : Math.max(g / 72, 0.1) });
      }
    }
    noteCount += notes.length;
    steps.push(notes);
    index.push(k);
  }
  return noteCount ? { bpm, stepSeconds: (60 / bpm) * beats, steps, index, noteCount } : null;
}

// ---------------- what a program is, at a glance ----------------
// Offsets and value names from Korg's TABLE 2 (checked against the factory library; note P3 in the
// document is garbled — the values are 1 ARP, 2 CHORD, 3 UNISON, 4 POLY).
const VOICE_MODES = { 1: 'ARP', 2: 'CHORD', 3: 'UNISON', 4: 'POLY' };
const WAVES = ['SQR', 'TRI', 'SAW'];
const NOISES = ['HIGH', 'LOW', 'PEAK', 'DECIM'];
const VPMS = ['SIN1', 'SIN2', 'SIN3', 'SIN4', 'SAW1', 'SAW2', 'SQU1', 'SQU2', 'FAT1', 'FAT2', 'AIR1', 'AIR2', 'DECAY1', 'DECAY2', 'CREEP', 'THROAT'];
const ASSIGNS = ['GATE TIME', 'PORTAMENTO', 'V.M DEPTH', 'VCO1 PITCH', 'VCO1 SHAPE', 'VCO2 PITCH', 'VCO2 SHAPE', 'CROSS MOD', 'MULTI SHAPE',
  'VCO1 LEVEL', 'VCO2 LEVEL', 'MULTI LEVEL', 'CUTOFF', 'RESONANCE', 'A.EG ATTACK', 'A.EG DECAY', 'A.EG SUSTAIN', 'A.EG RELEASE',
  'EG ATTACK', 'EG DECAY', 'EG INT', 'LFO RATE', 'LFO INT', 'MOD FX SPEED', 'MOD FX DEPTH', 'REVERB TIME', 'REVERB DEPTH', 'DELAY TIME', 'DELAY DEPTH'];

/** → { voiceMode, vco1, vco2, multi, multiType, multiSlot, joyPlus, joyMinus } as readable text. */
export function programFacts(bin) {
  const pick = (list, v) => list[v] ?? `? ${v}`;
  const type = ['NOISE', 'VPM', 'USER'][bin[38]] ?? `? ${bin[38]}`;
  const multi = type === 'NOISE' ? `NOISE ${pick(NOISES, bin[39])}` : type === 'VPM' ? `VPM ${pick(VPMS, bin[40])}` : type === 'USER' ? `USER ${bin[41] + 1}` : type;
  return {
    voiceMode: VOICE_MODES[bin[21]] ?? `? ${bin[21]}`, vco1: pick(WAVES, bin[22]), vco2: pick(WAVES, bin[28]),
    multi, multiType: type, multiSlot: bin[41], joyPlus: pick(ASSIGNS, bin[113]), joyMinus: pick(ASSIGNS, bin[115]),
  };
}

// The XD's empty program ("Init Program"), as 274 of the 300 empty slots of the factory set hold it.
const INIT_B64 = 'UFJPR0luaXQgUHJvZ3JhbQIAAAEABAIBAAIAAAIBAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/wMAAAAA/wMAAAAAAAAAAv8DHgAAAAACAAIAAQGoAgACAgABAAAAAAD/Af8BAAD/Af8BAAD/Af8BAgIWeAwKAATIDAAADDIBAQAAAAEAAQEAZmRkZGRkZAAAAAAAAAAADQACAAIAUFJFRFNFUUSwBBAASzYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';
/** A fresh Init Program (what Clear puts in a slot). */
export function initProgram() {
  return makeProgram(Uint8Array.from(atob(INIT_B64), (c) => c.charCodeAt(0)));
}
