/*
 * Runs a ROM in the WPC-EMU emulator (https://github.com/neophob/wpc-emu)
 * without a browser and shows what the display shows. With two ROMs (for
 * example the original and a changed copy), both get the same key presses
 * and only the display frames that differ are shown.
 *
 *   node scripts/emulate.cjs [options] rom [changed-rom]
 *
 * Options:
 *   --keys "<steps>"  what to do, separated by commas. A number waits that
 *                     many seconds; escape, down, up and enter press the
 *                     coin door buttons; coin drops a coin; start presses
 *                     the start button;
 *                     sw<n> toggles switch n; play<n> plays for n seconds by
 *                     hitting playfield switches (31-88) in a random but
 *                     always the same order. Default: "10".
 *   --out <folder>    also save each frame shown as a BMP picture there.
 *   --reads <file>    (one ROM only) save which bytes of the ROM the game's
 *                     code read, as JSON: { size, ranges: [[start, end], ...] }
 *                     with ROM positions (end not included).
 *
 * Example, Indiana Jones into the test menu:
 *   node scripts/emulate.cjs --keys "8,escape,2,enter,2,enter,2" roms/ijone_l7.rom changed.rom
 *
 * The emulator's settings for the game (closed switches, hardware) are
 * taken from its own game list, by file name.
 *
 * The emulator is a development dependency only. Time is simulated, so the
 * same ROM and keys always give the same frames. The ROM's own start-up
 * check is skipped, so a wrong checksum is not shown: check it with
 * rom.checksum.isValid instead.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

// The emulator releases the coin door buttons after 100 ms of real time.
// Simulated time makes the runs the same every time.
let clock = 0;
Date.now = () => clock;

const Emulator = require("wpc-emu/lib/emulator");
const memoryMapper = require("wpc-emu/lib/boards/mapper/memory.js");
const gameDb = require("wpc-emu/lib/db/index.js");

/**
 * The emulator's own settings for a game, found by ROM file name: which
 * switches are closed at the start (ball trough, optos ...), which
 * hardware the game has and what to press at the start. Without them most
 * games stop at an error message.
 */
function findGame(romPath) {
  const name = path
    .basename(romPath)
    .toLowerCase()
    .replace(/\.(rom|bin)$/, "");
  const prefix = name.split(/[_-]/)[0];
  const games = gameDb.getAllNames().map((n) => gameDb.getByName(n));
  const plain = (file) =>
    String(file)
      .toLowerCase()
      .replace(/\.(rom|bin)$/, "");
  const known = (g) => (g.pinmame?.knownNames ?? []).map((n) => n.toLowerCase());
  return (
    games.find((g) => plain(g.rom.u06) == name) ??
    games.find((g) => known(g).includes(name)) ??
    games.find((g) => known(g).some((n) => n.split(/[_-]/)[0] == prefix)) ??
    null
  );
}

// Every CPU access to memory goes through memoryMapper.getAddress(). Reads
// from $4000-$7FFF are from the selected ROM page, $8000-$FFFF from the
// fixed area at the end of the ROM. (The game never writes there.)
let readLog = null;
const getAddress = memoryMapper.getAddress;
memoryMapper.getAddress = (offset) => {
  if (readLog !== null && offset >= 0x4000) {
    const { bytes, board } = readLog;
    const pos =
      offset < 0x8000
        ? board.asic.romBank * 0x4000 + offset - 0x4000
        : bytes.length - 0x10000 + offset;
    if (pos >= 0 && pos < bytes.length) {
      bytes[pos] = 1;
    }
  }
  return getAddress(offset);
};

const CABINET = { coin: 1, escape: 16, down: 32, up: 64, enter: 128 };
const START_SWITCH = 13;
const STEP_MS = 100;

function parseArgs(argv) {
  const options = { keys: "10", out: null, reads: null, roms: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] == "--keys") {
      options.keys = argv[++i];
    } else if (argv[i] == "--reads") {
      options.reads = argv[++i];
    } else if (argv[i] == "--out") {
      options.out = argv[++i];
    } else {
      options.roms.push(argv[i]);
    }
  }
  if (
    options.roms.length < 1 ||
    options.roms.length > 2 ||
    (options.reads && options.roms.length != 1)
  ) {
    console.error(
      "Usage: node scripts/emulate.cjs [--keys steps] [--out folder] [--reads file] rom [changed-rom]",
    );
    process.exit(2);
  }
  return options;
}

/** The display as text: one character per pixel column, two rows per line. */
function asText(frame) {
  const lines = [];
  for (let y = 0; y < 32; y += 2) {
    let line = "";
    for (let x = 0; x < 128; x++) {
      const top = frame[y * 128 + x] > 0;
      const bottom = frame[(y + 1) * 128 + x] > 0;
      line += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " ";
    }
    lines.push(line.trimEnd());
  }
  return lines.join("\n");
}

/** A 128 x 32 frame (shades 0-3) as an 8-bit BMP, 4 times larger. */
function asBmp(frame) {
  const scale = 4;
  const width = 128 * scale;
  const height = 32 * scale;
  const header = 14 + 40 + 256 * 4;
  const bmp = Buffer.alloc(header + width * height);
  bmp.write("BM", 0);
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(header, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(width, 18);
  bmp.writeInt32LE(-height, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(8, 28);
  bmp.writeUInt32LE(256, 46);
  const shades = [
    [0, 0, 0],
    [80, 30, 0],
    [170, 70, 0],
    [255, 120, 20],
  ];
  shades.forEach(([r, g, b], i) => bmp.writeUInt32LE((r << 16) | (g << 8) | b, 54 + 4 * i));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      bmp[header + y * width + x] = Math.min(
        3,
        frame[Math.floor(y / scale) * 128 + Math.floor(x / scale)],
      );
    }
  }
  return bmp;
}

/** Runs a ROM with the steps and returns every new frame with its time. */
async function run(romPath, steps, logReads = false) {
  clock = 0;
  const rom = new Uint8Array(fs.readFileSync(romPath));
  const log = console.log;
  console.log = () => {}; // the emulator logs every reset and key press
  const game = findGame(romPath);
  const emu = await Emulator.initVMwithRom(
    { u06: rom },
    {
      fileName: path.basename(romPath),
      skipWpcRomCheck: true,
      features: game?.features ?? ["wpcDmd"],
    },
  );
  if (logReads) {
    readLog = { bytes: new Uint8Array(rom.length), board: emu.cpuBoard };
  }
  emu.start();
  for (const sw of game?.initialise?.closedSwitches ?? []) {
    emu.setSwitchInput(sw, true);
  }
  const frames = [];
  let last = "";
  const advance = (ms) => {
    for (let t = 0; t < ms; t += STEP_MS) {
      emu.executeCycleForTime(STEP_MS, 16);
      clock += STEP_MS;
      const frame = emu.getUiState().asic.dmd.dmdShadedBuffer;
      const key = frame ? Buffer.from(frame).toString("base64") : "";
      if (frame && key != last) {
        last = key;
        frames.push({ ms: clock, frame: Uint8Array.from(frame) });
      }
    }
  };
  for (const action of game?.initialise?.initialAction ?? []) {
    advance(action.delayMs ?? 0);
    if (action.source == "cabinetInput") {
      emu.setCabinetInput(action.value);
    } else if (action.source == "switchInput") {
      emu.setSwitchInput(action.value);
    }
  }
  for (const step of steps) {
    if (/^\d+(\.\d+)?$/.test(step)) {
      advance(Number(step) * 1000);
    } else if (step in CABINET) {
      emu.setCabinetInput(CABINET[step]);
      advance(300);
    } else if (step == "start" || /^sw\d+$/.test(step)) {
      const sw = step == "start" ? START_SWITCH : Number(step.slice(2));
      emu.setSwitchInput(sw, true);
      advance(200);
      emu.setSwitchInput(sw, false);
      advance(200);
    } else if (/^play\d+$/.test(step)) {
      // A simple random generator with a fixed seed, so runs repeat.
      let seed = 12345;
      const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const closed = new Set(game?.initialise?.closedSwitches ?? []);
      const end = clock + Number(step.slice(4)) * 1000;
      while (clock < end) {
        const sw = 31 + Math.floor(random() * 58);
        if (sw % 10 == 0 || sw % 10 == 9 || closed.has(sw)) {
          continue;
        }
        emu.setSwitchInput(sw, true);
        advance(100);
        emu.setSwitchInput(sw, false);
        advance(100 + Math.floor(random() * 400));
      }
    } else {
      console.log = log;
      throw new Error(`Unknown step "${step}"`);
    }
  }
  console.log = log;
  return frames;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const steps = options.keys
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const runs = [];
  for (const rom of options.roms) {
    runs.push(await run(rom, steps, options.reads !== null));
  }
  if (options.reads) {
    const ranges = [];
    const bytes = readLog.bytes;
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i]) {
        let j = i;
        while (j < bytes.length && bytes[j]) {
          j++;
        }
        ranges.push([i, j]);
        i = j;
      }
    }
    fs.writeFileSync(options.reads, JSON.stringify({ size: bytes.length, ranges }));
    readLog = null;
  }
  if (options.out) {
    fs.mkdirSync(options.out, { recursive: true });
  }
  const show = (label, { ms, frame }, file) => {
    console.log(`--- ${label} at ${(ms / 1000).toFixed(1)} s`);
    console.log(asText(frame));
    if (options.out) {
      fs.writeFileSync(path.join(options.out, file), asBmp(frame));
    }
  };
  if (runs.length == 1) {
    runs[0].forEach((f, i) =>
      show(path.basename(options.roms[0]), f, `frame-${String(i).padStart(3, "0")}.bmp`),
    );
    console.log(`${runs[0].length} frames.`);
    return;
  }
  // Compare frame by frame at the same time.
  const [a, b] = runs;
  const at = (frames, ms) => frames.filter((f) => f.ms <= ms).pop();
  const times = [...new Set([...a, ...b].map((f) => f.ms))].sort((x, y) => x - y);
  let differ = 0;
  for (const ms of times) {
    const fa = at(a, ms);
    const fb = at(b, ms);
    if (fa && fb && Buffer.compare(Buffer.from(fa.frame), Buffer.from(fb.frame)) != 0) {
      differ++;
      const n = String(differ).padStart(3, "0");
      show(
        `original ${path.basename(options.roms[0])}`,
        { ms, frame: fa.frame },
        `${n}-original.bmp`,
      );
      show(
        `changed ${path.basename(options.roms[1])}`,
        { ms, frame: fb.frame },
        `${n}-changed.bmp`,
      );
    }
  }
  console.log(`${times.length} moments compared, ${differ} with different displays.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
