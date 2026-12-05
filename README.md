<h1><picture><source media="(prefers-color-scheme: dark)" srcset="icons/wordmark-dark.png"><img alt="xd500" src="icons/wordmark-light.png" width="200"></picture></h1>

**Korg Minilogue XD Library Manager**

A web-based library manager for the **KORG minilogue xd**. Plain HTML, CSS and JavaScript — no frameworks, no build step, no dependencies. Everything runs in your browser; nothing is uploaded anywhere.

**Open xd500: [benvantende.github.io/xd500](https://benvantende.github.io/xd500/)** (a Chromium-based browser such as Chrome, Chromium, Edge, Opera or Vivaldi; nothing to install).

**New here? Read the [manual](MANUAL.md):** a step-by-step guide for XD owners, with a chapter for developers at the end.

The brand pictures (`icons/wordmark-*.png`, `icons/lockup-*.png`) are made by `tools/make_logo.py` from `icons/logomark.svg` and the bundled Montserrat.

## Status: 1.0.0 beta 2

xd500 manages and edits the sounds of a KORG minilogue xd ("the XD") from the browser. It is tested on a real XD (firmware 2.10) on Linux with Chromium. Feedback and bug reports are welcome; the Log (copy as text, with Details) is the most useful thing to include.

**Library**
- Open, edit and save a full library (`.mnlgxdlib`, the same files Korg's Sound Librarian uses) — saving an unchanged library reproduces it byte for byte
- Drag & drop to reorder (Insert or Swap), several at once; Alt-drop copies. Free slots (Init Program) are shown dashed
- Rename, Programmer and Comment (kept in the library file; the XD doesn't store them), favourites (16), duplicates and differences filters, search
- Tray for program files and sound packs (`.mnlgxdprog`, `.mnlgxdpreset`), and a Presets menu for sound sets in your presets folder
- Undo / redo for everything; locked slots that xd500 never overwrites

**The XD**
- Connect over USB (Web MIDI), Pull all programs, favourites and tunings, see the XD's state in its own view (Library | XD) and compare
- Send only what changed, with a backup first and a read-back check; Backups and Snapshots menus to go back
- Selecting a slot switches the XD to it; ▶ plays a program's sequence on the XD's own sequencer (MIDI clock), ♪ plays a note
- User oscillators and effects: read, back up, restore, load unit files, clear
- Global settings: read, change and write the XD's GLOBAL settings (with Undo)

**Panel (sound editor)**
- All sections of the XD as sliding cards: knobs, switches, menu settings, effects, program settings, sequencer with steps and motion lanes, arpeggiator
- Edits are heard live on the XD; the XD's own knobs move the screen knobs
- Laid out like the XD: switches read top to bottom as its levers, the Voice card in its column order, a TEMPO knob
- Drag or wheel knobs, switches and lists; Shift for fine steps; double-click a knob to put it back
- Per sound: snapshots 1–3, Revert, Save, Save to slot

Web MIDI needs a Chromium-based browser (Chrome, Chromium, Edge, Opera, Vivaldi…) or Firefox with its MIDI permission, and the page must run on `localhost` or https. Allow "MIDI devices" when the browser asks. For ▶ to run the XD's sequencer, set its GLOBAL Clock Source to Auto (USB) and En/Rx Transport to On (xd500 can do that for you in Global settings).

## Not yet checked on a real XD

- **Global settings → Master tune and Transpose:** shown as signed values (−50…+50 cents, −12…+12); how the XD stores negative values is assumed, not confirmed. Check them against the XD's own display before relying on them.
- **Writing user scales and octaves (tunings)** to the XD.

## Run it locally

```sh
./serve.sh          # http://localhost:8151, opens your browser
./serve.sh 8080     # another port
```

ES modules and Web MIDI need a web server on localhost (opening `index.html` directly won't work). `serve.sh` also tells the browser not to cache, so you always run the latest files. xd500 keeps its own port (8151) because an installed PWA belongs to its address; don't share it with other projects.

## Install as an app (PWA)

With xd500 open (at its web address or with `./serve.sh`), a Chromium-based browser shows an install button in the address bar. Installed, xd500 gets its own window and icon, works without the server (it uses the last files it fetched), and can be set as the app that opens `.mnlgxdlib`, `.mnlgxdprog` and `.mnlgxdpreset` files. While the server runs you always get the newest files.

## Version

The version is `YYYYMMDD.N`: the date of the change plus a counter that starts at 1 each day (`20261123.1`, `20261123.2`, … `20261124.1`). It's shown next to the logo and in the browser tab, and lives in `js/version.js` plus the `xdlib-version` meta tag in `index.html` (they must match; `node test/version.mjs` checks) — update both, and the table below, with every change. This scheme runs until version 1.0.0.

| Version | Milestone |
|---|---|
| 20261123.1 | v0.2 — connect, pull, play on synth; `serve.sh`; date versions |
| 20261123.2 | PWA: installable, works offline, opens Korg files when installed |
| 20261123.3 | Fix: firmware version showed as 10.02 instead of 2.10 |
| 20261123.4 | Reconnects to the synth by itself after a reload (once MIDI access is allowed) |
| 20261123.5 | Notifications more visible: top centre, larger, longer on screen, click to close |
| 20261123.6 | Update notice: shows when a newer version is available, with Reload; confirms the new version after reloading |
| 20261123.7 | v0.3: **Send to synth** — backup first, list of changed slots, writes only those, reads them back to check |
| 20261123.8 | Send: re-checks a slot that reads back different, and saves a check file with the differing bytes |
| 20261123.9 | Send only the selected programs ("Send 1 selected"), or all changes when nothing is selected. Reads the whole synth only once per session; before writing it backs up just the slots it overwrites |
| 20261123.10 | The program calls the synth **XD** everywhere (Connect XD, Pull from XD, Play on XD …) |
| 20261123.11 | Status bar with the next step (Send changes / Save library / Pull from XD); with the XD connected, the slot dot means "differs from the XD, not sent yet" |
| 20261123.12 | Hint under Programmer/Comment: these live in the library file only; the XD doesn't store them |
| 20261123.13 | Before-send backups go into a `before-send` subfolder of the backup folder; xd500 keeps the 10 most recent and moves older ones out of the main folder |
| 20261123.14 | Your library file (e.g. `bens-xd.mnlgxdlib`): xd500 reopens it on start, Save writes straight into it (Shift-click Save = save as) — keeps Programmer/Comment across pulls via Compare |
| 20261123.15 | Programmer/Comment for several programs at once: select them, type once; differing values show "(mixed)" and are kept unless you change them |
| 20261123.16 | Montserrat for program names, logo and headings (bundled in `fonts/`, SIL Open Font License) |
| 20261123.17 | Favourites blocks back in the original font |
| 20261123.18 | The whole right column (program details, favourites, tray) back in the original fonts; Montserrat stays for the grid, logo and dialogs |
| 20261123.19 | Pull dialog: "Compare with open library" is the default; it explains that New library comes without Programmer, Comment and tunings |
| 20261123.20 | Save and Save as icon buttons with tooltips (Save shows which file it writes to); undo/redo tooltips |
| 20261124.1 | Lucide icons (same set as 12card) on Open, Save, Save as, Undo, Redo, Pull, Send, Export, Copy to tray and Play; name in LICENSE corrected to Ben van 't Ende; serve.sh also works when started through a link |
| 20261124.2 | Safeguard: if the page and the code are different versions (a reload during an update), xd500 reloads once instead of breaking |
| 20261124.3 | Tooltip on the duplicates checkbox |
| 20261124.4 | v0.4: **favourites and tunings** — pulled, compared, sent (with backup and read-back); Tunings panel; **locked slots** (L) kept in `xdlib-settings.json` |
| 20261124.5 | **Log** card under the status bar: every notification with date and time, today's by default, earlier days on request, copy as text. When the user scales/octaves can't be read, the entry carries the MIDI messages as Details. Pull counts programs as n / 500 again |
| 20261124.6 | Fix: user scales/octaves are now read from the XD (the XD sends this data plain, not 7-bit packed — found with the log's MIDI details) |
| 20261124.7 | Log opens over the content (click outside or Esc closes it); its eraser clears the view without deleting ("show all" brings entries back). Rename by clicking the name of the selected slot, or the name at the top of the Program panel. Explanations for Programmer/Comment and Tunings moved into ⓘ tooltips. Tooltips restyled to match the notifications |
| 20261124.8 | Fix: sending favourites failed with "Global data looks wrong". xd500 now takes the size of the global settings from the XD itself, changes only the favourites and first checks it can rebuild the XD's own data exactly |
| 20261124.9 | Right column: Favourites, Tunings and Tray fold away (click the heading). Opening one folds the others unless they're pinned; dragging over a folded section opens it. Program stays open |
| 20261124.10 | Send: "Also save <your library>" in the confirmation (on by default, remembered), so the file doesn't fall behind the XD. Favourites and Tray hints moved into ⓘ tooltips |
| 20261124.11 | **User oscillators and effects, step 1 (read-only):** the chip button next to Pull lists what is in the XD's 48 user slots and backs the units up to `units/xd-units-….zip` (one `.syx` per unit, exactly as the XD sent it, plus an index). Unit files (`.mnlgxdunit`, `.prlgunit`) can be opened to see what they are. Loading and clearing come next |
| 20261124.12 | Fix: the user slots read as empty. The XD puts an extra byte before its data that Korg's document doesn't mention; found from the Log and now tested against the real replies (`test/units.mjs`) |
| 20261124.13 | Right column: pinned sections stay open; unpinned ones stay closed, open while you use them (click the heading or drag something over) and close by themselves afterwards. Units view: empty user slots shown as "empty" |
| 20261124.14 | Right-column sections glide open and shut instead of snapping |
| 20261124.15 | Program panel: Export, Copy and Play as short buttons on one row, full text in their tooltips |
| 20261124.16 | Fix: tooltips of Export / Copy / Play were cut off at the edge of the right column |
| 20261124.17 | **User units, step 2:** click a slot for its details (size, platform, parameters); **Load file…** puts a `.mnlgxdunit` / `.prlgunit` or a backed-up `.syx` into it, **Clear** empties it, **Save** writes it as `.syx`. A used slot is backed up to `units/before-change/` before it is replaced or cleared; after loading the slot is read back and compared. The first load goes into an empty slot and finds out how the XD wants units sent |
| 20261124.18 | **Play really plays:** the program is put on the XD and its stored sequence runs once through (notes only), or a middle C sounds when it has none; Play becomes Stop while it sounds. When the XD already holds that program in that slot, the XD switches to it so the display shows the right number. Units view: no sideways scrollbar |
| 20261124.19 | Fix: sequences stored with the older 'SEQD' header (most programs) were not found, so Play only gave a note. Two play buttons on one row: ♪ a note, ▶ the program's sequence (Space); the one that sounds becomes Stop. Units: the write format the XD accepted is now tried first |
| 20261124.20 | The sequence loops until you stop it; pressing play on another program switches to that one |
| 20261124.21 | While something plays, a Stop with the program's name sits in the top bar, so it can be stopped from anywhere (also Esc) |
| 20261124.22 | Top-bar Stop removed again (Esc still stops, and playing another program switches) |
| 20261124.23 | **Restore a units backup:** pick an `xd-units-….zip`; xd500 compares it with the XD and lists what would be loaded or replaced (ticked) and which units on the XD aren't in the backup (left alone unless ticked, or "Make the XD exactly like this backup"). The present units are saved to a `…-before-restore.zip` first; each slot is read back after writing; it can be stopped between units |
| 20261124.24 | Renamed to **xd500** (was xdlib). "Minilogue XD library manager" is now a line after the file name instead of part of the name. Stored settings, the log and `xdlib-settings.json` keep their names, so nothing is lost. The message line in the units view now looks like the other notifications |
| 20261124.25 | Renaming or moving the backup folder or the library file no longer leaves xd500 stuck: it notices, forgets the old place and asks for the folder (or says to open the library once) |
| 20261124.26 | Top bar: app icon, **xd500**, then "Minilogue XD library manager" in bold, then version and file |
| 20261124.27 | **Sound packs:** free slots (empty "Init Program") are shown dashed; programs dragged from the tray onto a free slot fill only the free slots from there on, never a used one. Sounds from a pack get "From <pack>" as Comment and the pack's author (if it names one) as Programmer, where those are empty |
| 20261124.28 | **Presets** button: lists the files in the `presets` folder next to your backups (factory presets first); choosing one puts its sounds in the tray. Program panel shows voice mode, VCO 1/2 wave, multi engine and joystick assign (the XD has a joystick where the first minilogue had a slider). Favourite and tuning tiles use the common tooltip. Tray folds away by default. New icon in the 12card style; tagline "Korg Minilogue XD Library Manager" |
| 20261124.29 | **Clear** button next to the lock: the selected slots become empty Init Programs (undo works, the XD changes only when you send). The Log glides open and shut like the sections. Clearer wording when a sequence plays |
| 20261124.30 | Pull first asks when xd500 has changes that aren't on the XD yet: **Send first**, **Save first** or **Pull anyway** (keeps a copy in before-send/, and undo works) |
| 20261124.31 | **Snapshots**: keep the whole library under a name (in xd500-files/snapshots, as a normal .mnlgxdlib) and go back to one later; going back is one step that undo reverses, locked slots stay as they are |
| 20261124.32 | **Panel** (step 1 of the sound editor, view only): the selected program or tray sound as the XD's front panel — knob positions, switches, effects, menu settings and the sequence — in sections that slide open. The library becomes a list on the left (P toggles) |
| 20261125.1 | Panel: the Sequencer card shows the **4 motion lanes** (parameter, Enable, Smooth, the values per step, aligned with the 16 steps). For more panel room the list on the left can be made narrow (slot numbers only) and the right column folded away (buttons at both ends of the panel header) |
| 20261125.2 | Notifications always show in full, on top of the Log bar |
| 20261125.3 | Arrow keys walk through the slots (in the grid by row, in the panel's list one by one); Shift+arrow extends the selection |
| 20261125.4 | Tooltips of the panel header and of the section pins stay inside the window |
| 20261125.5 | Programmer · Comment folds inside the Program section, with a pin like the other sections |
| 20261125.6 | xd500 remembers what was on the XD at the last pull or send (also after a reload or reconnect), so the bar and the • marks keep comparing, with the time it was read. "Pull from the XD…" only shows when the XD was never read |
| 20261125.7 | **Library \| XD** switch: see the 500 slots as the XD held them at the last read (read-only, with the time and Pull again). Slots that differ are marked in both views and name the other version; a **differences** filter shows only those. In the Panel, controls that differ show the other version's value |
| 20261125.8 | Compact toolbar: Pull, Presets, Snapshots, Open and Panel as icon buttons, the filters as ≡ and • toggles, all with tooltips. The XD view's note floats over the grid and fades out after a few seconds; an amber line along the top of the grid shows the XD view stays on |
| 20261125.9 | **Panel step 2 begins: control the sound.** Turn knobs (drag up/down or the wheel; Shift = fine), click switch positions and LEDs: the program in the library changes (undo works) and a connected XD plays it at once from its edit buffer (stored only when you Send). Lock as small as Clear; the Voice card stacks like the XD; no firmware number shown |
| 20261125.10 | Panel cards: each open card takes the width its content needs, from the left; when the row is full, the last open card is cut off (fold one or widen the window). Knobs 10% smaller |
| 20261125.11 | Panel: Sync, Ring and Cross mod in their own block below VCO 2 |
| 20261125.12 | Panel: coloured dials like the TASCAM Model Manager's, each section its own colour (also its switches, LEDs, headings and strip) |
| 20261125.13 | Panel: Voice grey, Effects salmon; switch and on/off lights white with a faint glow |
| 20261125.14 | Panel: dial values in a small backlit window (like the TASCAM Model Manager's readouts), and every control and block a fixed size, so nothing moves while you turn a knob |
| 20261125.15 | Dark-mode override: Dark Reader and similar extensions leave xd500 alone (it is dark already), so colours show as designed |
| 20261125.16 | The XD's value in a value window slides in and out instead of appearing at once. The lights glow a little more |
| 20261125.17 | Panel, Multi engine: Shape and Shift+Shape in their own block below Type and Select; all its blocks the same small width |
| 20261125.18 | Values in the panel's windows white, without glow |
| 20261125.19 | **Sequencer editing** in the Panel: BPM, steps, resolution, swing and default gate; steps on/off; a step's notes (note, velocity, gate, trigger; add/remove); motion lanes: parameter, Enable, Smooth, Clear, which steps they play on, and drawing their values. Undo works; a connected XD plays the result from its edit buffer |
| 20261125.20 | Sequencer: Play/Stop in the Sequence block, the sounding step lights up, edits are heard on the next pass; the motion dot moved to the step's bottom right. **Revert** in the Panel: a sound back to how it was before your changes there (undo works) |
| 20261125.21 | Sequencer: no needless scrollbar (hidden tooltips took up room) |
| 20261125.22 | Tooltips in the Panel float above everything, so the cards no longer cut them off |
| 20261125.23 | Drawing a motion lane shows the value under the pointer in a small backlit readout (step, parameter, value) |
| 20261125.24 | Panel: effect type and sub types (and the multi engine's Select) are now choices you can pick; in the effects blocks the dials sit on their own row |
| 20261125.25 | Effects card: its three blocks one small, equal width (no empty space on the right) |
| 20261125.26 | Effects blocks each as wide as they need: Delay and Reverb narrower than Mod FX |
| 20261125.27 | Panel: all Settings can be changed (multi engine, filter, EG/LFO, program settings: joystick, bend, aftertouch, micro tuning, scale key, tuning, transpose, portamento, level, CV in) with ◂ ▸ or a list. Voice Depth window wider |
| 20261125.28 | **The XD's own panel drives xd500:** with the Panel open on a library slot, turning a knob or flipping a switch on the XD changes that sound here too (undo and Revert work); choosing a program on the XD selects its slot |
| 20261125.29 | Settings: the XD's value has its own place in front of the control and fades in slowly, so nothing jumps |
| 20261125.30 | Panel, Voice: Arpeggiator gate and rate (dimmed unless the voice mode is ARP) |
| 20261125.31 | Panel: the changed dot sits above a section's title, so the title no longer moves |
| 20261125.32 | Panel, Mixer · Filter: narrower Settings block |
| 20261125.33 | Panel: larger stepper arrows |
| 20261125.34 | Panel, Voice: narrower Arpeggiator block |
| 20261125.35 | Panel: every settings block only as wide as its own content |
| 20261125.36 | Panel, Multi engine: Settings keeps one width when switching type |
| 20261125.37 | Status bar: fixed height, smaller button |
| 20261125.38 | Panel, Sequencer: the XD's values in front of the settings, as in the other sections |
| 20261125.39 | Panel: the toolbar hides Insert/Swap and the ≡ / • filters, which do nothing there |
| 20261125.40 | Toolbar: what works in both views first; the grid-only items last and only made invisible in the Panel, so nothing shifts |
| 20261125.41 | Top bar: the toolbar always on its own line under the title |
| 20261126.1 | Panel header: snapshots 1–3, Save and Save as for the sound next to Revert; "Differs from the XD" with the explanation in a tooltip |
| 20261126.2 | Panel header: Save as became Save to slot (a copy of the sound in another library slot) |
| 20261126.3 | Sequence plays on the XD's own sequencer (MIDI clock); live edits of knobs/switches as CC (no cut note); selecting a slot switches the XD; Play/Stop button reliable; Save to slot with a name; double-click clears a snapshot; Mod FX Sub type under Type, effect blocks narrower; notifications over the status bar |
| 20261126.4 | Sequence: checks the XD's Clock Source and En/Rx Transport before Play (says what to set, plays the notes meanwhile); the Panel follows the XD's own sequencer (PLAY on the XD) |
| 20261126.5 | Sequence: Play/Stop buttons follow PLAY on the XD both ways; Stop in xd500 stops a sequence started on the XD |
| 20261126.6 | Sequencer card: what Play needs on the XD (Clock Source Auto, En/Rx Transport On), marked as the XD has them |
| 20261126.7 | **Backups** button: lists the automatic backups (before Send / before Pull) and goes back to one (undo works; Send puts it on the XD) |
| 20261126.8 | Going back to a backup keeps the library's Programmer and Comment (a backup of the XD has none), so only the sounds that really differ change |
| 20261126.9 | Programmer · Comment heading: an orange mark when either has something in it |
| 20261126.10 | "XD as read at …" also moves on after a Send (xd500 reads back what it wrote); the Programmer · Comment mark's tooltip stays inside the window |
| 20261126.11 | After a Send that writes the slot the XD is on, the XD switches to it again, so it plays the stored version (not the old sound in its edit buffer) |
| 20261126.12 | Fix: going back to a snapshot or backup (since .8) pointed all favourites at slot 001 |
| 20261126.13 | After a Send that writes the slot the XD is on, xd500 puts the stored version in the XD's edit buffer (re-selecting the same program didn't reload it) |
| 20261126.14 | Sequencer: "Check the XD" reads Clock Source and En/Rx Transport now (also once by itself when the card opens) |
| 20261126.15 | **Global settings** (gear icon, when the XD is connected): read, change and write the XD's GLOBAL settings; the previous settings are kept first (xd500-files/global/) and Undo last write puts them back |
| 20261126.16 | Sequencer: "Play on the XD" wording, with a Global settings… button next to Check the XD |
| 20261204.1 | Panel: the switches list their positions in the XD's order, highest on top (SAW over TRI over SQR, POLY over ARP) |
| 20261204.2 | Voice card in the XD's order: portamento, voice mode depth, voice mode; then the octave as a row (−2 … +2), above the arpeggiator |
| 20261204.3 | Voice mode: portamento, depth and the voice mode switch stacked top to bottom, as on the XD |
| 20261204.4 | Voice card: Voice mode centred, the octave's numbers under its lights, a narrower Arpeggiator block |
| 20261205.1 | A knob that reads the same in both versions but stands elsewhere (PITCH or EG INT in their dead zone) shows no second value; its tooltip explains |
| 20261205.2 | Panel: double-click a knob to put it back to the sound's own value (from before your changes) |
| 20261205.3 | The mouse wheel steps through lists (Panel, Global settings) and moves switches; Revert is always in view in the Panel header, greyed until you change something |
| 20261205.4 | Panel header: snapshots, Save, Save to slot and Revert right after the sound's name, with the column button and the info icon (not at the far right of a wide window); "Differs from…" last |
| 20261205.5 | The fold button back at the far right, next to the right column; Voice card: a TEMPO knob in Master, above the octave (as on the XD) |
| 20261205.6 | TEMPO knob in whole BPM (wheel: 1 per click, drag: 1 per 3 px), Shift for 0.1 BPM |
| 20261205.7 | The top line shows the release (1.0.0 beta 2); the build number is in its tooltip. Manual: open xd500 at its web address (GitHub Pages) |

## Test

```sh
node test/sysex.mjs
node test/roundtrip.mjs path/to/backup.mnlgxdlib path/to/program.mnlgxdprog [path/to/pack.mnlgxdpreset]
node test/tunings.mjs path/to/backup.mnlgxdlib
node test/units.mjs
node test/version.mjs
```

## Roadmap

- 1.0.0 beta 1 (26 Nov 2026) — the full library, the XD and the Panel, tested on a real XD
- 1.0.0 beta 2 (5 Dec 2026) — the Panel laid out like the XD, easier editing, the manual in the house style
- GitHub Pages: [benvantende.github.io/xd500](https://benvantende.github.io/xd500/) (since 5 Dec 2026)
- 1.0.0 — after the beta: fixes from real use
- later — writing tunings checked on a real XD; Master tune / Transpose in Global settings checked

## Files

```
index.html       page structure
css/style.css    all styling (colours and sizes are variables at the top)
js/zip.js        dependency-free ZIP reader/writer
js/korg.js       KORG file formats (.mnlgxdlib / .mnlgxdprog / .mnlgxdpreset)
js/sysex.js      minilogue xd sysex messages (7-bit packing, requests, replies)
js/midi.js       Web MIDI connection: find the synth, pull, play, write
js/units.js      user oscillators/effects: slot messages, unit files
js/folder.js     the backup folder and xdlib-settings.json (File System Access API)
js/icons.js      the icon set (Lucide, ISC licence)
js/panel.js      the Panel: the XD's sections, controls and sequencer
js/app.js        the user interface
fonts/           Montserrat (SIL Open Font License, see fonts/OFL-Montserrat.txt)
test/            file format, sysex and version tests (Node 18+)
```

## License

MIT © Ben van 't Ende

The icons are from [Lucide](https://lucide.dev) (ISC licence), the same set as 12card.

Montserrat font: © The Montserrat Project Authors, SIL Open Font License 1.1 (`fonts/OFL-Montserrat.txt`).
