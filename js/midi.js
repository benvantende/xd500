// Talking to the minilogue xd over USB with the browser's Web MIDI API.
// Needs Chrome/Chromium/Edge/Opera, or Firefox with its MIDI site permission.
// The page must be served from localhost or https.

import {
  identityRequest, parseIdentity, programRequest, parseProgramDump, globalRequest, parseGlobalDump,
  currentProgramDump, programDump, parseStatus, pack7, tuningRequest, tuningDump, parseTuningDump, globalDump,
  TUNING_DEVICES,
} from './sysex.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isXd = (port) => /minilogue\s*xd/i.test(port.name || '');

export class MinilogueXD {
  constructor() {
    this.access = null;
    this.input = null;
    this.output = null;
    this.channel = 0;
    this.version = '';
    this.tuningDevice = null; // which header the synth answers scale/octave requests on
    this.trace = [];          // recent sysex traffic, for working out problems: { t, dir, port, len, head }
    this.waiters = new Set();
    this.onchange = () => {};
  }

  get connected() { return !!(this.input && this.output && this.output.state === 'connected'); }
  get label() { return this.connected ? 'XD' : ''; }

  /** Find the synth: ask every MIDI output who it is, starting with ports named "minilogue xd". */
  async connect() {
    if (!navigator.requestMIDIAccess) {
      throw new Error('This browser has no Web MIDI. Use Chrome or Chromium (Firefox needs its MIDI permission).');
    }
    if (!window.isSecureContext) throw new Error('Web MIDI only works on localhost or https.');
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: true });
    } catch (err) {
      throw new Error('MIDI access was refused. Allow "MIDI devices" with sysex for this site and try again.');
    }
    this.access.onstatechange = () => {
      if (this.output && this.output.state !== 'connected') this.disconnect();
      this.onchange();
    };

    const inputs = [...this.access.inputs.values()];
    const outputs = [...this.access.outputs.values()].sort((a, b) => isXd(b) - isXd(a));
    for (const input of inputs) input.onmidimessage = (e) => this.receive(e.data, input);

    for (const output of outputs) {
      const reply = await this.request(output, identityRequest(), (m) => parseIdentity(m), isXd(output) ? 1500 : 400)
        .catch(() => null);
      if (reply) {
        this.output = output;
        this.input = reply.from;
        this.channel = reply.value.channel;
        this.version = reply.value.version;
        // Keep listening on every port of the XD (it has two); drop other gear.
        for (const input of inputs) if (input !== this.input && !isXd(input)) input.onmidimessage = null;
        this.onchange();
        return { input: this.input.name, output: output.name, channel: this.channel, version: this.version };
      }
    }
    for (const input of inputs) input.onmidimessage = null;
    const names = outputs.map((o) => o.name).join(', ') || 'none';
    throw new Error(`No XD answered. MIDI outputs found: ${names}. Is it switched on and connected by USB?`);
  }

  disconnect() {
    for (const t of this.playTimers || []) clearTimeout(t);
    this.playTimers = [];
    this.playing = false;
    if (this.playDone) { const d = this.playDone; this.playDone = null; d(); }
    if (this.access) for (const input of this.access.inputs.values()) input.onmidimessage = null;
    this.input = this.output = null;
    for (const w of this.waiters) w.reject(new Error('Disconnected'));
    this.waiters.clear();
    this.onchange();
  }

  /** Remember a sysex message (not notes, clock etc.) for the trace. */
  note(dir, data, port) {
    if (data[0] !== 0xf0) return;
    const head = [...data.subarray ? data.subarray(0, 14) : data.slice(0, 14)].map((b) => b.toString(16).padStart(2, '0')).join(' ');
    this.trace.push({ t: Date.now(), dir, port: port?.name || '?', len: data.length, head });
    if (this.trace.length > 400) this.trace.splice(0, this.trace.length - 400);
  }

  /** The trace since time `since` as text lines. */
  traceText(since = 0) {
    return this.trace.filter((e) => e.t >= since).map((e) => {
      const d = new Date(e.t);
      const time = `${d.toTimeString().slice(0, 8)}.${String(d.getMilliseconds()).padStart(3, '0')}`;
      return `${time} ${e.dir === 'out' ? '→ XD ' : '← XD '} ${String(e.len).padStart(4)} bytes  ${e.head}${e.len > 14 ? ' …' : ''}  [${e.port}]`;
    }).join('\n');
  }

  receive(data, from) {
    // Clock, Start, Continue and Stop from the XD (its own sequencer running): to onRealtime, not to the trace.
    if (data[0] >= 0xf8) { if (data[0] !== 0xfe && this.onRealtime) this.onRealtime(data[0]); return; }
    this.note('in', data, from);
    // Control changes and program changes from the XD's own panel (on its global channel) go to onControl.
    const kind = data[0] & 0xf0;
    if ((kind === 0xb0 || kind === 0xc0) && (data[0] & 0x0f) === (this.channel & 0x0f) && this.onControl) {
      this.onControl(data);
      return;
    }
    for (const w of [...this.waiters]) {
      const value = w.match(data);
      if (value) {
        this.waiters.delete(w);
        clearTimeout(w.timer);
        w.resolve({ value, from });
        return;
      }
      // An error status while we wait for a reply ends the wait.
      const st = parseStatus(data);
      if (st && !st.ok && w.acceptErrors) {
        this.waiters.delete(w);
        clearTimeout(w.timer);
        w.reject(new Error(`XD replied: ${st.text}`));
        return;
      }
    }
  }

  /** Send a message and wait for the first reply that `match` accepts. */
  request(output, msg, match, timeout = 2000) {
    return new Promise((resolve, reject) => {
      const w = { match, resolve, reject, acceptErrors: output === this.output };
      w.timer = setTimeout(() => { this.waiters.delete(w); reject(new Error('No reply from the XD (timeout)')); }, timeout);
      this.waiters.add(w);
      this.note('out', msg, output);
      output.send(msg);
    });
  }

  async ask(msg, match, timeout = 2000, retries = 2) {
    if (!this.connected) throw new Error('Not connected');
    for (let attempt = 0; ; attempt++) {
      try {
        return (await this.request(this.output, msg, match, timeout)).value;
      } catch (err) {
        if (attempt >= retries || /XD replied|Disconnected/.test(err.message)) throw err;
        await sleep(100);
      }
    }
  }

  /** Read one program (0–499) from the synth's memory → 1024-byte Uint8Array. */
  async readProgram(n) {
    const r = await this.ask(programRequest(this.channel, n), (m) => {
      const p = parseProgramDump(m);
      return p && p.number === n ? p : null;
    });
    if (r.bin.length !== 1024) throw new Error(`Program ${n + 1}: got ${r.bin.length} bytes instead of 1024`);
    return r.bin;
  }

  /** Read the global settings → { bin, favorites } */
  async readGlobal() {
    const g = await this.ask(globalRequest(this.channel), (m) => parseGlobalDump(m), 2000, 1);
    this.lastGlobal = g; // writeGlobal only accepts a changed copy of exactly this
    return g;
  }

  /**
   * Store a program in memory slot n (0–499). This overwrites the slot on the synth.
   * Resolves when the synth confirms ("data load completed"); rejects on an error reply or timeout.
   * Not retried automatically: the caller reads the slot back to check it.
   */
  async writeProgram(n, bin) {
    if (bin.length !== 1024) throw new Error(`Program for slot ${n + 1} is ${bin.length} bytes, not 1024`);
    await this.ask(programDump(this.channel, n, bin), (m) => {
      const st = parseStatus(m);
      return st && st.ok ? st : null;
    }, 5000, 0);
  }

  /**
   * Read user scale/octave n (0–5) → Uint8Array (384 / 36 bytes).
   * Tries the xd's own header first and, if the synth doesn't answer, the variant from Korg's document.
   */
  async readTuning(kind, n) {
    const size = kind === 'scale' ? 384 : 36;
    const order = this.tuningDevice ? [this.tuningDevice] : TUNING_DEVICES;
    let lastErr;
    for (const device of order) {
      try {
        const r = await this.ask(tuningRequest(this.channel, kind, n, device), (m) => {
          const t = parseTuningDump(m);
          return t && t.kind === kind && t.number === n ? t : null;
        }, 1500, 1);
        if (r.bin.length !== size) throw new Error(`User ${kind} ${n + 1}: got ${r.bin.length} bytes instead of ${size}`);
        this.tuningDevice = device;
        return r.bin;
      } catch (err) {
        if (!/timeout/.test(err.message)) throw err; // it answered, but not as expected: say that, don't mask it
        lastErr = err;
      }
    }
    throw lastErr;
  }

  /** Store user scale/octave n (0–5) on the synth. Resolves on the synth's "data load completed". */
  async writeTuning(kind, n, bin) {
    await this.ask(tuningDump(this.channel, kind, n, bin, this.tuningDevice || TUNING_DEVICES[0]), (m) => {
      const st = parseStatus(m);
      return st && st.ok ? st : null;
    }, 5000, 0);
  }

  /**
   * Store the global settings with new favourites. Deliberately strict, because this message replaces ALL
   * global settings on the XD: `bin` must be the data from the last readGlobal() with nothing changed except
   * the 16 favourites (bytes 28–59), and xd500 must be able to rebuild the XD's own message byte for byte.
   * (Korg documents 63 bytes; a real XD may send another length, so the length is taken from the XD.)
   */
  // `may(i)`: which bytes may differ from what was read (default: the 16 favourites, 28–59). `what` names it in errors.
  async writeGlobal(bin, { may = (i) => i >= 28 && i <= 59, what = 'Favourites' } = {}) {
    const last = this.lastGlobal;
    const fail = (why) => { throw new Error(`${what} not sent: ${why}. Nothing was changed on the XD.`); };
    if (!last) fail('the global settings were not read first');
    const size = `${last.bin.length} bytes, ${last.packed.length} in the message`;
    if (String.fromCharCode(...last.bin.subarray(0, 4)) !== 'GLOB' || last.bin.length < 60) fail(`unexpected global settings (${size})`);
    if (bin.length !== last.bin.length) fail(`size changed (${bin.length} instead of ${last.bin.length} bytes)`);
    if (bin.some((b, i) => !may(i) && b !== last.bin[i])) fail(`something else differs (byte ${bin.findIndex((b, i) => !may(i) && b !== last.bin[i])})`);
    const again = pack7(last.bin);
    if (again.length !== last.packed.length || again.some((b, i) => b !== last.packed[i])) fail(`could not reproduce the XD's own data (${size})`);
    await this.ask(globalDump(this.channel, bin), (m) => {
      const st = parseStatus(m);
      return st && st.ok ? st : null;
    }, 5000, 0);
  }

  /** Play a program without storing it (edit buffer). Resolves when the synth confirms. */
  async audition(bin) {
    await this.ask(currentProgramDump(this.channel, bin), (m) => {
      const st = parseStatus(m);
      return st && st.ok ? st : null;
    }, 2000, 0);
  }

  /** Select program n (0–499) on the XD, like turning its program knob (needs "MIDI Rx Prog Chg" on, the default). */
  selectProgram(n) {
    const ch = this.channel & 0x0f;
    this.output.send([0xb0 | ch, 0x00, 0x00]);
    this.output.send([0xb0 | ch, 0x20, Math.floor(n / 100)]);
    this.output.send([0xc0 | ch, n % 100]);
  }

  /** Stop whatever perform() is playing. */
  hush() {
    // Stop the XD's sequencer: the one xd500 clocks, or the one the XD started itself (PLAY on the XD)
    if (this.clockTimer || this.xdRunning) { if (this.clockTimer) clearInterval(this.clockTimer); this.clockTimer = null; this.xdRunning = false; if (this.connected) this.output.send([0xfc]); }
    for (const t of this.playTimers || []) clearTimeout(t);
    if (this.onStep) { const f = this.onStep; this.onStep = null; f(null); }
    this.playTimers = [];
    if (this.connected) {
      const ch = this.channel & 0x0f;
      for (const note of this.sounding || []) this.output.send([0x80 | ch, note, 0x40]);
    }
    this.sounding = new Set();
    this.playing = false;
    const done = this.playDone;
    this.playDone = null;
    if (done) done();
  }

  /**
   * Play notes on the XD: the sequence from sequenceOf() round and round until hush(), or without one a single
   * middle C. Resolves when it has stopped.
   */
  // Options: `source()` gives the sequence again at the start of every pass (so edits are heard while it loops);
  // `onStep(k)` is told which step (0–15) starts sounding, and null when it stops.
  /**
   * Run the XD's own sequencer (the program in its edit buffer) by sending MIDI clock: Start, then 24 ticks per
   * quarter note at the tempo `bpm()` gives (asked again all the time, so a BPM change is followed), until hush()
   * sends Stop. The XD plays its sequence as it would itself: motion, swing, gate, ARP and all. It needs the XD's
   * GLOBAL "Clock Source" on Auto (USB) or Auto (MIDI), its default. `onStep(n)`: the n-th step since Start begins.
   * Ticks are sent with timestamps a little ahead (Web MIDI keeps them exact), so the tempo doesn't wobble.
   */
  runClock({ bpm, ticksPerStep, onStep = null }) {
    this.hush();
    this.onStep = onStep;
    this.playing = true;
    const finished = new Promise((resolve) => { this.playDone = resolve; });
    const ahead = 60; // ms of ticks sent in advance: also the most a Stop can lag behind
    let tick = 0;
    let next = performance.now() + 30;
    this.output.send([0xfa], next - 1); // Start
    const fill = () => {
      if (!this.connected) return this.hush();
      const until = performance.now() + ahead;
      while (next < until) {
        if (tick % ticksPerStep() === 0 && this.onStep) {
          const n = tick / ticksPerStep();
          const t = setTimeout(() => { this.playTimers = this.playTimers.filter((x) => x !== t); if (this.onStep) this.onStep(n); }, Math.max(0, next - performance.now()));
          this.playTimers.push(t);
        }
        this.output.send([0xf8], next);
        tick++;
        next += 60000 / (Math.min(300, Math.max(10, bpm() || 120)) * 24);
      }
    };
    fill();
    this.clockTimer = setInterval(fill, 20);
    return finished;
  }

  /** Control changes on the global channel (live edits that the XD takes without stopping a held note). */
  sendCC(list) {
    const ch = this.channel & 0x0f;
    for (const [cc, v] of list) this.output.send([0xb0 | ch, cc, v & 0x7f]);
  }

  perform(seq, { source = null, onStep = null } = {}) {
    this.hush();
    this.onStep = onStep;
    const ch = this.channel & 0x0f;
    this.playing = true;
    const at = (ms, fn) => { const t = setTimeout(() => { this.playTimers = this.playTimers.filter((x) => x !== t); if (this.connected) fn(); }, ms); this.playTimers.push(t); };
    const noteOn = (note, vel) => { if (this.sounding.has(note)) this.output.send([0x80 | ch, note, 0x40]); this.sounding.add(note); this.output.send([0x90 | ch, note, vel]); };
    const noteOff = (note) => { if (this.sounding.delete(note)) this.output.send([0x80 | ch, note, 0x40]); };
    const finished = new Promise((resolve) => { this.playDone = resolve; });
    if (!seq) {
      at(0, () => noteOn(60, 100));
      at(1200, () => noteOff(60));
      at(1650, () => this.hush());
      return finished;
    }
    // One pass is scheduled at a time, each starting where the last one ended so the tempo doesn't drift.
    let start = performance.now();
    const pass = () => {
      const s = (source && source()) || seq;
      const step = s.stepSeconds * 1000;
      const loop = s.steps.length * step;
      const base = start - performance.now();
      s.steps.forEach((notes, k) => {
        if (this.onStep) at(base + k * step, () => this.onStep && this.onStep(s.index ? s.index[k] : k));
        for (const x of notes) {
          at(base + k * step, () => noteOn(x.note, x.velocity));
          at(base + k * step + Math.max(step * x.gate - 5, 30), () => noteOff(x.note));
        }
      });
      start += loop;
      at(start - performance.now() - 20, pass);
    };
    pass();
    return finished;
  }
}
