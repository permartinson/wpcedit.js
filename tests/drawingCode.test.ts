/**
 * What the library reads from the game's own code for drawing full frame
 * images, with made-up ROMs.
 */
import { describe, expect, test } from "vitest";
import { PLAIN, WITHOUT_TYPE_BYTE } from "../src/decoding/FrameStorage.js";
import { readDrawingCode } from "../src/tables/drawingCode.js";
import { readFrameTable } from "../src/tables/FrameTable.js";
import { FIRST_PAGE, makeRom } from "./helpers/madeUpRom.js";
import type { RomContents } from "./helpers/madeUpRom.js";

const CODE = 0x3a000;
const readType = [0xe6, 0x80, 0x33, 0x84, 0x8e, 0, 0, 0x58, 0x3a, 0x1e, 0x31];
// prettier-ignore
const drawWithoutType = [
  0x10, 0xbe, 0, 0, 0xc6, 16, 0xd7, 0, 0xa6, 0x80, 0x97, 0, 0xc6, 32, 0xa6, 0x80, 0x91, 0, 0x26,
];
const read = (contents: RomContents) => readDrawingCode(makeRom(contents));

describe("readDrawingCode", () => {
  test("takes for granted that images have a type byte if the code isn't found", () => {
    expect(read([])).toEqual({
      storages: [PLAIN],
      undrawable: [],
      imageCount: undefined,
      imageCountAddresses: [],
      graphics: undefined,
    });
  });

  test("knows how the type byte is scrambled", () => {
    const code = [0xe6, 0x80, 0xc8, 0x85, 0xe0, 0x02, 0xc1, 12, 0x25];
    expect(read([[CODE, code]]).storages).toEqual([
      { hasTypeByte: true, scramble: { xor: 0x85, subtractedByte: 3 } },
    ]);
  });

  test("knows that images have no type byte, or that some have none", () => {
    expect(read([[CODE, drawWithoutType]]).storages).toEqual([WITHOUT_TYPE_BYTE]);
    const both = read([[CODE, [...readType, ...drawWithoutType]]]);
    expect(both.storages).toEqual([PLAIN, WITHOUT_TYPE_BYTE]);
  });

  test("knows that the game mirrors images of type 0x04", () => {
    const code = [0xbd, 0, 0, 0x33, 0xa9, 1, 0xf0, 0x8e, 0, 16, 0xec, 0xa4, 0xed, 0xc4];
    expect(read([[CODE, code]]).storages).toEqual([{ hasTypeByte: true, isType4Mirrored: true }]);
  });

  test("knows the number of images", () => {
    const code = [0x34, 0x76, 0x10, 0x8c, 0x02, 0x34, 0x25, 0x06, 0xbd];
    expect(read([[CODE, code]])).toMatchObject({ imageCount: 0x234, imageCountAddresses: [] });
    const later = [0xc3, 0, 2, 0x10, 0x83, 0x02, 0x34, 0x25, 4, 0x1a, 1, 0x20];
    expect(read([[CODE, [...code, ...later]]]).imageCountAddresses).toEqual([CODE + 4, CODE + 14]);
  });

  test("knows the encodings that the game reports an error for", () => {
    const code = [0xc1, 4, 0x25, 4, 0x8d, 0x12, 0x20, 6, 0xce, 0xb0, 0, 0x58, 0xad, 0xd5];
    const errorCode = [0xa0, 6 + 0x12];
    const table = [0xa1, 0, ...errorCode, 0xa2, 0, ...errorCode];
    const contents: RomContents = [
      [CODE, code],
      [0x3b000, table],
    ];
    expect(read(contents).undrawable).toEqual([1, 3]);
  });
});

describe("readFrameTable", () => {
  const tableAddress = 0x39000;
  /** Flag 0xAA, then 256 x 0x55 and 256 x 0x66. */
  const withoutType = [0xaa, 0xaa, 0x00, 0x55, 0xaa, 0x00, 0x66];
  const pointer = (position: number) => [0x41, position, FIRST_PAGE];
  const code = {
    storages: [PLAIN],
    undrawable: [],
    imageCount: undefined,
    imageCountAddresses: [],
    graphics: undefined,
  };

  test("ends at the first pointer that leads to no image", () => {
    const pointers = [...pointer(0), ...pointer(8), 0x00, 0x00, 0x00];
    const rom = makeRom([
      [tableAddress, pointers],
      [0x100, [0x01, ...withoutType, 0x01, ...withoutType]],
    ]);
    expect(readFrameTable(rom, tableAddress, code).map(({ address }) => address)).toEqual([
      0x100, 0x108,
    ]);
  });

  test("ends at the number of images that the game knows", () => {
    const rom = makeRom([[tableAddress, [...pointer(0), ...pointer(8), ...pointer(0)]]]);
    expect(readFrameTable(rom, tableAddress, { ...code, imageCount: 2 })).toHaveLength(2);
  });

  test("tells images with and without a type byte apart by where the next image starts", () => {
    const rom = makeRom([
      [tableAddress, [...pointer(0), ...pointer(8), ...pointer(15), 0x00, 0x00, 0x00]],
      [0x100, [0x01, ...withoutType, ...withoutType, ...withoutType]],
    ]);
    const frames = readFrameTable(rom, tableAddress, {
      ...code,
      storages: [PLAIN, WITHOUT_TYPE_BYTE],
    });
    expect(frames).toEqual([
      { address: 0x100, storage: PLAIN },
      { address: 0x108, storage: WITHOUT_TYPE_BYTE },
      { address: 0x10f, storage: WITHOUT_TYPE_BYTE }, // like the one before it
    ]);
  });
});
