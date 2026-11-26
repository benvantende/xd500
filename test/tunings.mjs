// Tunings (user scales/octaves) in library files. Usage: node test/tunings.mjs <a Korg .mnlgxdlib>
import { readFileSync } from 'node:fs';
import { openLibraryFile, saveLibrary, newLibrary, isPlainTuning } from '../js/korg.js';
import { readZip, writeZip } from '../js/zip.js';
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const bytes = readFileSync(process.argv[2]);
const lib = await openLibraryFile(bytes, 'b.mnlgxdlib');
console.log('scales', lib.scales.length, lib.scales[0].bin.length, 'octaves', lib.octaves.length, lib.octaves[0].bin.length, 'plain:', lib.scales.map(s => isPlainTuning(s.bin)).join(','), lib.octaves.map(s => isPlainTuning(s.bin)).join(','));
const orig = await readZip(bytes);
// 1. unchanged save = identical
const saved = await readZip(await saveLibrary(lib));
console.log('patch save identical:', orig.length === saved.length && orig.every((e, i) => e.name === saved[i].name && eq(e.data, saved[i].data)));
// 2. rebuild from parts = identical to Korg's file
const index = new Map(lib.programs.map((p, i) => [p, i]));
const fav = lib.favorites.flat().map(p => index.get(p));
const rebuilt = newLibrary(lib.programs, fav, { scales: lib.scales, octaves: lib.octaves });
const r = await readZip(await writeZip(rebuilt.entries));
const diffs = orig.filter((e, i) => !r[i] || e.name !== r[i].name || !eq(e.data, r[i].data)).map(e => e.name);
console.log('rebuild identical to Korg file:', orig.length === r.length && diffs.length === 0, diffs.slice(0, 5));
// 3. a library without tunings gains them and is rebuilt
const bare = newLibrary(lib.programs, fav);
const bareLib = await openLibraryFile(await writeZip(bare.entries), 'x.mnlgxdlib');
bareLib.scales = lib.scales; bareLib.octaves = lib.octaves;
const grown = await readZip(await saveLibrary(bareLib));
console.log('bare lib gained tunings, now identical to Korg file:', grown.length === orig.length && orig.every((e, i) => e.name === grown[i].name && eq(e.data, grown[i].data)));
// 4. changed scale saved in patch mode
const s2 = lib.scales.map(s => ({ ...s })); s2[1] = { ...s2[1], bin: s2[1].bin.slice() }; s2[1].bin[3] = 7; lib.scales = s2;
const again = await openLibraryFile(await saveLibrary(lib), 'b.mnlgxdlib');
console.log('changed scale kept:', again.scales[1].bin[3] === 7, 'scale 1 plain?', isPlainTuning(again.scales[1].bin));
