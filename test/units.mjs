// User unit messages, checked against replies captured from a real minilogue xd (fw 2.10).
import { parseSlotStatus, parseModuleInfo, buildUnitData, describeUnitData, looksLikeUnitData, slotDataMessage, parseSlotData, crc32 } from '../js/units.js';
import { pack7 } from '../js/sysex.js';
const h = (s) => Uint8Array.from(s.trim().split(/\s+/).map((x) => parseInt(x, 16)));
// "data" lines from Ben's log = the reply unpacked from 2 bytes in; packing them again gives the XD's raw bytes.
const logged = {
  osc: [4, '00 04 02 00 00 01 00 00 00 00 00 00 00 00 00 00 00 01 00 77 61 00 e5 f3 00 80 80 80 00 00 00 00 00'],
  modfx: [1, '00 01 02 00 01 01 00 00 00 00 00 00 00 00 00 01 02 01 00 4a 75 00 ef ad b6 30 80 80 00 00 00 00 00'],
  delfx: [2, '00 02 01 00 01 01 00 00 00 00 00 00 00 00 00 02 00 01 00 77 68 80 6c 65 a8 31 a9 80 00 00 00 00 00'],
  revfx: [3, '00 03 02 00 01 01 00 00 00 00 00 00 00 00 00 00 00 01 00 63 6c 80 f5 e4 f3 00 80 80 00 00 00 00 00'],
};
for (const [k, [id, d]] of Object.entries(logged)) {
  const msg = Uint8Array.from([0xf0, 0x42, 0x3f, 0, 1, 0x51, 0x49, id, 0, ...pack7(h(d)), 0xf7]);
  const s = parseSlotStatus(msg);
  const want = { osc: 'waves', modfx: 'Juno-60', delfx: 'while(1)', revfx: 'clouds' }[k];
  if (s.name !== want || s.empty || s.module !== id) { console.log('FAIL', k); process.exitCode = 1; } else console.log('PASS', k, 'slot status →', s.name, 'v' + s.version);
}
{
  const mi = parseModuleInfo(h('f0 42 3f 00 01 51 48 04 00 23 70 0f 00 00 00 00 00 00 00 10 f7'));
  const ok = mi && mi.maxProgramSize === 32768 && mi.slotCount === 16 && mi.maxSlotSize === 36848;
  console.log(ok ? 'PASS' : 'FAIL', 'oscillator module info (32768 bytes max, 16 slots)');
  if (!ok) process.exitCode = 1;
}
{
  // A unit built from a manifest has the layout a real XD holds (checked 2026-11-24 against two units on Ben's XD),
  // and the store message carries it back unchanged.
  const payload = Uint8Array.from({ length: 300 }, (_, i) => (i * 13) & 0xff);
  const unit = { payload, manifest: { header: { platform: 'minilogue-xd', module: 'osc', api: '1.1-0', dev_id: 0, prg_id: 0, version: '1.2-3', name: 'testosc', num_param: 2, params: [['Shape', 0, 7, ''], ['Mix', 0, 100, '%']] } } };
  const data = buildUnitData(unit);
  const d = describeUnitData(data);
  const okBuild = data.length === 1024 + 300 + 132 && looksLikeUnitData(data) && d.name === 'testosc' && d.version === '1.2-3' && d.api === '1.1-0'
    && d.module === 4 && d.platform === 2 && d.loadSize === 300 && d.params.length === 2 && d.params[1].name === 'Mix' && d.params[1].type === '%' && d.params[0].type === '';
  console.log(okBuild ? 'PASS' : 'FAIL', 'unit data from a manifest (header 1024 + code + 132)');
  const back = parseSlotData(slotDataMessage(0, 4, 5, data, { lead: 3, crc: 'all' }));
  const okMsg = back.fits && back.crc === crc32(data) && back.data.length === data.length && back.data.every((x, i) => x === data[i]);
  console.log(okMsg ? 'PASS' : 'FAIL', 'store message round trip with checksum');
  if (!okBuild || !okMsg) process.exitCode = 1;
}
if (false) { const k = 0, msg = [], s = {};
  console.log(k, msg.length, JSON.stringify(s.name), 'v' + s.version, 'api', s.api, 'module', s.module, 'platform', s.platform, 'empty', s.empty, 'lead', s.lead.join(','));
}
