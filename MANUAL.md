# xd500 manual

*Korg Minilogue XD Library Manager · version 1.0.0 beta 2 · build 20261205.7*

xd500 lets you look after the sounds of your KORG minilogue xd from a web browser: back them up, sort them, edit them and put them back. You don't need to know anything about programming to use it. This manual walks you through it step by step.

In this manual and in xd500 itself, the minilogue xd is simply called **the XD**.

## Contents

1. [What you need](#1-what-you-need)
2. [Start xd500](#2-start-xd500)
3. [A quick tour of the screen](#3-a-quick-tour-of-the-screen)
4. [Your first session: make a backup of your XD](#4-your-first-session-make-a-backup-of-your-xd)
5. [Organise your sounds](#5-organise-your-sounds)
6. [Put your changes on the XD (Send)](#6-put-your-changes-on-the-xd-send)
7. [Edit a sound in the Panel](#7-edit-a-sound-in-the-panel)
8. [The sequencer](#8-the-sequencer)
9. [Getting back to an earlier state](#9-getting-back-to-an-earlier-state)
10. [User oscillators and effects](#10-user-oscillators-and-effects)
11. [Global settings](#11-global-settings)
12. [Keyboard shortcuts](#12-keyboard-shortcuts)
13. [When something doesn't work](#13-when-something-doesnt-work)
14. [For developers](#14-for-developers)

---

## 1. What you need

- **A KORG minilogue xd** (keyboard or module), connected to your computer with a **USB cable**. Plug it straight into the computer, not into another device such as a groovebox or MIDI hub.
- **A computer** running Linux, macOS or Windows.
- **A Chromium-based browser:** Google Chrome, Chromium, Microsoft Edge, Opera, Vivaldi and others built on Chromium. These browsers can talk to the XD over USB. Firefox can as well, but asks extra permission; Safari can't.
- **Python 3**, only if you'd rather run xd500 from your own computer (see chapter 2). Linux and macOS usually have it already; on Windows you install it from [python.org](https://www.python.org/downloads/).

Nothing you do in xd500 is uploaded anywhere, also when you open it from its web address. Everything stays on your computer and your XD.

## 2. Start xd500

### Open it

Open **[benvantende.github.io/xd500](https://benvantende.github.io/xd500/)** in a Chromium-based browser (see chapter 1). That's all: there is nothing to download or install.

xd500 runs completely in your browser. Your library, backups and settings stay on your computer; the address only delivers the app itself. After the first visit it also works without an internet connection.

### Install it as an app (optional)

With xd500 open in Chrome or another Chromium-based browser, an **install** icon appears at the right of the address bar. Click it, and xd500 gets its own window and icon, like any other program. It then also opens `.mnlgxdlib`, `.mnlgxdprog` and `.mnlgxdpreset` files when you double-click them.

### Or run it from your own computer (optional)

You don't need this, but you can keep your own copy and start it without the web address. It needs Python (see chapter 1).

**Download**

1. On the [xd500 GitHub page](https://github.com/benvantende/xd500), click the green **Code** button, then **Download ZIP**. (Or pick a version under **Releases**.)
2. Unzip it somewhere you'll find it again, for example in your Documents folder. You get a folder called `xd500`.

**Start it on Linux and macOS**

1. Open a terminal in the `xd500` folder. (On most Linux desktops: right-click inside the folder → *Open in Terminal*. On macOS: right-click the folder in Finder → *Services* → *New Terminal at Folder*.)
2. Type `./serve.sh` and press Enter.
3. Your browser opens on **http://localhost:8151**. If it doesn't, open that address yourself in your browser.
4. Leave the terminal window open while you use xd500. To stop, press **Ctrl+C** in it.

**Start it on Windows**

1. Open the `xd500` folder in Explorer, click the address bar, type `cmd` and press Enter. A black window opens in that folder.
2. Type `python -m http.server 8151` and press Enter.
3. Open **http://localhost:8151** in your browser.
4. Leave the black window open while you use xd500. Close it to stop.

The web address and your own copy keep separate settings, so stick to one of them.

### Let it talk to the XD

The first time you click **Connect XD**, the browser asks whether xd500 may use your **MIDI devices**. Click **Allow**. Without that, xd500 can't reach the XD.

## 3. A quick tour of the screen

**Top line:** the name xd500, the version number and the name of the library file you have open.

**Toolbar** (under the top line). Every button explains itself when you hover over it.

| Button | What it does |
|---|---|
| **Connect XD** | Finds the XD over USB. Once connected, the next buttons appear. |
| Chip icon | User oscillators and effects on the XD ([chapter 10](#10-user-oscillators-and-effects)). |
| Gear icon | The XD's global settings ([chapter 11](#11-global-settings)). |
| **Pull** (arrow into a box) | Reads everything from the XD: 500 programs, favourites and tunings. Nothing on the XD changes. |
| **Send** | Puts your changes on the XD ([chapter 6](#6-put-your-changes-on-the-xd-send)). |
| Books icon — **Presets** | Sound sets from your presets folder; their sounds go to the Tray. |
| Camera — **Snapshots** | Keep the whole library as it is now, and go back to it later. |
| Clock with arrow — **Backups** | The copies xd500 makes by itself before it changes the XD. |
| Folder | Open a file: a library, a single program, a sound pack or a user unit. |
| Floppy disk | **Save** your library file (Ctrl+S). The one with a plus is **Save as**. |
| Curved arrows | **Undo** and **Redo**. Everything can be undone. |
| **Library \| XD** | Switch between your library and what's on the XD. |
| Sliders icon — **Panel** | The sound editor ([chapter 7](#7-edit-a-sound-in-the-panel)). |
| **Search** | Find programs by name. |
| **Insert \| Swap** | What happens when you drag a sound onto another slot. |
| ≡ and • | Show only duplicates (≡) or only slots that differ from the XD (•). |

**Status bar** (the coloured bar under the toolbar): tells you where you are and what to do next, for example "Pull from the XD to see what's on it", with a button for it.

**Log** (the slim line under the status bar): the latest message. Click it to see all messages of today, with their time.

**The grid:** your 500 program slots, numbered as on the XD. Empty slots (Init Program) are shown dashed. A ★ with a number shows a favourite.

**The right column:** details of the selected program (name, facts, Programmer, Comment), then the Favourites, Tunings and the Tray. Each section folds open and closed; the pin keeps it open.

## 4. Your first session: make a backup of your XD

Start here. It gives you a complete copy of your XD on your computer before you change anything.

1. Connect the XD with USB, switch it on and start xd500.
2. Click **Connect XD**. The status bar says the XD is connected.
3. Click **Pull** (the arrow into a box). If xd500 asks, choose **New library**. xd500 reads all 500 programs, the favourites and the tunings. This takes about half a minute.
4. Click **Save as** and give the file a name, for example `my-xd.mnlgxdlib`. Put it somewhere safe.

That file is your library: a full copy of your XD. It's the same kind of file KORG's own Sound Librarian uses. From now on, xd500 opens it by itself when it starts.

**The backup folder.** The first time you Send, xd500 asks for a folder to keep its backups in. Make a new folder called `xd500-files` next to your library and choose that. xd500 puts its backups, snapshots and settings in there.

## 5. Organise your sounds

Everything in this chapter changes only your library on the computer. The XD doesn't change until you Send.

**Select** a program by clicking it. Shift-click or Ctrl-click selects several. Arrow keys move through the slots.

**Move programs:** drag them to another slot.
- With **Insert** on, the programs in between shift up or down to make room.
- With **Swap** on, the two slots trade places.
- Hold **Alt** while dropping to **copy** instead of move.
- Dragging several selected programs moves them as a block.

**Rename:** click the name of the selected program (or double-click, or press F2). Type the new name and press Enter. The XD allows 12 characters.

**Programmer and Comment:** in the right column. They're kept in your library file only; the XD itself doesn't store them. A small orange icon next to the heading shows when there's something in them.

**Clear a slot:** the eraser button in the right column turns the selected slots into empty Init Programs.

**Favourites:** the XD has 16. Drag a program onto a favourite in the right column to make it one. Favourites follow their sound when you move it.

**Lock a slot** (lock button, or **L**): for slots you use with other gear. xd500 will never send to a locked slot, and won't move, rename or overwrite it.

**Add sounds from files**
- Drop `.mnlgxdprog` files or sound packs (`.mnlgxdpreset`) on the window: they land in the **Tray** in the right column.
- Pick sounds in the Tray (Shift/Ctrl-click for several) and drag them onto a slot. Dropped on a free (dashed) slot, they only fill free slots from there on, so nothing gets overwritten. Dropped on a used slot, they replace it and the ones after it.
- The **Presets** button lists the sound sets in the `presets` folder inside your `xd500-files` folder. Pick one and its sounds go to the Tray.

**Find things:** type in **Search**. The **≡** button shows only duplicates (the same sound in more than one slot); the **•** button shows only the slots that differ from the XD.

**Undo** anything with **Ctrl+Z**, redo with **Ctrl+Y**. **Save** with **Ctrl+S**.

## 6. Put your changes on the XD (Send)

1. Make sure you have Pulled at least once this session, so xd500 knows what's on the XD.
2. Click **Send**. With nothing selected, it sends every slot that differs, plus favourites and tunings. With programs selected, it sends only those.
3. xd500 first reads what's on the XD in those slots and saves it as a **backup**.
4. You see a list of what will change (old → new). Keep **Also save** ticked to save your library at the same time. Click **Write**.
5. xd500 writes, then reads everything back to check it arrived correctly.

The status bar now says the XD and your library match.

**Differences at a glance:** slots that differ from the XD get a small dot (•) and show the XD's version underneath. Switch the toolbar to **XD** to see exactly what's on the XD, read-only.

## 7. Edit a sound in the Panel

Select a program and click the **Panel** button (sliders icon), or press **P**. The XD's front panel appears, section by section, as cards: Voice, VCO 1 · VCO 2, Multi engine, Mixer · Filter, EG · LFO, Effects, Program settings and Sequencer.

**Open a section:** click its card. Ctrl- or Shift-click keeps several open. The **[** and **]** keys step through them.

**Change something**
- **Knobs:** drag up or down. Hold Shift for fine steps. The mouse wheel works too. Double-click a knob to put it back where it was before you changed this sound.
- **Switches:** click the position you want, or use the mouse wheel.
- **Settings with ◂ ▸:** click the arrows or use the mouse wheel. Shift takes bigger steps.
- **Lists:** pick a value, or use the mouse wheel over the list.

**You hear it right away.** With the XD connected, every change goes straight to the XD, so you hear it while you play. The XD doesn't store it until you Send.

**The XD's own knobs work too.** Turn a knob on the XD and the knob on screen follows, and the change goes into your library. Choosing a program on the XD selects it in xd500.

**Compare with the XD:** when your sound differs from the XD's, the line at the top says "Differs from the XD". Changed controls show the XD's value in amber, and sections with changes get an orange dot.

**The buttons next to the sound's name**
- **Cameras 1–3 (snapshots):** click an empty one to remember the sound as it is now. Click a lit one to go back to it. Shift-click or right-click takes it again; double-click clears it. Handy to compare versions while you edit. They're kept until you close xd500.
- **Save:** saves your library file. It's red when there's something unsaved.
- **Save to slot:** puts a copy of this sound in another slot, under a new name. The sound you're editing stays where it is.
- **Revert:** puts the sound back to how it was before you started editing it. It's greyed until you change something.

**More room:** the buttons at both ends of the Panel's top line make the list on the left narrow and fold the right column away.

## 8. The sequencer

Open the **Sequencer** card in the Panel.

- **Sequence:** BPM, steps, resolution, swing and default gate. The BPM is also the **TEMPO** knob in the Voice card, as on the XD.
- **Steps:** click a step to edit its notes (note, velocity and gate). The small light on each step turns it on or off.
- **Motion:** four lanes. Pick a parameter for a lane, switch Enable and Smooth, and draw its values with the mouse.
- **Play:** starts the sequence on the XD in a loop. The step that sounds lights up. Click again (or press Space or Esc) to stop.

**Two settings on the XD.** xd500 plays the sequence on the XD's own sequencer, so it sounds exactly as on the XD, with motion and swing. For that, two of the XD's global settings must be right:

- **Clock Source:** Auto (USB)
- **En/Rx Transport:** On

The **Play on the XD** box next to the Sequence block shows whether they're right (✓). Click **Check the XD** to look again, or **Global settings…** to change them from xd500. With both set, pressing PLAY on the XD itself also lights the steps in xd500, and Stop works from either side.

## 9. Getting back to an earlier state

You can't lose your sounds by accident in xd500. There are several ways back:

| What | Where | When to use it |
|---|---|---|
| **Undo** (Ctrl+Z) | Curved arrow | Any recent change in your library. |
| **Revert** | Panel, next to the sound's name | One sound back to how it was before you edited it. |
| **Panel snapshots 1–3** | Panel, next to the sound's name | Compare versions of one sound while editing. |
| **Snapshots** | Camera, toolbar | A copy of your whole library you take yourself, with a name. Kept in `xd500-files/snapshots/`. |
| **Backups** | Clock with arrow, toolbar | Made by xd500 itself: before every Send (what the XD held) and before a Pull over unsent changes (your library). Kept in `xd500-files/before-send/`, the 10 most recent. |

**Going back to a snapshot or backup** puts it in your library: only the slots that really differ change, and your Programmer and Comment stay. Undo brings back what you had. To put it on the XD as well, click **Send**.

## 10. User oscillators and effects

Click the **chip icon** in the toolbar (it appears when the XD is connected), then **Read from XD**. You see the XD's user slots: oscillators, modulation effects, delays and reverbs.

- **Load file…:** put a unit file (`.mnlgxdunit`, `.prlgunit`) into the selected slot.
- **Save:** save the selected unit as a file.
- **Clear:** remove the unit from the slot (it's backed up first).
- **Back up to file:** save all units in one zip file in `xd500-files/units/`.
- **Restore backup…:** put the units of such a zip back. xd500 shows what will change and backs up the current units first.

## 11. Global settings

Click the **gear icon** in the toolbar. xd500 reads the XD's global settings: sound (master tune, transpose, velocity curve, knob mode and more), MIDI, sync and other settings.

1. Change what you want. Changed settings turn amber and show the XD's current value in front of them.
2. Click **Write to XD**. xd500 first keeps the settings as they were (in `xd500-files/global/`), then writes and checks them.
3. Not happy? **Undo last write** puts the previous settings back. **Revert** forgets changes you haven't written yet.

The MIDI channel can only be changed on the XD itself, because xd500 uses it to talk to the XD. The favourites have their own section.

## 12. Keyboard shortcuts

| Key | What it does |
|---|---|
| Ctrl+S | Save |
| Ctrl+Shift+S | Save as |
| Ctrl+Z / Ctrl+Y | Undo / Redo |
| Arrow keys | Move through the slots |
| F2 | Rename the selected program |
| L | Lock or unlock the selected slots |
| P | Open or close the Panel |
| [ and ] | Previous / next section in the Panel |
| Space | Play the selected program's sequence (or a note) |
| Esc | Stop playing; otherwise clear the selection |

## 13. When something doesn't work

**xd500 doesn't find the XD**
- Check the USB cable goes straight from the XD to the computer.
- Make sure no other program is using the XD (close KORG's Sound Librarian, a DAW, and so on).
- Check that you allowed **MIDI devices** in the browser. In Chrome and most Chromium-based browsers: the icon at the left of the address bar → Site settings.

**Play does nothing, or only plays notes without motion**
- Check the two settings in [chapter 8](#8-the-sequencer): Clock Source Auto (USB) and En/Rx Transport On.

**The XD's knobs don't move the knobs on screen**
- On the XD, **MIDI Tx CC** and **MIDI Tx Prog Chg** must be On (they are by default). You can check them in Global settings.

**Something looks wrong or a message is red**
- Click the **Log** line, then **copy as text**. If an entry has **Details**, include those. Paste it into an issue on GitHub (see below); it tells exactly what happened.

**Not yet checked on a real XD:** writing user scales and octaves (tunings), and Master tune and Transpose in Global settings. They should work, but treat them with care.

---

## 14. For developers

xd500 is plain HTML, CSS and JavaScript (ES modules): no framework, no build step, no dependencies. Read the code, change it, reload the page.

### Run and test

```sh
./serve.sh            # http://localhost:8151, no caching, opens your browser
node test/sysex.mjs   # sysex packing, requests and replies
node test/units.mjs   # user unit messages
node test/version.mjs # version.js and index.html agree
node test/roundtrip.mjs your.mnlgxdlib your.mnlgxdprog [your.mnlgxdpreset]
node test/tunings.mjs your.mnlgxdlib
```

The round-trip tests need your own files; none are included (see *Data* below).

### Where things are

| File | What's in it |
|---|---|
| `index.html` | Page structure, dialogs |
| `css/style.css` | All styling; colours and sizes are variables at the top |
| `js/app.js` | The user interface: grid, toolbar, right column, Panel wiring, send/pull, snapshots, backups, global settings |
| `js/panel.js` | The Panel: the XD's sections and controls as data (`panelSections`), reading and writing program bytes |
| `js/korg.js` | KORG file formats (`.mnlgxdlib`, `.mnlgxdprog`, `.mnlgxdpreset`), program facts, sequences |
| `js/sysex.js` | minilogue xd sysex: 7-bit packing, requests, dumps, status replies |
| `js/midi.js` | Web MIDI: finding the XD, reading and writing, auditioning, MIDI clock for the sequencer |
| `js/units.js` | User oscillators and effects: slot messages and unit files |
| `js/folder.js` | The backup folder and settings (File System Access API, IndexedDB) |
| `js/zip.js` | A small ZIP reader/writer (KORG's files are ZIP archives) |
| `js/icons.js` | The icon set (Lucide, ISC licence) |
| `sw.js` | Service worker for the installable app; new app files must be added to its file list |

### How it talks to the XD

- **Sysex** on the XD's global MIDI channel: program dumps (0x4C), the edit buffer (0x40, to audition without storing), global settings (0x51), user scales/octaves (0x44/0x45) and user units (0x47–0x4A). Every write is followed by a read-back.
- **Live edits:** changes that the XD's own knobs and switches can make are sent as control changes (CC; 10-bit values send their low 3 bits first in CC 63), so a held note keeps sounding. Other changes send the whole program to the edit buffer.
- **Following the XD:** CC and program change from the XD (MIDI Tx CC / Tx Prog Chg) move the screen and select slots.
- **Sequencer:** ▶ sends Start, MIDI clock (24 per quarter note, timestamped ahead with Web MIDI) and Stop, so the XD's own sequencer plays. It needs Clock Source Auto and En/Rx Transport On; realtime messages from the XD keep both sides in step.

### Things we learned the hard way

KORG's MIDI implementation document is unreliable in places. Checked against real data:

- 10-bit values are stored low byte first.
- Voice mode type is 1 ARP, 2 CHORD, 3 UNISON, 4 POLY.
- Swing is stored 0–150 with 75 meaning none.
- SYNC and RING: 1 means on.
- The XD's replies to user-unit requests carry an extra `00` byte that the document doesn't mention.
- The global dump is longer than the document says.
- Selecting the program the XD is already on doesn't reload it: after writing that slot, send it to the edit buffer.

When in doubt, read what the real XD sends (the Log's Details show raw messages) and build on that.

### Data

The repository holds only xd500 itself. Libraries, program files, sound packs, KORG's factory data, unit files, backups and personal settings are never committed (see `.gitignore`). Bring your own files for testing.

### Versions and contributing

Every change bumps the version in `js/version.js` and the `xdlib-version` meta tag in `index.html` (`node test/version.mjs` checks they agree), with a line in the README's version table. Before 1.0.0, versions are dates (`YYYYMMDD.N`).

Issues and pull requests are welcome. Please describe what you did on the XD and include the Log.
