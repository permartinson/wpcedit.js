import { PLAIN, WITHOUT_TYPE_BYTE } from "../decoding/FrameStorage.js";
import type { FrameStorage } from "../decoding/FrameStorage.js";
import { FIXED_ADDRESS } from "../rom/layout.js";
import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import type { FoundTable } from "./readTables.js";

/** What the game's code for drawing full frame images says about how they are stored. */
export interface DrawingCode {
  /**
   * The ways the images can be stored. A few games have code for images with
   * a type byte and code for images without, and use both with one table.
   */
  readonly storages: readonly FrameStorage[];
  /** The encodings that the code reports an error for instead of drawing the image. */
  readonly undrawable: readonly number[];
  /** The number of images, if the code checks the number of the image before drawing it. */
  readonly imageCount: number | undefined;
  /** The positions of that number: everywhere the code must know if there are more images. */
  readonly imageCountAddresses: readonly number[];
  /** The graphics table, if the code has its address. */
  readonly graphics: FoundTable | undefined;
}

/**
 * Reads the type byte and looks up the code for that encoding:
 *
 *   LDB ,X+; LEAU ,X; LDX #table; ASLB; ABX; EXG U,X
 *   LDB ,X+; CMPB #number of encodings; BCS
 */
// prettier-ignore
const READ_TYPE: readonly BytePattern[] = [
  [0xe6, 0x80, 0x33, 0x84, 0x8e, null, null, 0x58, 0x3a, 0x1e, 0x31],
  [0xe6, 0x80, 0xc1, null, 0x25],
];

/** LDB ,X+; EORB #value; SUBB 2,X; CMPB #number of encodings; BCS */
// prettier-ignore
const READ_SCRAMBLED_TYPE: BytePattern = [0xe6, 0x80, 0xc8, null, 0xe0, 0x02, 0xc1, null, 0x25];

/**
 * Draws an image in encoding 0x01 without reading a type byte first:
 *
 *   LDY display; LDB #16 columns; STB; LDA ,X+ (the flag); STA;
 *   LDB #32 rows; LDA ,X+; CMPA flag; BNE
 */
// prettier-ignore
const DRAW_WITHOUT_TYPE: BytePattern = [
  0x10, 0xbe, null, null, 0xc6, 16, 0xd7, null, 0xa6, 0x80, 0x97, null,
  0xc6, 32, 0xa6, 0x80, 0x91, null, 0x26,
];

/**
 * Draws the image that a type 0x04 image has inside, and copies the upper
 * half of the display to the lower half:
 *
 *   JSR draw; LEAU 496,Y; LDX #16 rows; LDD ,Y; STD ,U
 */
// prettier-ignore
const DRAW_MIRRORED: BytePattern = [
  0xbd, null, null, 0x33, 0xa9, 0x01, 0xf0, 0x8e, 0, 16, 0xec, 0xa4, 0xed, 0xc4,
];

/** PSHS; CMPY #number of images; BCS; JSR error */
const CHECK_NUMBER: BytePattern = [0x34, 0x76, 0x10, 0x8c, null, null, 0x25, 0x06, 0xbd];

/** ADDD #2; CMPD #number of images; BCS; ORCC #1; BRA: if there is an image two numbers later. */
const CHECK_LATER_NUMBER: BytePattern = [
  0xc3,
  0,
  2,
  0x10,
  0x83,
  null,
  null,
  0x25,
  4,
  0x1a,
  1,
  0x20,
];

/**
 * Two ways in to the code for drawing an image: PSHS; LDX #graphics table;
 * BRA; PSHS; LDX #another part of the table; BRA
 */
// prettier-ignore
const LOAD_GRAPHICS_TABLE: BytePattern = [
  0x34, 0x76, 0x8e, null, null, 0x20, 0xe3, 0x34, 0x76, 0x8e, null, null, 0x20, 0xdc,
];

/**
 * Looks up the code for the encoding in B, or uses the code that reports an
 * error if B isn't one of them. The table has that code too, for the
 * encodings that were left out of the game:
 *
 *   CMPB #number of encodings; BCS; BSR error; BRA; LDU #table; ASLB; JSR [B,U]
 */
// prettier-ignore
const LOOK_UP_ENCODING: BytePattern = [
  0xc1, null, 0x25, 4, 0x8d, null, 0x20, 6, 0xce, null, null, 0x58, 0xad, 0xd5,
];

export function readDrawingCode(rom: RomData): DrawingCode {
  const typed = findTypedStorage(rom);
  const hasImagesWithoutType = findFirst(rom, DRAW_WITHOUT_TYPE) !== undefined;
  const storages = [
    ...(typed ? [typed] : []),
    ...(hasImagesWithoutType ? [WITHOUT_TYPE_BYTE] : []),
  ];
  const check = findFirst(rom, CHECK_NUMBER);
  const laterCheck = findFirst(rom, CHECK_LATER_NUMBER);
  return {
    imageCount: check === undefined ? undefined : rom.wordAt(check + 4),
    imageCountAddresses:
      check === undefined || laterCheck === undefined ? [] : [check + 4, laterCheck + 5],
    storages: storages.length > 0 ? storages : [PLAIN],
    undrawable: findUndrawable(rom),
    graphics: findGraphicsTable(rom),
  };
}

function findTypedStorage(rom: RomData): FrameStorage | undefined {
  const scrambled = findFirst(rom, READ_SCRAMBLED_TYPE);
  if (scrambled !== undefined) {
    // SUBB 2,X is relative to the byte after the type byte.
    return { hasTypeByte: true, scramble: { xor: rom.byteAt(scrambled + 3), subtractedByte: 3 } };
  }
  if (findFirst(rom, DRAW_MIRRORED) !== undefined) {
    return { hasTypeByte: true, isType4Mirrored: true };
  }
  return READ_TYPE.some((pattern) => findFirst(rom, pattern) !== undefined) ? PLAIN : undefined;
}

function findUndrawable(rom: RomData): number[] {
  const lookup = findFirst(rom, LOOK_UP_ENCODING);
  if (lookup === undefined) {
    return [];
  }
  const { fixedStart } = rom.addresses;
  const afterBranch = lookup + 6;
  const errorCode = afterBranch + rom.byteAt(afterBranch - 1);
  const table = rom.wordAt(lookup + 9) - FIXED_ADDRESS + fixedStart;
  const encodings = Array.from({ length: rom.byteAt(lookup + 1) }, (_, encoding) => encoding);
  return encodings.filter(
    (encoding) => rom.wordAt(table + 2 * encoding) - FIXED_ADDRESS + fixedStart === errorCode,
  );
}

function findGraphicsTable(rom: RomData): FoundTable | undefined {
  const start = findFirst(rom, LOAD_GRAPHICS_TABLE);
  if (start === undefined) {
    return undefined;
  }
  const codeAddress = start + 2;
  const pointerAddress = codeAddress + 1;
  const wpcAddress = rom.wordAt(pointerAddress);
  const address = rom.addresses.toPosition(wpcAddress, 0);
  return address === undefined || wpcAddress < FIXED_ADDRESS
    ? undefined
    : { address, pointerAddress, codeAddress };
}

/** The drawing code is always in the fixed area. */
function findFirst(rom: RomData, pattern: BytePattern): number | undefined {
  const [first] = findPattern(rom, pattern, rom.addresses.fixedStart);
  return first;
}
