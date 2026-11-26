// Unit tests for the sysex layer: node test/sysex.mjs
import { pack7, unpack7, programRequest, parseProgramDump, programDump, parseIdentity, currentProgramDump, parseStatus, tuningRequest, tuningDump, parseTuningDump, globalDump, parseGlobalDump, withFavorites } from '../js/sysex.js';
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

const bin = Uint8Array.from({ length: 1024 }, (_, i) => (i * 37 + 11) & 0xff);
const packed = pack7(bin);
check(packed.length === 1171, `1024 bytes pack to ${packed.length} (expected 1171, as in Korg's spec)`);
check(packed.every((b) => b < 0x80), 'packed data is 7-bit clean');
check(eq(unpack7(packed), bin), 'pack/unpack round-trip');

check(eq(programRequest(0, 0), [0xf0, 0x42, 0x30, 0, 1, 0x51, 0x1c, 0, 0, 0xf7]), 'request slot 1, channel 1');
check(eq(programRequest(2, 499), [0xf0, 0x42, 0x32, 0, 1, 0x51, 0x1c, 499 & 0x7f, 3, 0xf7]), 'request slot 500, channel 3');
const dump = programDump(0, 300, bin);
const parsed = parseProgramDump(dump);
check(parsed.number === 300 && eq(parsed.bin, bin), 'program dump build/parse');
check(currentProgramDump(0, bin).length === 7 + 1171 + 1, 'edit buffer dump length');
check(JSON.stringify(parseIdentity(Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x42, 0x51, 1, 0, 0, 2, 0, 10, 0, 0xf7]))) === '{"channel":0,"version":"2.10"}', 'identity reply → fw 2.10');
check(parseIdentity(Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x47, 0x51, 1, 0, 0, 0, 0, 1, 0, 0xf7])) === null, 'non-KORG identity ignored');
check(parseStatus(Uint8Array.from([0xf0, 0x42, 0x30, 0, 1, 0x51, 0x23, 0xf7])).ok, 'ACK recognised');
check(!parseStatus(Uint8Array.from([0xf0, 0x42, 0x30, 0, 1, 0x51, 0x26, 0xf7])).ok, 'format error recognised');
// scales, octaves, global
check(eq(tuningRequest(0, 'scale', 2), [0xf0, 0x42, 0x30, 0, 1, 0x51, 0x14, 2, 0xf7]), 'user scale 3 request');
check(eq(tuningRequest(0, 'octave', 5), [0xf0, 0x42, 0x30, 0, 1, 0x51, 0x15, 5, 0xf7]), 'user octave 6 request');
const scale = Uint8Array.from({ length: 384 }, (_, i) => (i % 3 === 0 ? i / 3 : 0));
const td = parseTuningDump(tuningDump(0, 'scale', 4, scale));
check(td.kind === 'scale' && td.number === 4 && eq(td.bin, scale), 'scale dump build/parse (384 bytes)');
check(tuningDump(0, 'scale', 4, scale).length === 393, 'scale dump is 393 bytes, as a real XD sends it (data not 7-bit packed)');
check(tuningDump(0, 'octave', 0, new Uint8Array(36)).length === 45, 'octave dump is 45 bytes');
const oct = Uint8Array.from({ length: 36 }, (_, i) => (i % 3 === 0 ? i / 3 : 5));
const to = parseTuningDump(tuningDump(0, 'octave', 1, oct, [0, 1, 0x44]));
check(to.kind === 'octave' && to.number === 1 && eq(to.bin, oct), 'octave dump with the 0x44 header variant');
const glob = Uint8Array.from({ length: 63 }, (_, i) => (i < 4 ? 'GLOB'.charCodeAt(i) : i));
const favs = [499, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 300];
const g2 = withFavorites(glob, favs);
const pg = parseGlobalDump(globalDump(0, g2));
check(JSON.stringify(pg.favorites) === JSON.stringify(favs), 'favourites written into global data and read back');
check(g2.every((b, i) => (i >= 28 && i < 60) || b === glob[i]), 'only favourite bytes changed in global data');
// a global dump of another length than Korg documents survives unpack → pack unchanged
for (const len of [63, 64, 66, 70, 96]) {
  const gl = Uint8Array.from({ length: len }, (_, i) => (i < 4 ? 'GLOB'.charCodeAt(i) : (i * 37) & 0xff));
  for (let k = 28; k < 60; k++) gl[k] = 0;
  const pgx = parseGlobalDump(globalDump(0, gl));
  check(eq(pgx.bin, gl) && eq(pack7(pgx.bin), pgx.packed), `global settings of ${len} bytes: read and rebuilt identically`);
}
process.exit(fails ? 1 : 0);
