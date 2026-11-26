import { readFileSync } from 'node:fs';
import { openLibraryFile, saveLibrary, saveProgram, programName, renameProgram } from '../js/korg.js';
import { readZip } from '../js/zip.js';

const [libPath, progPath, presetPath] = process.argv.slice(2);
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };

const libBytes = readFileSync(libPath);
const lib = await openLibraryFile(libBytes, 'x.mnlgxdlib');
check(lib.kind === 'library' && lib.programs.length === 500, `opened library: ${lib.programs.length} programs, warnings=${lib.warnings.length}`);
console.log('  first names:', lib.programs.slice(0, 5).map(programName));
check(lib.favorites && lib.favorites.length === 2 && lib.favorites[0].length === 8, 'favorites: 2 banks x 8');

// 1. Unchanged save must reproduce every entry byte for byte
const orig = await readZip(libBytes);
const saved = await readZip(await saveLibrary(lib));
check(orig.length === saved.length && orig.every((e, i) => e.name === saved[i].name && eq(e.data, saved[i].data)), `unchanged round-trip identical (${orig.length} entries)`);

// 2. Swap slot 0 and 1, rename slot 2, save, reopen
const a = lib.programs[0], b = lib.programs[1];
lib.programs[0] = b; lib.programs[1] = a;
const renamed = renameProgram(lib.programs[2], 'Test Name');
lib.favorites = lib.favorites.map((bank) => bank.map((p) => (p === lib.programs[2] ? renamed : p)));
lib.programs[2] = renamed;
// Where each favourite should point after saving (works for any favourite layout)
const favSlots = (l) => l.favorites.map((bank) => bank.map((p) => l.programs.indexOf(p)));
const expectedFav = JSON.stringify(favSlots(lib));
const lib2 = await openLibraryFile(await saveLibrary(lib), 'y.mnlgxdlib');
check(programName(lib2.programs[0]) === programName(b) && programName(lib2.programs[1]) === programName(a), 'swap persisted');
check(programName(lib2.programs[2]) === 'Test Name', 'rename persisted');
check(JSON.stringify(favSlots(lib2)) === expectedFav, `favourites followed their sounds (${expectedFav})`);

// 3. Single program file
const prog = await openLibraryFile(readFileSync(progPath), 'p.mnlgxdprog');
check(prog.programs.length === 1, `opened .mnlgxdprog: "${programName(prog.programs[0])}"`);
const progOrig = await readZip(readFileSync(progPath));
const progSaved = await readZip(await saveProgram(prog.programs[0]));
check(progOrig.every((e, i) => e.name === progSaved[i].name && eq(e.data, progSaved[i].data)), 'exported .mnlgxdprog identical to Korg original');

// 4. Name characters: '+' and '<' are accepted; characters already in a name are kept when renaming
check(renameProgram(prog.programs[0], 'BARI SAX A <').bin[15] === 60, "rename accepts '<'");
check(programName(renameProgram(prog.programs[0], 'A+B')) === 'A+B', "rename accepts '+'");
let rejected = false;
try { renameProgram(prog.programs[0], 'bad~name'); } catch { rejected = true; }
check(rejected, "rename still rejects '~'");

// 5. Sound pack (.mnlgxdpreset): only NumOfProg programs, pack name attached (optional, needs a sample file)
if (presetPath) {
  const pack = await openLibraryFile(readFileSync(presetPath), 'pack.mnlgxdpreset');
  check(pack.kind === 'preset' && pack.preset && pack.programs.length === pack.preset.numOfProg,
    `opened .mnlgxdpreset "${pack.preset?.name}" v${pack.preset?.version}: ${pack.programs.length} programs (NumOfProg ${pack.preset?.numOfProg})`);
  check(pack.programs.every((p) => p.pack === pack.preset.name), 'every program carries the pack name');
  check(!pack.programs.some((p) => programName(p) === 'Init Program'), 'no Init Program padding');
}

process.exit(fails ? 1 : 0);
