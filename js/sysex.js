// minilogue xd system exclusive (sysex) messages.
//
// Every message: F0 42 3g 00 01 51 <function> ...data... F7
//   42 = KORG, g = the synth's global MIDI channel (0–15), 00 01 51 = minilogue xd.
// Data is sent "7-bit packed": each group of 7 bytes becomes 8, the first byte holding the top bits.
// Sources: KORG minilogue xd MIDI implementation; oxur/minilogue-xd (MIT); KnobKraft adaptation notes.

export const KORG = 0x42;
export const DEVICE = [0x00, 0x01, 0x51];

export const FN = {
  GLOBAL_REQUEST: 0x0e,
  CURRENT_PROGRAM_REQUEST: 0x10,
  SCALE_REQUEST: 0x14,
  OCTAVE_REQUEST: 0x15,
  PROGRAM_REQUEST: 0x1c,
  CURRENT_PROGRAM_DUMP: 0x40,
  SCALE_DUMP: 0x44,
  OCTAVE_DUMP: 0x45,
  PROGRAM_DUMP: 0x4c,
  GLOBAL_DUMP: 0x51,
};

export const STATUS = {
  0x23: 'Data load completed',
  0x24: 'Data load error',
  0x26: 'Data format error',
  0x27: 'User data size error',
  0x28: 'User data CRC error',
  0x29: 'User target error',
  0x2a: 'User API error',
  0x2b: 'User load size error',
  0x2c: 'User module error',
  0x2d: 'User slot error',
  0x2e: 'User format error',
  0x2f: 'User internal error',
};
export const ACK = 0x23;

/** 8-bit bytes → 7-bit packed bytes. */
export function pack7(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 7) {
    const chunk = data.subarray ? data.subarray(i, i + 7) : data.slice(i, i + 7);
    let msb = 0;
    chunk.forEach((b, k) => { if (b & 0x80) msb |= 1 << k; });
    out.push(msb, ...Array.from(chunk, (b) => b & 0x7f));
  }
  return Uint8Array.from(out);
}

/** 7-bit packed bytes → 8-bit bytes. */
export function unpack7(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 8) {
    const msb = data[i];
    for (let k = 0; k < 7 && i + 1 + k < data.length; k++) {
      out.push(data[i + 1 + k] | (((msb >> k) & 1) << 7));
    }
  }
  return Uint8Array.from(out);
}

const header = (ch, fn, device = DEVICE) => [0xf0, KORG, 0x30 | (ch & 0x0f), ...device, fn];

// Korg's document shows "00,01,44" as the header of the scale/octave messages (copied from the
// monologue, family 0x44). The xd itself is 0x51; xd500 tries 0x51 first and falls back to 0x44.
export const TUNING_DEVICES = [DEVICE, [0x00, 0x01, 0x44]];

// ---------- requests we send ----------

/** Universal "who are you?" — any device answers with its identity. */
export const identityRequest = () => Uint8Array.from([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);

/** Ask for program 0–499 from memory. */
export function programRequest(ch, n) {
  return Uint8Array.from([...header(ch, FN.PROGRAM_REQUEST), n & 0x7f, (n >> 7) & 0x7f, 0xf7]);
}

/** Ask for the global settings (63 bytes; includes favourites 1–16). */
export const globalRequest = (ch) => Uint8Array.from([...header(ch, FN.GLOBAL_REQUEST), 0xf7]);

/** Ask for user scale (kind 'scale', 0–5, 384 bytes) or user octave (kind 'octave', 0–5, 36 bytes). */
export function tuningRequest(ch, kind, n, device = DEVICE) {
  return Uint8Array.from([...header(ch, kind === 'scale' ? FN.SCALE_REQUEST : FN.OCTAVE_REQUEST, device), n & 0x07, 0xf7]);
}

/** Store a user scale/octave on the synth (overwrites it there). */
export function tuningDump(ch, kind, n, bin, device = DEVICE) {
  // Tuning data goes out as it is: every byte is already 0–127, the XD doesn't 7-bit pack it (seen on a real XD, fw 2.10).
  if (bin.some((b) => b > 127)) throw new Error('Tuning data has a byte above 127');
  return Uint8Array.from([...header(ch, kind === 'scale' ? FN.SCALE_DUMP : FN.OCTAVE_DUMP, device), n & 0x07, ...bin, 0xf7]);
}

/** Store the global settings (63 bytes, TABLE 1) on the synth. */
export function globalDump(ch, bin) {
  return Uint8Array.from([...header(ch, FN.GLOBAL_DUMP), ...pack7(bin), 0xf7]);
}

/** Send a program to the edit buffer: it plays immediately, nothing is stored. */
export function currentProgramDump(ch, bin) {
  return Uint8Array.from([...header(ch, FN.CURRENT_PROGRAM_DUMP), ...pack7(bin), 0xf7]);
}

/** Write a program into memory slot 0–499. (Used from v0.3; overwrites the slot on the synth.) */
export function programDump(ch, n, bin) {
  return Uint8Array.from([...header(ch, FN.PROGRAM_DUMP), n & 0x7f, (n >> 7) & 0x7f, ...pack7(bin), 0xf7]);
}

// ---------- replies we receive ----------

/** Is this a minilogue xd message? Returns its function code, or -1. */
export function functionOf(msg) {
  if (msg.length < 8 || msg[0] !== 0xf0 || msg[1] !== KORG || (msg[2] & 0xf0) !== 0x30) return -1;
  if (msg[3] !== DEVICE[0] || msg[4] !== DEVICE[1] || msg[5] !== DEVICE[2]) return -1;
  return msg[6];
}

/** Identity reply → { channel, version } or null if it isn't a minilogue xd. */
export function parseIdentity(msg) {
  if (msg.length < 15 || msg[0] !== 0xf0 || msg[1] !== 0x7e || msg[3] !== 0x06 || msg[4] !== 0x02) return null;
  if (msg[5] !== KORG || msg[6] !== 0x51 || msg[7] !== 0x01) return null;
  // Bytes 10–11 hold the major version, 12–13 the minor (checked on a real xd: fw 2.10 → 02 00 0A 00).
  // Korg's table and the KnobKraft notes label them the other way round.
  const major = msg[10] | (msg[11] << 7);
  const minor = msg[12] | (msg[13] << 7);
  return { channel: msg[2] & 0x0f, version: `${major}.${String(minor).padStart(2, '0')}` };
}

/** Program dump reply → { number, bin } */
export function parseProgramDump(msg) {
  if (functionOf(msg) !== FN.PROGRAM_DUMP) return null;
  const number = msg[7] | (msg[8] << 7);
  const bin = unpack7(msg.subarray(9, msg.length - 1));
  return { number, bin };
}

/** Current (edit buffer) program dump → bin */
export function parseCurrentProgramDump(msg) {
  if (functionOf(msg) !== FN.CURRENT_PROGRAM_DUMP) return null;
  return unpack7(msg.subarray(7, msg.length - 1));
}

/** User scale/octave dump → { kind, number, bin } (accepts both header variants). */
export function parseTuningDump(msg) {
  if (msg.length < 10 || msg[0] !== 0xf0 || msg[1] !== KORG || (msg[2] & 0xf0) !== 0x30) return null;
  if (msg[3] !== 0x00 || msg[4] !== 0x01 || (msg[5] !== 0x51 && msg[5] !== 0x44)) return null;
  const kind = msg[6] === FN.SCALE_DUMP ? 'scale' : msg[6] === FN.OCTAVE_DUMP ? 'octave' : null;
  if (!kind || msg[7] > 5) return null;
  // The data is plain (384 or 36 bytes, not 7-bit packed). Should a device pack it after all, unpack it.
  const size = kind === 'scale' ? 384 : 36;
  const data = msg.subarray(8, msg.length - 1);
  return { kind, number: msg[7], bin: data.length === size ? Uint8Array.from(data) : unpack7(data) };
}

/** Replace the 16 favourites (program numbers 0–499) in a copy of the global settings. */
export function withFavorites(globalBin, favorites) {
  const out = globalBin.slice();
  favorites.forEach((n, k) => { out[28 + 2 * k] = n & 0xff; out[29 + 2 * k] = (n >> 8) & 0xff; });
  return out;
}

/** Global dump → { bin, favorites[16] } (favourites are program numbers 0–499). */
export function parseGlobalDump(msg) {
  if (functionOf(msg) !== FN.GLOBAL_DUMP) return null;
  const packed = Uint8Array.from(msg.subarray(7, msg.length - 1)); // as the XD sent it
  const bin = unpack7(packed);
  let favorites = null;
  if (bin.length >= 60 && String.fromCharCode(...bin.subarray(0, 4)) === 'GLOB') {
    favorites = [];
    for (let k = 0; k < 16; k++) favorites.push(bin[28 + 2 * k] | (bin[29 + 2 * k] << 8));
    if (favorites.some((f) => f > 499)) favorites = null; // layout not as expected: ignore
  }
  return { bin, favorites, packed };
}

/** Status reply (ACK / error) → { code, ok, text } or null. */
export function parseStatus(msg) {
  let fn = functionOf(msg);
  if (fn < 0 && msg.length === 8 && msg[0] === 0xf0 && msg[1] === KORG && msg[5] === 0x44) fn = msg[6];
  if (fn < 0 || !(fn in STATUS) || msg.length !== 8) return null;
  return { code: fn, ok: fn === ACK, text: STATUS[fn] };
}
