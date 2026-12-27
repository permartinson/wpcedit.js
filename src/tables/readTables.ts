import { hex } from "../rom/hex.js";
import { BANKED_ADDRESS, FIXED_ADDRESS, FIXED_PAGE, PAGE_LENGTH } from "../rom/layout.js";
import { log } from "../rom/log.js";
import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import { readDrawingCode } from "./drawingCode.js";
import type { DrawingCode } from "./drawingCode.js";
import { FontTable } from "./FontTable.js";
import { readFrameTable } from "./FrameTable.js";
import type { FrameEntry } from "./FrameTable.js";
import { followListPointer, followPointer, POINTER_LENGTH } from "./pointers.js";
import { WpcEditError } from "../WpcEditError.js";

/** Where a table is, and how it was found. All values are positions in the ROM. */
export interface FoundTable {
  readonly address: number;
  /** The pointer to the table. */
  readonly pointerAddress: number;
  /** The instruction through which the pointer was found. */
  readonly codeAddress: number;
}

/** The tables that lead to all images in a ROM. The oldest games have none. */
export interface RomTables {
  /** The list of 3-byte pointers to the font tables. */
  readonly fontList: FoundTable | undefined;
  readonly fontTables: readonly FontTable[];
  /** Where the pointer after the list leads, if that is to unused bytes: they must stay so. */
  readonly afterFontTables: number | undefined;
  /** The list of 3-byte pointers to the full frame images. */
  readonly graphics: FoundTable | undefined;
  readonly frames: readonly FrameEntry[];
  readonly drawingCode: DrawingCode;
}

/**
 * The code that looks up a font, in every WPC game with a dot matrix
 * display: it loads the address of the font list and multiplies the number
 * of the font by 3.
 *
 *   LDX font list pointer; ABX; ASLB; ABX; LDB current page; PSHS B;
 *   LDB page of the font list (or JSR); JSR select page (or LDB)
 *
 * The pointer to the graphics table comes right after the pointer to the
 * font list.
 */
const LDB_OR_JSR = [0xf6, 0xbd];
// prettier-ignore
const FONT_LOOKUP: BytePattern = [
  0xbe, null, null, 0x3a, 0x58, 0x3a, 0xd6, null, 0x34, 0x04,
  LDB_OR_JSR, null, null, LDB_OR_JSR, null, null,
];

/** What is in the unused parts of a ROM. */
const UNUSED = 0xffff;

const NO_TABLES = {
  fontList: undefined,
  fontTables: [],
  afterFontTables: undefined,
  graphics: undefined,
  frames: [],
};

/**
 * Finds the font and graphics tables. Finds none if the game has no code to
 * look up fonts, and throws if it has code but the tables can't be read.
 */
export function readTables(rom: RomData): RomTables {
  const drawingCode = readDrawingCode(rom);
  const fontList = findFontList(rom);
  if (fontList === undefined) {
    log("No code that looks up fonts was found");
    return { ...NO_TABLES, drawingCode };
  }
  const graphics = findGraphicsTable(rom, fontList, drawingCode);
  const { fontTables, afterFontTables } = readFontTables(rom, fontList.address, graphics?.address);
  if (fontTables.length === 0 || fontTables[0].indices.length === 0) {
    throw new WpcEditError("not-a-wpc-rom", "Could not read the font tables in the ROM image.");
  }
  log(`${fontTables.length} font tables, listed at ${hex(fontList.address)}`);
  log(graphics ? `Graphics table at ${hex(graphics.address)}` : "The graphics table was not found");
  const frames = graphics ? readFrameTable(rom, graphics.address, drawingCode) : [];
  return { fontList, fontTables, afterFontTables, graphics, frames, drawingCode };
}

/** Gives undefined if the ROM has no code that looks up fonts. */
function findFontList(rom: RomData): FoundTable | undefined {
  let hasLookup = false;
  for (const codeAddress of findPattern(rom, FONT_LOOKUP)) {
    if ((codeAddress % PAGE_LENGTH) + FONT_LOOKUP.length >= PAGE_LENGTH) {
      continue; // The code would go on in another page.
    }
    hasLookup = true;
    const pointerAddress = followPointer(rom, codeAddress + 1);
    if (pointerAddress === undefined) {
      break;
    }
    const address = followPointer(rom, pointerAddress);
    if (address !== undefined) {
      return { address, pointerAddress, codeAddress };
    }
    log(`Skipped the font lookup at ${hex(codeAddress)}, which leads nowhere`);
  }
  if (!hasLookup) {
    return undefined;
  }
  throw new WpcEditError("not-a-wpc-rom", "Could not determine data table location in ROM image.");
}

/**
 * The table that the pointer after the one to the font list leads to. In one
 * game that pointer leads to another table, so the address in the code that
 * draws the images is the one that counts, if the code has it.
 */
function findGraphicsTable(
  rom: RomData,
  fontList: FoundTable,
  drawingCode: DrawingCode,
): FoundTable | undefined {
  const pointerAddress = skipPointer(rom, fontList.pointerAddress);
  const address = followPointer(rom, pointerAddress);
  if (drawingCode.graphics && drawingCode.graphics.address !== address) {
    return drawingCode.graphics;
  }
  return address === undefined
    ? undefined
    : { address, pointerAddress, codeAddress: fontList.codeAddress };
}

/** The position after a pointer. A pointer to the fixed area may leave out the page number. */
function skipPointer(rom: RomData, position: number): number {
  const isFixed = rom.wordAt(position) >= FIXED_ADDRESS;
  const hasPage = rom.byteAt(position + 2) === FIXED_PAGE;
  return isFixed && !hasPage ? position + 2 : position + POINTER_LENGTH;
}

/**
 * The list has no length in the ROM, so it ends at the first pointer that
 * leads nowhere or to unused bytes, with the first empty table, or where the
 * graphics table or one of the font tables begins. In an expanded ROM, what
 * comes after the list can look like a pointer to one of the new pages.
 */
function readFontTables(
  rom: RomData,
  listAddress: number,
  graphicsAddress: number | undefined,
): Pick<RomTables, "fontTables" | "afterFontTables"> {
  const fontTables: FontTable[] = [];
  let pointerAddress = listAddress;
  let end = Infinity;
  const endBefore = (address: number | undefined) => {
    end = address !== undefined && address > listAddress ? Math.min(end, address) : end;
  };
  endBefore(graphicsAddress);
  while (pointerAddress < end) {
    const target = followListPointer(rom, pointerAddress);
    if (target === undefined) {
      break;
    }
    if (rom.wordAt(target) === UNUSED) {
      return { fontTables, afterFontTables: target };
    }
    const table = readFontTable(rom, pointerAddress);
    fontTables.push(table);
    if (table.isEmpty) {
      break;
    }
    endBefore(table.address);
    pointerAddress += POINTER_LENGTH;
  }
  return { fontTables, afterFontTables: undefined };
}

/**
 * In some ROMs the pointer in the list leads to another pointer: the 2-byte
 * address of the table, in the same page.
 */
function readFontTable(rom: RomData, pointerAddress: number): FontTable {
  const wpcPage = rom.byteAt(pointerAddress + 2);
  const position = followPointer(rom, pointerAddress);
  const nextAddress = position === undefined ? 0 : rom.wordAt(position);
  const isPointer = nextAddress >= BANKED_ADDRESS && nextAddress < FIXED_ADDRESS;
  const address = isPointer ? rom.addresses.toPosition(nextAddress, wpcPage) : position;
  return new FontTable(rom, address, wpcPage);
}
