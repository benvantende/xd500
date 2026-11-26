// User oscillators and effects ("user units", logue SDK) on the minilogue xd:
// the sysex messages to look into the XD's user slots, and reading .mnlgxdunit files.
//
// Korg's MIDI document describes these messages only roughly and has proved wrong in details elsewhere,
// so the parsers here accept the variants that are plausible and keep the raw bytes for the log.

import { pack7, unpack7 } from './sysex.js';
import { readZip } from './zip.js';

/** The four kinds of user unit, in the order the XD's panel shows them. */
export const MODULES = [
  { id: 4, key: 'osc', name: 'Oscillators', one: 'User oscillator', slots: 16 },
  { id: 1, key: 'modfx', name: 'Modulation effects', one: 'Modulation effect', slots: 16 },
  { id: 2, key: 'delfx', name: 'Delay effects', one: 'Delay effect', slots: 8 },
  { id: 3, key: 'revfx', name: 'Reverb effects', one: 'Reverb effect', slots: 8 },
];
export const moduleById = (id) => MODULES.find((m) => m.id === id);
export const moduleByKey = (key) => MODULES.find((m) => m.key === key);

export const UFN = {
  API_VERSION_REQUEST: 0x17,
  MODULE_INFO_REQUEST: 0x18,
  SLOT_STATUS_REQUEST: 0x19,
  SLOT_DATA_REQUEST: 0x1a,
  API_VERSION: 0x47,
  MODULE_INFO: 0x48,
  SLOT_STATUS: 0x49,
  SLOT_DATA: 0x4a,
};

const head = (ch, fn) => [0xf0, 0x42, 0x30 | (ch & 0x0f), 0x00, 0x01, 0x51, fn];
export const apiVersionRequest = (ch) => Uint8Array.from([...head(ch, UFN.API_VERSION_REQUEST), 0xf7]);
export const moduleInfoRequest = (ch, module) => Uint8Array.from([...head(ch, UFN.MODULE_INFO_REQUEST), module, 0xf7]);
export const slotStatusRequest = (ch, module, slot) => Uint8Array.from([...head(ch, UFN.SLOT_STATUS_REQUEST), module, slot, 0xf7]);
export const slotDataRequest = (ch, module, slot) => Uint8Array.from([...head(ch, UFN.SLOT_DATA_REQUEST), module, slot, 0xf7]);

/** The bytes between the function id and F7 of an XD message with function `fn`, or null. */
export function bodyOf(msg, fn) {
  if (msg.length < 8 || msg[0] !== 0xf0 || msg[1] !== 0x42 || (msg[2] & 0xf0) !== 0x30) return null;
  if (msg[3] !== 0x00 || msg[4] !== 0x01 || msg[5] !== 0x51 || msg[6] !== fn) return null;
  return msg.subarray(7, msg.length - 1);
}

const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const text = (b) => { const end = b.indexOf(0); return String.fromCharCode(...b.subarray(0, end < 0 ? b.length : end)).replace(/[^\x20-\x7e]/g, '?'); };
const ver = (v) => `${(v >> 16) & 0x7f}.${(v >> 8) & 0x7f}-${v & 0x7f}`;

/** USER API VERSION reply → { platform, version } */
export function parseApiVersion(msg) {
  const b = bodyOf(msg, UFN.API_VERSION);
  if (!b || b.length < 4) return null;
  return { platform: b[0], version: `${b[1]}.${b[2]}-${b[3]}` };
}

// What a real XD (fw 2.10) sends, found from its replies: after the ids comes one extra 00 byte, then the
// 7-bit packed data. MODULE INFO: module, 00, data (9 bytes). SLOT STATUS: module, slot, 00, data (32 bytes).
// The parsers try that first and fall back to the other plausible layouts, judged by the resulting size.

/** USER MODULE INFO reply → { maxSlotSize, maxProgramSize, slotCount } */
export function parseModuleInfo(msg) {
  const b = bodyOf(msg, UFN.MODULE_INFO);
  if (!b) return null;
  for (const skip of [2, 1, 0]) {
    const d = unpack7(b.subarray(skip));
    if (d.length === 9) return { maxSlotSize: u32(d, 0), maxProgramSize: u32(d, 4), slotCount: d[8], lead: [...b.subarray(0, skip)] };
  }
  return null;
}

/**
 * USER SLOT STATUS reply → { empty, platform, module, api, devId, prgId, version, name, lead, raw }.
 * The 32 data bytes are the start of the SDK's unit header: module, platform, api, dev_id, prg_id, version, name[14].
 */
export function parseSlotStatus(msg) {
  const b = bodyOf(msg, UFN.SLOT_STATUS);
  if (!b) return null;
  for (const skip of [3, 2, 0, 1]) {
    const d = unpack7(b.subarray(skip));
    if (d.length !== 32) continue;
    const name = text(d.subarray(18, 32));
    const empty = d.every((x) => x === 0 || x === 0xff) || !name.trim();
    return {
      empty, module: d[0], platform: d[1], api: ver(u32(d, 2)), devId: u32(d, 6), prgId: u32(d, 10), version: ver(u32(d, 14)), name,
      lead: [...b.subarray(0, skip)], raw: d,
    };
  }
  // No 32-byte status: that is how the XD answers for an empty slot.
  return { empty: true, lead: [], raw: Uint8Array.from(b) };
}

/**
 * USER SLOT DATA reply → { size, crc, data, lead, fits } where data is everything after the 8-byte size/CRC header.
 * Takes the layout whose size field fits the amount of data.
 */
export function parseSlotData(msg) {
  const b = bodyOf(msg, UFN.SLOT_DATA);
  if (!b) return null;
  let fallback = null;
  for (const skip of [3, 2, 0, 1]) {
    if (b.length - skip < 10) continue;
    const d = unpack7(b.subarray(skip));
    const size = u32(d, 0);
    const got = { size, crc: u32(d, 4), data: d.subarray(8), lead: [...b.subarray(0, skip)], fits: size === d.length - 8 };
    if (got.fits) return got;
    fallback ||= got;
  }
  return fallback;
}

/** CRC-32 (the usual one, as in zip files). */
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const x of bytes) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

export const hex = (bytes, max = 24) => [...bytes.slice(0, max)].map((x) => x.toString(16).padStart(2, '0')).join(' ') + (bytes.length > max ? ' …' : '');

/**
 * Read a unit file (.mnlgxdunit, .prlgunit, .ntkdigunit: zip with <name>/manifest.json and <name>/payload.bin).
 * → { fileName, module (key), moduleId, name, version, api, platform, devId, prgId, numParam, params, payload, manifest }
 */
export async function openUnitFile(bytes, fileName) {
  const entries = await readZip(bytes);
  const man = entries.find((e) => /(^|\/)manifest\.json$/.test(e.name));
  const pay = entries.find((e) => /(^|\/)payload\.bin$/.test(e.name));
  if (!man || !pay) throw new Error(`${fileName} is not a user unit file (no manifest.json / payload.bin inside)`);
  let manifest;
  try { manifest = JSON.parse(new TextDecoder().decode(man.data)); } catch { throw new Error(`${fileName}: the manifest can't be read`); }
  const h = manifest.header || {};
  const mod = moduleByKey(h.module);
  if (!mod) throw new Error(`${fileName}: unknown kind of unit "${h.module}"`);
  return {
    fileName, module: mod.key, moduleId: mod.id, name: String(h.name || ''), version: String(h.version || ''), api: String(h.api || ''),
    platform: String(h.platform || ''), devId: Number(h.dev_id) || 0, prgId: Number(h.prg_id) || 0,
    numParam: Number(h.num_param) || 0, params: h.params || [], payload: pay.data, manifest,
  };
}

// ---------------- the data of one unit ----------------
// As a real XD (fw 2.10) hands it out: a 1024-byte header (Korg's user_prg_header_t), the code (payload.bin of
// the unit file, load_size bytes), then 132 reserved bytes (room for a signature, all zero).
//   header: module(1) platform(1) api(4) dev_id(4) prg_id(4) version(4) name[14] num_param(4)
//           6 × param { min(int8) max(int8) type(1) name[13] }  …zeros…  load_size(4) at 1020
export const UNIT_HEADER = 1024;
export const UNIT_TAIL = 132;
const PLATFORMS = { prologue: 1, 'minilogue-xd': 2, miniloguexd: 2, 'nutekt-digital': 3, nutektdigital: 3 };
const PLATFORM_NAMES = { 1: 'prologue', 2: 'minilogue xd', 3: 'NTS-1' };
export const platformName = (id) => PLATFORM_NAMES[id] || `platform ${id}`;
const PARAM_TYPES = ['%', '±%', ''];

const parseVer = (v) => { const m = String(v).match(/^(\d+)\.(\d+)-(\d+)$/); if (!m) throw new Error(`version "${v}" is not in the form 1.0-0`); return ((+m[1] & 0x7f) << 16) | ((+m[2] & 0x7f) << 8) | (+m[3] & 0x7f); };
const put32 = (b, o, v) => { b[o] = v & 0xff; b[o + 1] = (v >>> 8) & 0xff; b[o + 2] = (v >>> 16) & 0xff; b[o + 3] = (v >>> 24) & 0xff; };
const putText = (b, o, str, max) => { [...String(str)].slice(0, max).forEach((c, k) => { b[o + k] = c.charCodeAt(0) & 0x7f; }); };

/** A unit file (from openUnitFile) → the unit's data as the XD keeps it. */
export function buildUnitData(unit) {
  const h = unit.manifest.header || {};
  const mod = moduleByKey(h.module);
  const platform = PLATFORMS[String(h.platform || '').toLowerCase()];
  if (!mod) throw new Error(`unknown kind of unit "${h.module}"`);
  if (!platform) throw new Error(`unknown platform "${h.platform}"`);
  const out = new Uint8Array(UNIT_HEADER + unit.payload.length + UNIT_TAIL);
  out[0] = mod.id;
  out[1] = platform;
  put32(out, 2, parseVer(h.api));
  put32(out, 6, Number(h.dev_id) || 0);
  put32(out, 10, Number(h.prg_id) || 0);
  put32(out, 14, parseVer(h.version));
  putText(out, 18, h.name || '', 13);
  // Parameters: only those actually listed count (Korg's own loader does the same).
  const params = (Array.isArray(h.params) ? h.params : []).slice(0, 6);
  put32(out, 32, Math.min(Number(h.num_param) || 0, params.length));
  params.forEach(([name, min, max, type], k) => {
    const o = 36 + 16 * k;
    out[o] = min & 0xff;
    out[o + 1] = max & 0xff;
    out[o + 2] = type === '%' ? (min < 0 ? 1 : 0) : 2;
    putText(out, o + 3, name, 12);
  });
  put32(out, 1020, unit.payload.length);
  out.set(unit.payload, UNIT_HEADER);
  return out;
}

/** A unit's data → what's in its header: { module, platform, api, devId, prgId, version, name, params, loadSize }. */
export function describeUnitData(data) {
  if (data.length < UNIT_HEADER) throw new Error('too short to be a user unit');
  const numParam = Math.min(u32(data, 32), 6);
  const params = [];
  for (let k = 0; k < numParam; k++) {
    const o = 36 + 16 * k;
    params.push({ name: text(data.subarray(o + 3, o + 16)), min: (data[o] << 24) >> 24, max: (data[o + 1] << 24) >> 24, type: PARAM_TYPES[data[o + 2]] ?? '' });
  }
  return {
    module: data[0], platform: data[1], api: ver(u32(data, 2)), devId: u32(data, 6), prgId: u32(data, 10), version: ver(u32(data, 14)),
    name: text(data.subarray(18, 32)), params, loadSize: u32(data, 1020),
  };
}

/** Does `data` have the shape of a unit (header + code [+ reserved bytes])? */
export function looksLikeUnitData(data) {
  if (data.length < UNIT_HEADER + 16 || !moduleById(data[0])) return false;
  const rest = data.length - UNIT_HEADER - u32(data, 1020);
  return rest === 0 || rest === UNIT_TAIL;
}

/**
 * The message that stores a unit in a slot. How the XD wants it isn't documented precisely, so the caller can
 * try variants: `lead` 3 = module, slot, 00 (as in the XD's own dumps) or 2 = module, slot;
 * `crc` = which bytes the checksum covers: 'all' | 'code' (payload only) | 'head+code' (without the reserved bytes).
 */
export function slotDataMessage(ch, module, slot, data, { lead = 2, crc = 'all' } = {}) {
  const load = u32(data, 1020);
  const covered = crc === 'code' ? data.subarray(UNIT_HEADER, UNIT_HEADER + load) : crc === 'head+code' ? data.subarray(0, UNIT_HEADER + load) : data;
  const body = new Uint8Array(8 + data.length);
  put32(body, 0, data.length);
  put32(body, 4, crc32(covered));
  body.set(data, 8);
  return Uint8Array.from([...head(ch, UFN.SLOT_DATA), module, slot, ...(lead === 3 ? [0] : []), ...pack7(body), 0xf7]);
}
// Confirmed on a real XD (fw 2.10, 2026-11-24): it accepts lead 2 (module, slot, then the packed data — without
// the extra 00 its own dumps carry) with the CRC-32 over all of the data. That one is tried first; the others
// stay as a fallback for other firmware.
export const UNIT_WRITE_VARIANTS = [
  { lead: 2, crc: 'all' }, { lead: 2, crc: 'code' }, { lead: 2, crc: 'head+code' },
  { lead: 3, crc: 'all' }, { lead: 3, crc: 'code' }, { lead: 3, crc: 'head+code' },
];

export const clearSlotMessage = (ch, module, slot) => Uint8Array.from([...head(ch, 0x1b), module, slot, 0xf7]);

