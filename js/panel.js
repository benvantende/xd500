// panel.js — the XD's front panel for one program, read from its 1024 program bytes (view only, step 1).
// Offsets and value names: Korg's MIDI implementation, TABLE 2, checked against the factory library.
// 10-bit values are stored low byte first (the document says otherwise; the data says this).

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const WAVES = ['SQR', 'TRI', 'SAW'];
const FEET = ["16'", "8'", "4'", "2'"];
const NOISES = ['HIGH', 'LOW', 'PEAK', 'DECIM'];
const VPMS = ['SIN1', 'SIN2', 'SIN3', 'SIN4', 'SAW1', 'SAW2', 'SQU1', 'SQU2', 'FAT1', 'FAT2', 'AIR1', 'AIR2', 'DECAY1', 'DECAY2', 'CREEP', 'THROAT'];
const VOICE = { 1: 'ARP', 2: 'CHORD', 3: 'UNISON', 4: 'POLY' };
const CHORDS = ['5th', 'sus2', 'm', 'Maj', 'sus4', 'm7', '7', '7sus4', 'Maj7', 'aug', 'dim', 'm7b5', 'mMaj7', 'Maj7b5'];
const ARPS = ['MANUAL 1', 'MANUAL 2', 'RISE 1', 'RISE 2', 'FALL 1', 'FALL 2', 'RISE FALL 1', 'RISE FALL 2', 'POLY 1', 'POLY 2', 'RANDOM 1', 'RANDOM 2', 'RANDOM 3'];
const PCT3 = ['0%', '50%', '100%'];
const ARP_RATES = ['64th', '48th', '32nd', '24th', '16th', '16th dotted', '12th', '8th', '8th dotted', '6th', '4th'];
const LFO_DIVS = ['4', '2', '1', '3/4', '1/2', '3/8', '1/3', '1/4', '3/16', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32', '1/36'];
const MODFX = { 1: 'CHORUS', 2: 'ENSEMBLE', 3: 'PHASER', 4: 'FLANGER', 5: 'USER' };
const MODSUB = {
  1: [90, ['STEREO', 'LIGHT', 'DEEP', 'TRIPHASE', 'HARMONIC', 'MONO', 'FEEDBACK', 'VIBRATO']],
  2: [91, ['STEREO', 'LIGHT', 'MONO']],
  3: [92, ['STEREO', 'FAST', 'ORANGE', 'SMALL', 'SMALL RESO', 'BLACK', 'FORMANT', 'TWINKLE']],
  4: [93, ['STEREO', 'LIGHT', 'MONO', 'HIGH SWEEP', 'MID SWEEP', 'PAN SWEEP', 'MONO SWEEP', 'TRIPHASE']],
  5: [94, null],
};
const DELAYS = ['STEREO', 'MONO', 'PING PONG', 'HIPASS', 'TAPE', 'ONE TAP', 'STEREO BPM', 'MONO BPM', 'PING BPM', 'HIPASS BPM', 'TAPE BPM', 'DOUBLING'];
const REVERBS = ['HALL', 'SMOOTH', 'ARENA', 'PLATE', 'ROOM', 'EARLY REF', 'SPACE', 'RISER', 'SUBMARINE', 'HORROR'];
const ASSIGNS = ['GATE TIME', 'PORTAMENTO', 'V.M DEPTH', 'VCO1 PITCH', 'VCO1 SHAPE', 'VCO2 PITCH', 'VCO2 SHAPE', 'CROSS MOD', 'MULTI SHAPE',
  'VCO1 LEVEL', 'VCO2 LEVEL', 'MULTI LEVEL', 'CUTOFF', 'RESONANCE', 'A.EG ATTACK', 'A.EG DECAY', 'A.EG SUSTAIN', 'A.EG RELEASE',
  'EG ATTACK', 'EG DECAY', 'EG INT', 'LFO RATE', 'LFO INT', 'MOD FX SPEED', 'MOD FX DEPTH', 'REVERB TIME', 'REVERB DEPTH', 'DELAY TIME', 'DELAY DEPTH'];
const TUNINGS = ['Equal Temp', 'Pure Major', 'Pure Minor', 'Pythagorean', 'Werckmeister', 'Kirnburger', 'Slendro', 'Pelog', 'Ionian', 'Dorian',
  'Aeolian', 'Major Penta', 'Minor Penta', 'Reverse', 'AFX001', 'AFX002', 'AFX003', 'AFX004', 'AFX005', 'AFX006', 'DC001', 'DC002', 'DC003'];
const CV_MODES = ['Modulation', 'CV/Gate (+)', 'CV/Gate (−)'];
const LFO_TARGET_OSC = ['ALL', 'VCO1+VCO2', 'VCO2', 'MULTI'];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`;

const pick = (list, v) => list[v] ?? `? ${v}`;
const signed = (n, unit = '') => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}${unit}`;

/** VCO pitch (note P5): knob value → cents. */
function pitchCents(v) {
  const seg = [[0, 4, -1200, -1200], [4, 356, -1200, -256], [356, 476, -256, -16], [476, 492, -16, 0], [492, 532, 0, 0],
    [532, 548, 0, 16], [548, 668, 16, 256], [668, 1020, 256, 1200], [1020, 1023, 1200, 1200]];
  const [a, b, c, d] = seg.find(([lo, hi]) => v >= lo && v <= hi) || seg[seg.length - 1];
  return Math.round(b === a ? c : c + ((v - a) * (d - c)) / (b - a));
}
/** EG INT (note P10): knob value → percent. */
function egInt(v) {
  if (v <= 11) return -100;
  if (v < 492) return -Math.round(((492 - v) ** 2 * 4641 * 100) / 0x40000000);
  if (v <= 532) return 0;
  if (v < 1013) return Math.round(((v - 532) ** 2 * 4641 * 100) / 0x40000000);
  return 100;
}
function voiceDepth(b) {
  const v = u16(b, 19);
  switch (b[21]) {
    case 4: return v <= 255 ? 'Poly' : `Duo ${Math.round(((v - 256) * 1023) / 767)}`;
    case 3: return `Detune ${Math.round((v * 50) / 1023)} ct`;
    case 2: return CHORDS[Math.min(13, Math.floor(v / 73.1))];
    case 1: return ARPS[Math.min(12, Math.floor(v / 78.1))];
    default: return v;
  }
}
const lfoRate = (b) => (b[82] === 2 ? LFO_DIVS[Math.min(15, u16(b, 83) >> 6)] : u16(b, 83));
const bend = (v, sign) => (v ? `${sign}${v}` : 'OFF');
const range200 = (v) => signed(v - 100, '%');
function microTuning(v) {
  if (v >= 128 && v <= 133) return `USER SCALE ${v - 127}`;
  if (v >= 134 && v <= 139) return `USER OCTAVE ${v - 133}`;
  return pick(TUNINGS, v);
}
function userParam(b, n) {
  const typeByte = n < 4 ? b[149] : b[148];
  const type = (typeByte >> (2 * (n < 4 ? n : n - 4))) & 3;
  const v = b[142 + n];
  return type === 1 ? signed(v - 100) : type === 2 ? String(v + 1) : `${v}%`;
}
const modSub = (b) => {
  const [o, names] = MODSUB[b[89]] || [];
  if (o === undefined) return '—';
  return names ? pick(names, b[o]) : `USER ${b[o] + 1}`;
};
const listOf = (names, from = 0) => names.map((n, i) => [i + from, n]);
const userList = (count, from) => Array.from({ length: count }, (_, i) => [from + i, `USER ${i + 1}`]);
const MODFX_TYPES = [[1, 'CHORUS'], [2, 'ENSEMBLE'], [3, 'PHASER'], [4, 'FLANGER'], [5, 'USER']];
function modSubSel(b) {
  const [o, names] = MODSUB[b[89]] || [];
  if (o === undefined) return row('Sub type', '—');
  return sel('SUB TYPE', names ? listOf(names) : userList(16, 0), b[o], o);
}
const delaySub = (v) => (v >= 12 ? `USER ${v - 11}` : pick(DELAYS, v));
const reverbSub = (v) => (v >= 10 ? `USER ${v - 9}` : pick(REVERBS, v));
function multiSelect(b) {
  return b[38] === 0 ? pick(NOISES, b[39]) : b[38] === 1 ? pick(VPMS, b[40]) : `USER ${b[41] + 1}`;
}
const multiShape = (b) => u16(b, [42, 44, 46][b[38]] ?? 42);
const multiShift = (b) => u16(b, [48, 50, 52][b[38]] ?? 48);

// ---------------- controls ----------------
// knob: value 0..max shown as a pointer; sw: options with the lit one marked; led: on/off; row: a menu setting.
// `step`/`fine`: a knob that moves in set steps (in stored units), Shift for the fine ones — the tempo: whole BPM, Shift 0.1.
const knob = (name, value, { min = 0, max = 1023, step = 0, fine = 1, show, tip, bipolar = false, at = null } = {}) => ({ k: 'knob', name, value, min, max, step, fine, show: show ?? value, tip, bipolar, at });
const sw = (name, options, index, at = null, tip) => ({ k: 'sw', name, options, index, at, tip });
const led = (name, on, at = null, tip) => ({ k: 'led', name, on, at, tip });
const row = (name, show) => ({ k: 'row', name, show });
// A choice from a list: options as [value, label]; the stored value lives at `o`.
const sel = (name, options, value, o) => ({ k: 'sel', name, options, value, at: { o, n: 1 }, show: (options.find(([v]) => v === value) || [, `? ${value}`])[1] });
const br = () => ({ k: 'br', name: '' });
// Menu settings you can change: a stepper (◂ value ▸) or a list.
const rowStep = (name, show, spec) => ({ k: 'row', name, show, edit: { step: spec } });
const rowSel = (name, options, value, o) => ({ k: 'row', name, show: (options.find(([v]) => v === value) || [, `? ${value}`])[1], edit: { sel: { options, value, o } } });
const ONOFF = [[0, 'Off'], [1, 'On']];

function knobSvg(value, max, bipolar) {
  const f = Math.max(0, Math.min(1, value / max));
  const a0 = -150, a = a0 + 300 * f;
  const pt = (deg, r) => { const t = ((deg - 90) * Math.PI) / 180; return [24 + r * Math.cos(t), 24 + r * Math.sin(t)]; };
  const arc = (from, to, r) => {
    const [x1, y1] = pt(from, r), [x2, y2] = pt(to, r);
    return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  };
  // The ring shows the amount; the cap is the coloured dial of Ben's TASCAM Model Manager, its line turned to the value.
  return `<span class="knob" style="--rot:${a.toFixed(1)}deg"><svg viewBox="0 0 48 48" aria-hidden="true">
    <path class="track" d="${arc(a0, 150, 21)}"/>${bipolar
      ? (Math.abs(a) > 2 ? `<path class="amount" d="${a > 0 ? arc(0, a, 21) : arc(a, 0, 21)}"/>` : '')
      : (f > 0.002 ? `<path class="amount" d="${arc(a0, a, 21)}"/>` : '')}</svg><span class="kcap"></span></span>`;
}
/** What a control shows, as text (to compare two versions of a program). */
const shown = (c) => (c.k === 'knob' ? `${c.show}` : c.k === 'sw' ? c.options[c.index] ?? '?' : c.k === 'led' ? (c.on ? 'ON' : 'OFF') : c.k === 'br' ? '' : `${c.show}`);
const sameControl = (a, b) => (a.k === 'knob' ? a.value === b.value : shown(a) === shown(b));
// `other`: the same control in the other version ({ c, label }) — a control that differs is marked and shows the other value.
function controlHtml(c, other = null) {
  const diff = other && !sameControl(c, other.c);
  // A knob can stand elsewhere and still read the same (PITCH and EG INT have a dead zone around the middle):
  // it stays marked, but the explanation goes in the tooltip, not under the readout.
  const sameRead = diff && c.k === 'knob' && shown(c) === shown(other.c);
  const zone = sameRead && [c.value, other.c.value].every((v) => v >= 492 && v <= 532);
  const why = sameRead ? `Reads ${shown(c)} in both, but the knob stands at ${c.value} here and at ${other.c.value} ${other.label === 'XD' ? 'on the XD' : `in ${other.label}`}.`
    + (zone ? ` Every position from 492 to 532 gives ${shown(c)}, so it sounds the same.` : ' The difference is too small to show.') : '';
  const tipText = [c.tip, why].filter(Boolean).join(' ');
  const tip = (tipText ? ` data-tip="${esc(tipText)}"` : '') + (c.at ? ` data-o="${c.at.o}" data-n="${c.at.n}" data-base="${c.at.base || 0}" ${c.k === 'knob' && c.min ? ` data-min="${c.min}"` : ''}${c.k === 'knob' && c.step ? ` data-step="${c.step}" data-fine="${c.fine}"` : ''} data-max="${c.k === 'knob' ? c.max : c.k === 'sw' ? c.options.length - 1 : 1}"` : '');
  const d = diff ? ' diff' : '';
  const was = diff ? `<span class="cother">${esc(other.label)} ${esc(shown(other.c))}</span>` : '';
  switch (c.k) {
    case 'knob':
      // The value sits in a small backlit window of fixed size (and the other version's value in it, when it differs),
      // so nothing moves while a knob is turned.
      return `<div class="ctl knobctl${d}"${tip}><span class="cname">${esc(c.name)}</span>${knobSvg(c.value - c.min, c.max - c.min, c.bipolar)}<span class="cval readout"><b>${esc(c.show)}</b><small${diff && !sameRead ? ' class="on"' : ''}>${diff && !sameRead ? `${esc(other.label)} ${esc(shown(other.c))}` : ''}</small></span></div>`;
    case 'sw':
      return `<div class="ctl swctl${c.h ? ' h' : ''}${d}"${tip}><span class="cname">${esc(c.name)}</span><ul class="opts">${c.options.map((o, i) =>
        `<li class="${i === c.index ? 'lit' : ''}${diff && i === other.c.index ? ' was' : ''}" data-i="${i}"><i></i>${esc(o)}</li>`).join('')}</ul>${was}</div>`;
    case 'led':
      return `<div class="ctl ledctl ${c.on ? 'lit' : ''}${d}"${tip}><span class="cname">${esc(c.name)}</span><i></i><span class="cval">${c.on ? 'ON' : 'OFF'}</span>${was}</div>`;
    case 'sel':
      return `<div class="ctl selctl${d}"><span class="cname">${esc(c.name)}</span><select class="psel" data-o="${c.at.o}" aria-label="${esc(c.name)}">${c.options.map(([v, label]) =>
        `<option value="${v}"${v === c.value ? ' selected' : ''}>${esc(label)}</option>`).join('')}${c.options.some(([v]) => v === c.value) ? '' : `<option value="${c.value}" selected>? ${c.value}</option>`}</select>${was}</div>`;
    case 'br':
      return '<div class="ctlbreak"></div>';
    default: {
      let value = `<b>${esc(c.show)}</b>`;
      if (c.edit?.step) value = stepper(c.show, c.edit.step);
      else if (c.edit?.sel) {
        const { options, value: v, o } = c.edit.sel;
        value = `<select class="psel" data-o="${o}" aria-label="${esc(c.name)}">${options.map(([x, label]) => `<option value="${x}"${x === v ? ' selected' : ''}>${esc(label)}</option>`).join('')}${options.some(([x]) => x === v) ? '' : `<option value="${v}" selected>? ${v}</option>`}</select>`;
      }
      // A setting you can change: the other version's value sits in its own place in front of the control (empty when
      // they match), so nothing moves when it appears.
      if (c.edit) return `<div class="mrow editrow${d}"><span>${esc(c.name)}</span><span class="cother rowother" data-k="${esc(c.name)}">${diff ? `${esc(other.label)} ${esc(shown(other.c))}` : ''}</span>${value}</div>`;
      return `<div class="mrow${d}"><span>${esc(c.name)}</span><b>${esc(c.show)}</b>${was}</div>`;
    }
  }
}
const group = (title, controls, cls = '') => ({ title, controls, cls });

// ---------------- the sections, in the order of the XD's panel ----------------
function sections(b) {
  const vm = b[21];
  const multiType = b[38];
  const seqOk = String.fromCharCode(b[160], b[161]) === 'SQ' || String.fromCharCode(b[160], b[161], b[162], b[163]) === 'SEQD';
  const fx = (on, name) => (on ? name : `${name} off`);
  return [
    {
      id: 'voice', title: 'Voice',
      summary: `${VOICE[vm] ?? '?'} · ${voiceDepth(b)}`,
      groups: [
        // As on the XD, top to bottom: portamento, voice mode depth, the voice mode lever; then the octave (left to right).
        group('Voice mode', [
          knob('PORTAMENTO', b[17], { max: 127, show: b[17] || 'OFF', at: { o: 17, n: 1 } }),
          knob('DEPTH', u16(b, 19), { show: voiceDepth(b), at: { o: 19, n: 2 } }),
          sw('TYPE', ['ARP', 'CHORD', 'UNISON', 'POLY'], vm - 1, { o: 21, n: 1, base: 1 }),
        ], 'stack'),
        // The XD's MASTER column: (volume, not in a program), tempo, octave. The tempo is the sequencer's.
        group('Master', [
          ...(seqOk ? [knob('TEMPO', u16(b, 164), { min: 100, max: 3000, step: 10, fine: 1, show: `${u16(b, 164) / 10} BPM`, at: { o: 164, n: 2 } })] : []),
          { ...sw('OCTAVE', ['−2', '−1', '0', '+1', '+2'], b[16], { o: 16, n: 1 }), h: true },
        ], 'stack'),
        // The arpeggiator's gate and rate (TABLE 2, 1022–1023; note S4). They matter when the voice mode is ARP.
        group('Arpeggiator', [
          rowStep('ARP gate', `${Math.round((b[1022] * 100) / 72)}%`, { o: 1022, min: 0, max: 72, big: 9 }),
          rowSel('ARP rate', listOf(ARP_RATES), b[1023], 1023),
        ], vm === 1 ? 'mgroup compact' : 'mgroup compact dim'),
      ],
    },
    {
      id: 'vco', title: 'VCO 1 · VCO 2',
      summary: `${pick(WAVES, b[22])} ${pick(FEET, b[23])} · ${pick(WAVES, b[28])} ${pick(FEET, b[29])}${b[34] ? ' · SYNC' : ''}${b[35] ? ' · RING' : ''}`,
      groups: [
        group('VCO 1', [
          sw('WAVE', WAVES, b[22], { o: 22, n: 1 }), sw('OCTAVE', FEET, b[23], { o: 23, n: 1 }),
          knob('PITCH', u16(b, 24), { show: signed(pitchCents(u16(b, 24)), ' ct'), bipolar: true, at: { o: 24, n: 2 } }),
          knob('SHAPE', u16(b, 26), { at: { o: 26, n: 2 } }),
        ]),
        group('VCO 2', [
          sw('WAVE', WAVES, b[28], { o: 28, n: 1 }), sw('OCTAVE', FEET, b[29], { o: 29, n: 1 }),
          knob('PITCH', u16(b, 30), { show: signed(pitchCents(u16(b, 30)), ' ct'), bipolar: true, at: { o: 30, n: 2 } }),
          knob('SHAPE', u16(b, 32), { at: { o: 32, n: 2 } }),
        ]),
        group('Sync · Ring · Cross mod', [
          led('SYNC', b[34] === 1, { o: 34, n: 1 }), led('RING', b[35] === 1, { o: 35, n: 1 }),
          knob('CROSS MOD', u16(b, 36), { at: { o: 36, n: 2 } }),
        ]),
      ],
    },
    {
      id: 'multi', title: 'Multi engine',
      summary: `${pick(['NOISE', 'VPM', 'USER'], multiType)} ${multiSelect(b)}`,
      groups: [
        group('Multi engine', [
          sw('TYPE', ['NOISE', 'VPM', 'USER'], multiType, { o: 38, n: 1 }),
          multiType === 0 ? sel('SELECT', listOf(NOISES), b[39], 39) : multiType === 1 ? sel('SELECT', listOf(VPMS), b[40], 40) : sel('SELECT', userList(16, 0), b[41], 41),
        ]),
        group('Shape', [
          knob('SHAPE', multiShape(b), { at: { o: [42, 44, 46][multiType] ?? 42, n: 2 } }),
          knob('SHIFT+SHAPE', multiShift(b), { at: { o: [48, 50, 52][multiType] ?? 48, n: 2 } }),
        ]),
        group('Settings', [
          rowSel('Octave', listOf(FEET), b[130], 130),
          rowSel('Routing', [[0, 'Pre VCF'], [1, 'Post VCF']], b[131], 131),
          ...(multiType === 1 ? ['Feedback', 'Noise Depth', 'Shape Mod Int', 'Mod Attack', 'Mod Decay', 'Mod Key Track']
            .map((n, k) => rowStep(n, range200(b[136 + k]), { o: 136 + k, min: 0, max: 200, big: 10 })) : []),
          ...(multiType === 2 ? [0, 1, 2, 3, 4, 5].map((k) => {
            const type = ((k < 4 ? b[149] : b[148]) >> (2 * (k < 4 ? k : k - 4))) & 3;
            return rowStep(`Param ${k + 1}`, userParam(b, k), { o: 142 + k, min: 0, max: type === 1 ? 200 : 100, big: 10 });
          }) : []),
        ], 'mgroup'),
      ],
    },
    {
      id: 'filter', title: 'Mixer · Filter',
      summary: `Cutoff ${u16(b, 60)} · Reso ${u16(b, 62)}`,
      groups: [
        group('Mixer', [knob('VCO 1', u16(b, 54), { at: { o: 54, n: 2 } }), knob('VCO 2', u16(b, 56), { at: { o: 56, n: 2 } }), knob('MULTI', u16(b, 58), { at: { o: 58, n: 2 } })]),
        group('Filter', [
          knob('CUTOFF', u16(b, 60), { at: { o: 60, n: 2 } }), knob('RESONANCE', u16(b, 62), { at: { o: 62, n: 2 } }),
          sw('DRIVE', PCT3, b[64], { o: 64, n: 1 }), sw('KEY TRACK', PCT3, b[65], { o: 65, n: 1 }),
        ]),
        group('Settings', [rowStep('Cutoff velocity', String(b[128]), { o: 128, min: 0, max: 127, big: 10 })], 'mgroup'),
      ],
    },
    {
      id: 'eg', title: 'EG · LFO',
      summary: `${pick(WAVES, b[81])} LFO → ${pick(['CUTOFF', 'SHAPE', 'PITCH'], b[87])}`,
      groups: [
        group('Amp EG', [knob('ATTACK', u16(b, 66), { at: { o: 66, n: 2 } }), knob('DECAY', u16(b, 68), { at: { o: 68, n: 2 } }), knob('SUSTAIN', u16(b, 70), { at: { o: 70, n: 2 } }), knob('RELEASE', u16(b, 72), { at: { o: 72, n: 2 } })]),
        group('EG', [
          knob('ATTACK', u16(b, 74), { at: { o: 74, n: 2 } }), knob('DECAY', u16(b, 76), { at: { o: 76, n: 2 } }),
          knob('EG INT', u16(b, 78), { show: signed(egInt(u16(b, 78)), '%'), bipolar: true, at: { o: 78, n: 2 } }),
          sw('TARGET', ['CUTOFF', 'PITCH 2', 'PITCH'], b[80], { o: 80, n: 1 }),
        ]),
        group('LFO', [
          sw('WAVE', WAVES, b[81], { o: 81, n: 1 }), sw('MODE', ['1-SHOT', 'NORMAL', 'BPM'], b[82], { o: 82, n: 1 }),
          knob('RATE', u16(b, 83), { show: lfoRate(b), at: { o: 83, n: 2 } }), knob('INT', u16(b, 85), { at: { o: 85, n: 2 } }),
          sw('TARGET', ['CUTOFF', 'SHAPE', 'PITCH'], b[87], { o: 87, n: 1 }),
        ]),
        group('Settings', [
          rowStep('Amp velocity', String(b[129]), { o: 129, min: 0, max: 127, big: 10 }), rowSel('EG legato', ONOFF, b[132], 132),
          rowSel('LFO key sync', ONOFF, b[125], 125), rowSel('LFO voice sync', ONOFF, b[126], 126),
          rowSel('LFO target osc', listOf(LFO_TARGET_OSC), b[127], 127),
        ], 'mgroup'),
      ],
    },
    {
      id: 'fx', title: 'Effects',
      summary: [fx(b[88], MODFX[b[89]] ?? 'MOD'), fx(b[99], 'DELAY'), fx(b[105], 'REVERB')].filter((s) => !s.endsWith(' off')).join(' · ') || 'all off',
      groups: [
        group('Mod FX', [led('ON', b[88] === 1, { o: 88, n: 1 }), sel('TYPE', MODFX_TYPES, b[89], 89), modSubSel(b), br(),
          knob('TIME', u16(b, 95), { at: { o: 95, n: 2 } }), knob('DEPTH', u16(b, 97), { at: { o: 97, n: 2 } })], b[88] ? '' : 'off'),
        group('Delay', [led('ON', b[99] === 1, { o: 99, n: 1 }), sel('SUB TYPE', [...listOf(DELAYS), ...userList(8, 12)], b[100], 100), br(),
          knob('TIME', u16(b, 101), { at: { o: 101, n: 2 } }), knob('DEPTH', u16(b, 103), { at: { o: 103, n: 2 } }), knob('DRY/WET', u16(b, 151), { max: 1024, at: { o: 151, n: 2 } })], b[99] ? '' : 'off'),
        group('Reverb', [led('ON', b[105] === 1, { o: 105, n: 1 }), sel('SUB TYPE', [...listOf(REVERBS), ...userList(8, 10)], b[106], 106), br(),
          knob('TIME', u16(b, 107), { at: { o: 107, n: 2 } }), knob('DEPTH', u16(b, 109), { at: { o: 109, n: 2 } }), knob('DRY/WET', u16(b, 153), { max: 1024, at: { o: 153, n: 2 } })], b[105] ? '' : 'off'),
      ],
    },
    {
      id: 'program', title: 'Program settings',
      summary: `Joystick ${pick(ASSIGNS, b[113])} / ${pick(ASSIGNS, b[115])}`,
      groups: [
        group('Joystick', [
          rowSel('Assign +', listOf(ASSIGNS), b[113], 113), rowStep('Range +', range200(b[114]), { o: 114, min: 0, max: 200, big: 10 }),
          rowSel('Assign −', listOf(ASSIGNS), b[115], 115), rowStep('Range −', range200(b[116]), { o: 116, min: 0, max: 200, big: 10 }),
          rowStep('Bend range +', bend(b[111], '+'), { o: 111, min: 0, max: 12, big: 4 }),
          rowStep('Bend range −', bend(b[112], '−'), { o: 112, min: 0, max: 12, big: 4 }),
          rowSel('Aftertouch', listOf(ASSIGNS), b[155], 155),
        ], 'mgroup'),
        group('Pitch', [
          rowSel('Micro tuning', [...listOf(TUNINGS), ...[0, 1, 2, 3, 4, 5].map((k) => [128 + k, `USER SCALE ${k + 1}`]), ...[0, 1, 2, 3, 4, 5].map((k) => [134 + k, `USER OCTAVE ${k + 1}`])], b[122], 122),
          rowStep('Scale key', signed(b[123] - 12), { o: 123, min: 0, max: 24, big: 12 }),
          rowStep('Program tuning', signed(b[124] - 50, ' ct'), { o: 124, min: 0, max: 100, big: 10 }),
          rowStep('Transpose', signed(b[150] - 13), { o: 150, min: 1, max: 25, big: 12 }),
          rowSel('Portamento mode', [[0, 'Auto'], [1, 'On']], b[133], 133), rowSel('Portamento BPM', ONOFF, b[134], 134),
        ], 'mgroup'),
        group('Level · CV', [
          rowStep('Program level', `${signed(Math.round((b[135] - 102) * 2) / 10, ' dB')}`, { o: 135, min: 12, max: 132, big: 5 }),
          rowSel('CV in mode', listOf(CV_MODES), b[117], 117),
          rowSel('CV in 1 assign', listOf(ASSIGNS), b[118], 118), rowStep('CV in 1 range', range200(b[119]), { o: 119, min: 0, max: 200, big: 10 }),
          rowSel('CV in 2 assign', listOf(ASSIGNS), b[120], 120), rowStep('CV in 2 range', range200(b[121]), { o: 121, min: 0, max: 200, big: 10 }),
        ], 'mgroup'),
      ],
    },
    {
      id: 'seq', title: 'Sequencer',
      summary: seqOk ? `${(u16(b, 164) / 10)} BPM · ${b[166]} steps` : 'no sequence data',
      seq: seqOk,
    },
  ];
}

// Motion lanes (note S2/S3): 4 slots, each a parameter, Enable and Smooth bits, per-step on/off, and per step 5 points of 10 bits.
const MOTION_IDS = { 15: 'PORTAMENTO', 16: 'VOICE MODE DEPTH', 17: 'VOICE MODE TYPE', 18: 'VCO 1 WAVE', 19: 'VCO 1 OCTAVE', 20: 'VCO 1 PITCH',
  21: 'VCO 1 SHAPE', 22: 'VCO 2 WAVE', 23: 'VCO 2 OCTAVE', 24: 'VCO 2 PITCH', 25: 'VCO 2 SHAPE', 26: 'SYNC', 27: 'RING', 28: 'CROSS MOD',
  29: 'MULTI TYPE', 30: 'NOISE TYPE', 31: 'VPM TYPE', 33: 'MULTI SHAPE (NOISE)', 34: 'MULTI SHAPE (VPM)', 35: 'MULTI SHAPE (USER)',
  36: 'SHIFT SHAPE (NOISE)', 37: 'SHIFT SHAPE (VPM)', 38: 'SHIFT SHAPE (USER)', 39: 'VCO 1 LEVEL', 40: 'VCO 2 LEVEL', 41: 'MULTI LEVEL',
  42: 'CUTOFF', 43: 'RESONANCE', 45: 'KEY TRACK', 46: 'AMP EG ATTACK', 47: 'AMP EG DECAY', 48: 'AMP EG SUSTAIN', 49: 'AMP EG RELEASE',
  50: 'EG ATTACK', 51: 'EG DECAY', 52: 'EG INT', 53: 'EG TARGET', 54: 'LFO WAVE', 55: 'LFO MODE', 56: 'LFO RATE', 57: 'LFO INT',
  58: 'LFO TARGET', 59: 'MOD FX ON/OFF', 66: 'MOD FX TIME', 67: 'MOD FX DEPTH', 68: 'DELAY ON/OFF', 70: 'DELAY TIME', 71: 'DELAY DEPTH',
  72: 'REVERB ON/OFF', 74: 'REVERB TIME', 75: 'REVERB DEPTH', 126: 'PITCH BEND', 129: 'GATE TIME' };
// Switch-type parameters: their highest value (the rest run 0~1023).
const MOTION_MAX = { 17: 4, 18: 2, 19: 3, 22: 2, 23: 3, 26: 1, 27: 1, 29: 2, 30: 3, 31: 15, 45: 2, 53: 2, 54: 2, 55: 2, 58: 2, 59: 1, 68: 1, 72: 1 };
function motionPoints(b, step, slot) {
  const o = 190 + 52 * step + 24 + 7 * slot;
  return [0, 1, 2, 3, 4].map((j) => (b[o + j] << 2) | ((j < 4 ? b[o + 5] >> (2 * j) : b[o + 6]) & 3));
}
/** Write the 5 points (10 bits each) of one lane at one step. */
export function setMotionPoints(b, step, slot, pts) {
  const o = 190 + 52 * step + 24 + 7 * slot;
  let lo = 0;
  pts.forEach((v, j) => { b[o + j] = (v >> 2) & 0xff; if (j < 4) lo |= (v & 3) << (2 * j); });
  b[o + 5] = lo;
  b[o + 6] = (b[o + 6] & 0xfc) | (pts[4] & 3);
}
export const motionMax = (id) => MOTION_MAX[id] ?? 1023;
export const isSwitchMotion = (id) => id in MOTION_MAX;

// ---------------- small editing widgets ----------------
// A stepper: ◂ value ▸ (click the arrows, Shift = bigger steps, or use the wheel). The value lives at `o` (1 or 2 bytes);
// `mask` limits it to some bits of the byte (the rest are kept).
function stepper(display, { o, n = 1, min = 0, max = 127, big = 10, mask = 0, unit = 1 }) {
  return `<span class="stepper" data-o="${o}" data-n="${n}" data-min="${min}" data-max="${max}" data-big="${big}" data-mask="${mask}" data-unit="${unit}">`
    + '<button type="button" class="sdown" aria-label="Down">◂</button>'
    + `<b>${esc(display)}</b>`
    + '<button type="button" class="sup" aria-label="Up">▸</button></span>';
}
/** A light that switches one bit (Enable, Smooth, step on/off, trigger). */
const bitLight = (label, on, o, bit, tip = '') =>
  `<button type="button" class="bitlight${on ? ' lit' : ''}" data-act="bit" data-o="${o}" data-bit="${bit}"${tip ? ` data-tip="${esc(tip)}"` : ''}><i></i>${esc(label)}</button>`;
// Same layout as the other sections' settings: name, the XD's value in front (fixed column), then the control.
const mrowHtml = (name, inner, diff = null) => `<div class="mrow editrow${diff ? ' diff' : ''}"><span>${esc(name)}</span><span class="cother rowother" data-k="seq ${esc(name)}">${diff ? esc(diff) : ''}</span>${inner}</div>`;

const gateText = (g) => ((g & 0x7f) >= 73 ? 'TIE' : `${Math.round(((g & 0x7f) * 100) / 72)}%`);

function laneGraph(b, s, len) {
  const id = b[175 + 2 * s];
  const smooth = !!(b[174 + 2 * s] & 2);
  const sw = id in MOTION_MAX;
  const max = MOTION_MAX[id] ?? 1023;
  const on = b[182 + 2 * s] | (b[183 + 2 * s] << 8);
  const y = (v) => (96 - (Math.min(v, max) / max) * 92).toFixed(1);
  let shapes = '';
  for (let k = 0; k < 16; k++) {
    const x = k * 100;
    const live = k < len && (on >> k) & 1;
    if (!live) { shapes += `<rect class="loff" x="${x + 2}" y="0" width="96" height="100"/>`; continue; }
    const pts = motionPoints(b, k, s);
    const line = smooth && !sw ? pts.map((v, j) => `${x + j * 25},${y(v)}`).join(' ') : `${x},${y(pts[0])} ${x + 100},${y(pts[0])}`;
    shapes += `<polygon class="lfill" points="${x},100 ${line} ${x + 100},100"/><polyline class="lline" points="${line}"/>`;
  }
  const grid = Array.from({ length: 15 }, (_, k) => `<line class="lsep" x1="${(k + 1) * 100}" y1="0" x2="${(k + 1) * 100}" y2="100"/>`).join('');
  return `<svg class="lgraph" data-s="${s}" viewBox="0 0 1600 100" preserveAspectRatio="none" aria-hidden="true">${grid}${shapes}</svg>`;
}
/** One motion lane: parameter, Enable, Smooth, Clear, the steps it plays on, and its values to draw. */
export function laneHtml(b, s, len) {
  const flags = b[174 + 2 * s], id = b[175 + 2 * s];
  const opts = ['<option value="0">— none —</option>', ...Object.entries(MOTION_IDS).map(([v, n]) => `<option value="${v}"${Number(v) === id ? ' selected' : ''}>${esc(n)}</option>`)];
  if (id && !MOTION_IDS[id]) opts.push(`<option value="${id}" selected>Parameter ${id}</option>`);
  const on = b[182 + 2 * s] | (b[183 + 2 * s] << 8);
  const steps = Array.from({ length: 16 }, (_, k) => `<button type="button" class="lstep${(on >> k) & 1 ? ' lit' : ''}${k >= len ? ' out' : ''}" data-act="bit" data-o="${182 + 2 * s + (k >> 3)}" data-bit="${k & 7}" aria-label="Step ${k + 1}"></button>`).join('');
  return `<div class="lane${id ? '' : ' none'}${id && !(flags & 1) ? ' disabled' : ''}" data-s="${s}"><div class="lhead"><span class="lnum">${s + 1}</span>
    <select class="lparam" data-act="laneParam" data-s="${s}" aria-label="Parameter of lane ${s + 1}">${opts.join('')}</select>
    ${id ? bitLight('Enable', flags & 1, 174 + 2 * s, 0, 'Play this lane') + bitLight('Smooth', flags & 2, 174 + 2 * s, 1, 'Glide between the 5 points of each step (off: one value per step)')
      + `<button type="button" class="lclear" data-act="laneClear" data-s="${s}" data-tip="Clear this lane: no parameter, no values" data-tip-right>Clear</button>` : ''}</div>
    ${id ? `<div class="lsteps" aria-label="Steps this lane plays on">${steps}</div>${laneGraph(b, s, len)}` : '<div class="lgraph empty">Pick a parameter to record motion for it.</div>'}</div>`;
}

const o0 = (k) => 190 + 52 * k;
/** The editor for one step: its notes (up to 8), each with velocity, gate and trigger. */
function stepEditor(b, k) {
  const o = o0(k);
  let rows = '';
  let used = 0;
  for (let v = 0; v < 8; v++) {
    if (!b[o + 8 + v]) continue;
    used++;
    rows += `<div class="nrow"><span class="nlabel">${used}</span>
      ${stepper(noteName(b[o + v] & 0x7f), { o: o + v, min: 0, max: 127, big: 12 })}
      <span class="nkey">vel</span>${stepper(String(b[o + 8 + v]), { o: o + 8 + v, min: 1, max: 127, big: 10 })}
      <span class="nkey">gate</span>${stepper(gateText(b[o + 16 + v]), { o: o + 16 + v, min: 0, max: 73, big: 9, mask: 0x7f })}
      ${bitLight('trig', b[o + 16 + v] & 0x80, o + 16 + v, 7, 'Trigger: start the note on this step (off: a tied note from the step before carries on)')}
      <button type="button" class="ndel" data-act="noteDel" data-k="${k}" data-v="${v}" aria-label="Remove this note" data-tip="Remove this note" data-tip-right>×</button></div>`;
  }
  return `<div class="pgroup stepedit"><h4>Step ${k + 1} <span class="muted">· notes</span></h4>
    ${rows || '<p class="muted small">No notes on this step.</p>'}
    ${used < 8 ? `<button type="button" class="btn nadd" data-act="noteAdd" data-k="${k}">+ Note</button>` : ''}</div>`;
}

function sequenceHtml(b, ob = null, label = '', selStep = null) {
  const on = b[170] | (b[171] << 8);
  const active = String.fromCharCode(b[160], b[161], b[162], b[163]) === 'SEQD' ? 0xffff : (b[162] | (b[163] << 8));
  const motion = b[172] | (b[173] << 8);
  const len = b[166];
  const swing = b[168] - 75; // stored with 75 = no swing (the document says −75~+75; the data says 0~150)
  const RES = ['1/16', '1/8', '1/4', '1/2', '1/1'];
  const was = (fn) => (ob && fn(ob) !== fn(b) ? `${label} ${fn(ob)}` : null);
  const bpm = (x) => `${u16(x, 164) / 10}`;
  const head = [
    mrowHtml('BPM', stepper(bpm(b), { o: 164, n: 2, min: 100, max: 3000, big: 100, unit: 10 }), was(bpm)),
    mrowHtml('Steps', stepper(String(len), { o: 166, min: 1, max: 16, big: 4 }), was((x) => String(x[166]))),
    mrowHtml('Resolution', stepper(pick(RES, b[167]), { o: 167, min: 0, max: 4, big: 1 }), was((x) => pick(RES, x[167]))),
    mrowHtml('Swing', stepper(signed(swing, '%'), { o: 168, min: 0, max: 150, big: 10 }), was((x) => signed(x[168] - 75, '%'))),
    mrowHtml('Default gate', stepper(`${Math.round((b[169] * 100) / 72)}%`, { o: 169, min: 0, max: 72, big: 9 }), was((x) => `${Math.round((x[169] * 100) / 72)}%`)),
  ].join('');
  let cells = '';
  for (let k = 0; k < 16; k++) {
    const o = o0(k);
    const notes = [];
    for (let v = 0; v < 8; v++) if (b[o + 8 + v]) notes.push(noteName(b[o + v] & 0x7f));
    const playing = (on >> k) & 1;
    const cls = [k >= len && 'out', !((active >> k) & 1) && 'inactive', !playing && 'rest', (motion >> k) & 1 && 'motion', selStep === k && 'sel'].filter(Boolean).join(' ');
    const stepDiff = ob && !b.slice(o0(k), o0(k) + 52).every((x, j) => x === ob[o0(k) + j]);
    cells += `<li class="${cls}${stepDiff ? ' diff' : ''}" data-step="${k}"><span class="sn">${k + 1}</span>`
      + `<button type="button" class="son${playing ? ' lit' : ''}" data-act="bit" data-o="${170 + (k >> 3)}" data-bit="${k & 7}" data-tip="Step ${k + 1} on/off" aria-label="Step ${k + 1} on or off"><i></i></button>`
      + `<span class="notes">${playing && notes.length ? notes.map(esc).join('<br>') : '·'}</span></li>`;
  }
  const lanes = [0, 1, 2, 3].map((s) => laneHtml(b, s, len)).join('');
  // What Play needs on the XD (its own sequencer runs on xd500's MIDI clock); app.js marks what the XD has now.
  const note = `<div class="pgroup seqnote"><h4>Play on the XD</h4><p>Play runs the XD's own sequencer on xd500's MIDI clock, so it sounds exactly as on the XD, motion and swing included. It needs two of the XD's global settings:</p>`
    + `<ul><li data-g="17"><b>Clock Source</b> Auto (USB)<span class="gnow"></span></li><li data-g="18"><b>En/Rx Transport</b> On<span class="gnow"></span></li></ul>`
    + `<p class="muted">With both set, PLAY on the XD and Play here also follow each other; otherwise xd500 plays only the notes. Change them in Global settings, here or on the XD.</p>`
    + `<div class="row"><button type="button" class="btn seqcheck" data-tip="Read these settings from the XD now">Check the XD</button><button type="button" class="btn seqglobal" data-tip="Change them from here, in the XD's Global settings">Global settings…</button></div></div>`;
  return `<div class="seqtop"><div class="pgroup mgroup seqhead"><h4>Sequence <button type="button" class="btn seqplay"></button></h4><div class="ctls">${head}</div></div>${note}</div>`
    + `<div class="seqwide"><div class="pgroup steps"><h4>Steps <span class="muted">· click a step to edit its notes</span></h4><ol class="stepgrid">${cells}</ol></div>`
    + `${selStep !== null ? stepEditor(b, selStep) : ''}<div class="pgroup lanes"><h4>Motion <span class="muted">· draw in a lane to set its values</span></h4>${lanes}</div></div>`;
}

/**
 * The panel of one program: [{ id, title, summary, html, diff }].
 * `other` (optional): the same slot's other version ({ bin, label: 'XD' or 'Library' }); controls that differ are
 * marked and show the other value, and `diff` says whether a section has any difference.
 */
export function panelSections(bin, other = null, { selStep = null } = {}) {
  const mine = sections(bin);
  const theirs = other ? sections(other.bin) : null;
  return mine.map((s, k) => {
    if (s.id === 'seq') {
      const diff = !!other && !bin.slice(160, 1022).every((x, j) => x === other.bin[160 + j]);
      return {
        id: s.id, title: s.title, summary: s.summary, diff,
        html: s.seq ? sequenceHtml(bin, other?.bin, other?.label, selStep) : '<p class="muted small">This program holds no sequence data.</p>',
      };
    }
    // Pair each control with the one of the same name in the same group of the other version.
    const lookup = new Map();
    theirs?.[k].groups.forEach((g) => g.controls.forEach((c) => lookup.set(`${g.title}/${c.name}`, c)));
    let diff = false;
    const html = s.groups.map((g) => `<div class="pgroup ${g.cls}"><h4>${esc(g.title)}${g.cls === 'off' ? ' <em>off</em>' : ''}</h4><div class="ctls">${g.controls.map((c) => {
      const oc = lookup.get(`${g.title}/${c.name}`);
      if (oc && !sameControl(c, oc)) diff = true;
      return controlHtml(c, oc ? { c: oc, label: other.label } : null);
    }).join('')}</div></div>`).join('');
    return { id: s.id, title: s.title, summary: s.summary, html, diff };
  });
}

/** The html of the control whose value lives at offset `o` (to redraw one control while it is being turned). */
export function controlHtmlAt(bin, o) {
  for (const sec of sections(bin)) {
    for (const g of sec.groups || []) {
      const c = g.controls.find((x) => x.at && x.at.o === o);
      if (c) return controlHtml(c);
    }
  }
  return '';
}
/** Write a control's value into program data (a copy is up to the caller). */
export function writeControl(bin, at, value) {
  if (at.n === 2) { bin[at.o] = value & 0xff; bin[at.o + 1] = (value >> 8) & 0xff; } else bin[at.o] = value;
}
export const readControl = (bin, at) => (at.n === 2 ? u16(bin, at.o) : bin[at.o]);

// What a motion value means, for the readout while drawing a lane.
const MOTION_NAMES = {
  17: { 1: 'ARP', 2: 'CHORD', 3: 'UNISON', 4: 'POLY' }, 18: WAVES, 19: FEET, 22: WAVES, 23: FEET, 26: ['OFF', 'ON'], 27: ['OFF', 'ON'],
  29: ['NOISE', 'VPM', 'USER'], 30: NOISES, 31: VPMS, 45: PCT3, 53: ['CUTOFF', 'PITCH 2', 'PITCH'], 54: WAVES, 55: ['1-SHOT', 'NORMAL', 'BPM'],
  58: ['CUTOFF', 'SHAPE', 'PITCH'], 59: ['OFF', 'ON'], 68: ['OFF', 'ON'], 72: ['OFF', 'ON'],
};
/** { name, value } of a motion lane's parameter at value v. */
export function motionReadout(id, v) {
  const name = MOTION_IDS[id] ?? `Parameter ${id}`;
  if (MOTION_NAMES[id]) return { name, value: MOTION_NAMES[id][v] ?? String(v) };
  if (id === 20 || id === 24) return { name, value: signed(pitchCents(v), ' ct') };
  if (id === 52) return { name, value: signed(egInt(v), '%') };
  return { name, value: String(v) };
}
