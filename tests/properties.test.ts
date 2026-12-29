/**
 * Things that must be true for any image, text or change, tried with random
 * ones: what is written can be read back, the game shows it, and `revert()`
 * takes every change back.
 */
import { describe, expect, test } from "vitest";
import { COMMON_VALUE_COUNT } from "../src/decoding/BitReader.js";
import { ENCODABLE } from "../src/encoding/encodeFullFrame.js";
import { unescapeText, escapeText } from "../src/strings/text.js";
import { DmdImage, WPCEdit, WpcEditError } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { drawWithGameCode, drawWithLibrary, noise } from "./helpers/gameCode.js";
import { makeRandom } from "./helpers/random.js";
import { graphicRoms, loadRom, romFiles } from "./helpers/roms.js";

const { below, bytes } = makeRandom(6);
const FRAME_BYTES = 512;
const SKIP = 0xff;

/** 512 bytes from a few values or all of them, one by one or in runs. */
function randomBytes(): Uint8Array {
  const values = bytes(1 + below(2) * below(256) + below(12));
  const longestRun = [1, 5, 300][below(3)];
  const data = new Uint8Array(FRAME_BYTES);
  for (let i = 0; i < FRAME_BYTES;) {
    const end = i + 1 + below(longestRun);
    data.fill(values[below(values.length)], i, end);
    i = end;
  }
  return data;
}

/** An image that is random, with a mask in every other call. */
function randomImage(withMask: boolean): DmdImage {
  const mask = withMask ? randomBytes().map((byte) => (byte & 1) * SKIP) : null;
  const planes = [randomBytes()];
  return new DmdImage({ width: 128, height: 32, planes, mask, encoding: 0, address: -1 });
}

describe("encodeFullFrame()", () => {
  test("can write any image in every encoding", () => {
    for (let round = 0; round < 300; round++) {
      const { candidates } = WPCEdit.encodeFullFrame(randomImage(false));
      expect(candidates.map(({ encoding }) => encoding).sort((a, b) => a - b)).toEqual(ENCODABLE);
    }
  });

  test("can write any image with a mask in the encodings that can skip", () => {
    for (let round = 0; round < 300; round++) {
      const { candidates } = WPCEdit.encodeFullFrame(randomImage(true));
      expect(candidates.length).toBeGreaterThanOrEqual(4);
    }
  });

  test("has 0 as a common value in 0x0A and 0x0B, when a count is 0", () => {
    // 512 bytes with no 0 in them, and no place to skip: the counts are 255, 0, 255, 0 and 2.
    const image = randomImage(false);
    const data = Uint8Array.from({ length: FRAME_BYTES }, (_, i) => 1 + (i % 50));
    for (const encoding of [0x0a, 0x0b]) {
      const written = WPCEdit.encodeFullFrame(
        new DmdImage({ ...image, planes: [data], encoding, address: -1 }),
        { encodings: [encoding] },
      );
      expect([...written.bytes.subarray(1, 1 + COMMON_VALUE_COUNT)]).toContain(0);
    }
  });
});

describe("DmdImage", () => {
  test("comes back from BMP and from pixels as it was", () => {
    for (let round = 0; round < 200; round++) {
      const width = 1 + below(128);
      const height = 1 + below(40);
      const pixels = Array.from({ length: width * height }, () => below(2));
      const image = DmdImage.fromPixels(width, height, pixels);
      expect([...image.toPixels()]).toEqual(pixels);
      expect(DmdImage.fromBmp(image.toBmp()).planes).toEqual(image.planes);
    }
  });
});

describe("escapeText()", () => {
  test("comes back as the same bytes", () => {
    for (let round = 0; round < 500; round++) {
      const original = bytes(below(40)).map((byte) => byte || 1);
      expect(unescapeText(escapeText(original))).toEqual(original);
    }
  });
});

/** Compares two ROMs, much faster than toEqual(). */
const isSame = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

/** Random changes of an image and a glyph. None for a game with a segment display. */
function imageChanges(rom: Rom): (() => unknown)[] {
  const fonts = rom.fonts.filter(({ indices }) => indices.length > 0);
  if (fonts.length === 0) {
    return [];
  }
  const font = fonts[below(fonts.length)];
  const glyph = font.indices[below(font.indices.length)];
  const other = font.indices[below(font.indices.length)];
  const frame = below(rom.fullFrames.count);
  const frameChanges = [
    () => rom.fullFrames.edit(frame, randomImage(false)),
    () => rom.fullFrames.move(frame, rom.fullFrames.add(randomImage(false))),
    () => rom.fullFrames.move(frame, rom.fullFrames.info(below(rom.fullFrames.count))!.address),
  ];
  return [
    ...(rom.fullFrames.count > 0 ? frameChanges : []),
    () => font.edit(glyph, font.glyph(other)!),
    () => font.move(glyph, font.add(font.glyph(other)!)),
  ];
}

/** A random change of an image, a glyph, a string or the checksum. It may be refused. */
function changeSomething(rom: Rom) {
  const tables = rom.strings.tables();
  const { entries } = tables[below(tables.length)];
  const string = entries[below(entries.length)];
  const changes = [
    ...imageChanges(rom),
    () => rom.strings.edit(string, string.text.slice(0, below(string.text.length))),
    () => rom.strings.add("ADDED", below(8)),
    () => rom.checksum.update(below(100)),
  ];
  try {
    changes[below(changes.length)]();
  } catch (error) {
    expect(error).toBeInstanceOf(WpcEditError);
  }
}

describe.skipIf(romFiles.length === 0).each(romFiles)("%s", (name) => {
  test.runIf(graphicRoms.includes(name))(
    "shows random images in every encoding of its own",
    () => {
      const rom = loadRom(name);
      for (const encoding of rom.fullFrames.encodings) {
        rom.revert();
        for (let round = 0; round < 3; round++) {
          const image = randomImage(encoding >= 0x08 && below(2) === 0);
          const index = rom.context.frames.findIndex(
            ({ storage }) =>
              storage.hasTypeByte === rom.context.drawingCode!.storages[0].hasTypeByte,
          );
          try {
            rom.fullFrames.move(
              index,
              rom.fullFrames.add(image, undefined, { encodings: [encoding] }),
            );
          } catch (error) {
            expect(String(error)).toMatch(
              /no free space|other images or glyphs|None of the allowed/,
            );
            continue;
          }
          const shown = noise.map((byte, i) => (image.mask?.[i] ? byte : image.planes[0][i]));
          expect(drawWithLibrary(rom, index, noise)).toEqual(shown);
          expect(drawWithGameCode(rom, index, noise), `encoding ${encoding}`).toEqual(shown);
        }
      }
    },
    60_000,
  );

  test("is the same after many changes, once they are reverted or saved", () => {
    const rom = loadRom(name);
    const original = rom.toBytes();
    for (let change = 0; change < 12; change++) {
      changeSomething(rom);
    }
    const saved = WPCEdit.load(rom.toBytes());
    expect(isSame(saved.toBytes(), rom.toBytes())).toBe(true);
    expect(saved.fullFrames.count).toBe(rom.fullFrames.count);
    expect(saved.strings.toJSON()).toEqual(rom.strings.toJSON());
    rom.revert();
    expect(isSame(rom.toBytes(), original)).toBe(true);
    expect(rom.isModified).toBe(false);
    expect(rom.strings.toJSON()).toEqual(loadRom(name).strings.toJSON());
  }, 60_000);
});
