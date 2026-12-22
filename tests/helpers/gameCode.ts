/**
 * Runs the game's own code for drawing a full frame image, on the processor
 * of WPC-EMU, to compare with what the library decodes.
 */
import { createRequire } from "node:module";
import { FULL_FRAME_BYTES } from "../../src/decoding/display.js";
import { FIXED_ADDRESS, FIXED_PAGE, PAGE_LENGTH } from "../../src/rom/layout.js";
import { findPattern } from "../../src/rom/pattern.js";
import type { BytePattern } from "../../src/rom/pattern.js";
import type { RomData } from "../../src/rom/RomData.js";
import type { Rom } from "../../src/WPCEdit.js";

interface Cpu {
  regPC: number;
  regS: number;
  regX: number;
  regY: number;
  step(): number;
}
const { getInstance } = createRequire(import.meta.url)("wpc-emu/lib/boards/up/cpu6809.js") as {
  getInstance(write: (a: number, v: number) => void, read: (a: number) => number): Cpu;
};

/** What the drawing code expects in the registers. */
interface DrawingCall {
  readonly position: number;
  readonly takes: "number" | "address" | "address and table";
}

// Each is found by its first instructions.
// prettier-ignore
const DRAW_BY_NUMBER: BytePattern = [
  0x34, 0x76, 0x10, 0x8c, null, null, 0x25, 0x06, 0xbd, null, null, 0x7f, null, null, 0x10, 0xbf,
];
// prettier-ignore
const DRAW_TYPED: BytePattern = [
  0x10, 0xbe, null, null, 0xe6, 0x80, 0x33, 0x84, 0x8e, null, null, 0x58, 0x3a, 0x1e, 0x31,
];
// prettier-ignore
const DRAW_WITH_TABLE: BytePattern = [
  0x34, 0x76, 0xe6, 0x80, 0x33, 0x84, 0xae, 0x64, 0x58, 0x3a, 0x1e, 0x31, 0x10, 0xbe,
];
/** The table of encodings comes right after the code of DRAW_WITH_TABLE. */
const TABLE_AFTER = 28;
// prettier-ignore
const DRAW_WITHOUT_TYPE: BytePattern = [
  0x34, null, 0x10, 0xbe, null, null, 0xc6, 16, 0xd7, null, 0xa6, 0x80, 0x97, null, 0xc6, 32,
];
const LOAD_DISPLAY: BytePattern = [0x10, 0xbe];
const PUSH_ALL: BytePattern = [0x34, 0x76];
const LONGEST_START = 20;

const RAM_LENGTH = 0x4000;
const PAGE_REGISTER = 0x3ffc;
const DISPLAY = 0x3800;
const STACK = 0x1f00;
const RETURN_ADDRESS = 0x100;
/** Where the games keep the number of the current page. */
const CURRENT_PAGE = [0x11, 0x12, 0x14];
const MOST_STEPS = 60_000;

function findCall(rom: Rom, index: number): DrawingCall | undefined {
  const { rom: data, frames } = rom.context;
  const first = (pattern: BytePattern) => {
    const [position] = findPattern(data, pattern, data.addresses.fixedStart);
    return position;
  };
  if (!frames[index].storage.hasTypeByte) {
    const position = first(DRAW_WITHOUT_TYPE);
    return position === undefined ? undefined : { position, takes: "address" };
  }
  const byNumber = first(DRAW_BY_NUMBER);
  if (byNumber !== undefined) {
    return { position: byNumber, takes: "number" };
  }
  const typed = first(DRAW_TYPED);
  if (typed !== undefined) {
    const pushes = findPattern(data, PUSH_ALL, typed - LONGEST_START);
    const position = [...pushes].filter((push) => push < typed).pop();
    return position === undefined ? undefined : { position, takes: "address" };
  }
  const withTable = first(DRAW_WITH_TABLE);
  return withTable === undefined ? undefined : { position: withTable, takes: "address and table" };
}

/** The memory of a WPC board: RAM, the selected page of the ROM and the fixed area. */
function makeMemory({ data, addresses }: RomData, startPage: number) {
  const ram = new Uint8Array(RAM_LENGTH);
  let page = startPage;
  const read = (address: number) => {
    if (address < RAM_LENGTH) {
      return address === PAGE_REGISTER ? page : ram[address];
    }
    return address < FIXED_ADDRESS
      ? data[
          ((page - addresses.firstWpcPage) & (data.length / PAGE_LENGTH - 1)) * PAGE_LENGTH +
            address -
            RAM_LENGTH
        ]
      : data[addresses.fixedStart + address - FIXED_ADDRESS];
  };
  const write = (address: number, value: number) => {
    if (address === PAGE_REGISTER) {
      page = value;
    } else if (address < RAM_LENGTH) {
      ram[address] = value;
    }
  };
  return { ram, read, write };
}

/**
 * The bytes of the display after the game has drawn the image at the index
 * over `background`, or undefined if the drawing code isn't found or stops.
 */
export function drawWithGameCode(
  rom: Rom,
  index: number,
  background: Uint8Array,
): Uint8Array | undefined {
  const data = rom.context.rom;
  const call = findCall(rom, index);
  if (call === undefined) {
    return undefined;
  }
  const { position, takes } = call;
  const toWpcAddress = (at: number) => at - data.addresses.fixedStart + FIXED_ADDRESS;
  const image = data.addresses.toPointer(rom.context.frames[index].address);
  const page = takes === "number" ? FIXED_PAGE & 0x3f : image.page;
  const { ram, read, write } = makeMemory(data, page);
  ram.set(background, DISPLAY);
  const [loadDisplay] = findPattern(data, LOAD_DISPLAY, position);
  const setWord = (address: number, value: number) => ram.set([value >> 8, value & 0xff], address);
  setWord(data.wordAt(loadDisplay + 2), DISPLAY);
  setWord(STACK, RETURN_ADDRESS);
  CURRENT_PAGE.forEach((address) => (ram[address] = page));

  const cpu = getInstance(write, read);
  cpu.regPC = toWpcAddress(position);
  cpu.regS = STACK;
  cpu.regX = takes === "number" ? DISPLAY : image.address;
  cpu.regY = takes === "number" ? index : toWpcAddress(position + TABLE_AFTER);
  for (let steps = 0; steps < MOST_STEPS; steps++) {
    cpu.step();
    if (cpu.regPC === RETURN_ADDRESS) {
      return ram.slice(DISPLAY, DISPLAY + FULL_FRAME_BYTES);
    }
  }
  return undefined;
}

/** What the library says that the display shows after an image is drawn over `background`. */
export function drawWithLibrary(rom: Rom, index: number, background: Uint8Array): Uint8Array {
  const { data, skipped, xorFlags, xorBits } = rom.context.decodeFullFrame(index)!;
  return background.map((byte, i) =>
    skipped[i] ? byte : xorFlags[i] ? byte ^ xorBits[i] : data[i],
  );
}

/** A display with something in every byte, so that skipped bytes show. */
export const noise = Uint8Array.from({ length: FULL_FRAME_BYTES }, (_, i) => (i * 37 + 11) % 256);
