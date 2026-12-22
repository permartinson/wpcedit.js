/**
 * Images in: DmdImage.fromPixels() and DmdImage.fromBmp(). With ROM files,
 * every full frame image and glyph is written with toBmp() and read back
 * with fromBmp(), and must be the same.
 */
import { describe, expect, test } from "vitest";
import { DmdImage, WPCEdit, WpcEditError } from "../src/WPCEdit.js";
import { makeRandom } from "./helpers/random.js";
import { loadRom, graphicRoms } from "./helpers/roms.js";

/** A BMP file with a palette (1, 4 or 8 bits) or true colour (24 or 32 bits). */
function bmp(
  width: number,
  height: number,
  bits: number,
  colourAt: (x: number, y: number) => number,
  palette: number[] = [],
  topDown = false,
) {
  const rowBytes = Math.ceil((width * bits) / 32) * 4;
  const headerSize = 14 + 40 + 4 * palette.length;
  const file = new Uint8Array(headerSize + rowBytes * height);
  const view = new DataView(file.buffer);
  file[0] = 0x42;
  file[1] = 0x4d;
  view.setUint32(2, file.length, true);
  view.setUint32(10, headerSize, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, topDown ? -height : height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, bits, true);
  view.setUint32(46, palette.length, true);
  palette.forEach((c, i) => view.setUint32(54 + 4 * i, c, true));
  for (let y = 0; y < height; y++) {
    const row = headerSize + (topDown ? y : height - 1 - y) * rowBytes;
    for (let x = 0; x < width; x++) {
      const v = colourAt(x, y);
      if (bits === 1) file[row + (x >> 3)] |= v << (7 - (x & 7));
      if (bits === 4) file[row + (x >> 1)] |= v << (x & 1 ? 0 : 4);
      if (bits === 8) file[row + x] = v;
      if (bits >= 24) {
        const at = row + (bits / 8) * x;
        file[at] = v & 0xff;
        file[at + 1] = (v >> 8) & 0xff;
        file[at + 2] = (v >> 16) & 0xff;
      }
    }
  }
  return file;
}

const pattern = (x: number, y: number) => ((x * 3 + y) % 5 === 0 ? 1 : 0);
const pixels = (w: number, h: number) =>
  Array.from({ length: w * h }, (_, i) => pattern(i % w, Math.floor(i / w)));

describe("fromPixels", () => {
  test("packs the pixels like the decoder: lowest bit leftmost, rows of whole bytes", () => {
    const image = DmdImage.fromPixels(
      10,
      2,
      [1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0],
    );
    expect(Array.from(image.planes[0])).toEqual([0x01, 0x03, 0x02, 0x00]);
    expect(image.mask).toBeNull();
    expect(Array.from(image.toPixels())).toEqual([
      1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
  });

  test("makes a mask of whole bytes, and clears the pixels under it", () => {
    const mask = Array.from({ length: 128 * 32 }, (_, i) => (i % 128 < 16 ? 1 : 0));
    const lit = new Array(128 * 32).fill(1);
    const image = DmdImage.fromPixels(128, 32, lit, { mask });
    expect(image.mask![0]).toBe(0xff);
    expect(image.mask![1]).toBe(0xff);
    expect(image.mask![2]).toBe(0x00);
    expect(image.planes[0][0]).toBe(0x00);
    expect(image.planes[0][2]).toBe(0xff);
    // The encoder takes it as it is.
    expect(WPCEdit.encodeFullFrame(image).encoding).toBeGreaterThanOrEqual(0x08);
  });

  test("a mask with no transparent pixels is no mask", () => {
    expect(
      DmdImage.fromPixels(8, 1, [1, 1, 1, 1, 0, 0, 0, 0], { mask: new Array(8).fill(0) }).mask,
    ).toBeNull();
  });

  test("takes a second plane for bi-color sprites", () => {
    const image = DmdImage.fromPixels(8, 1, [1, 0, 0, 0, 0, 0, 0, 0], {
      plane1: [0, 1, 0, 0, 0, 0, 0, 0],
    });
    expect(image.planes.map((p) => p[0])).toEqual([0x01, 0x02]);
  });

  test("refuses the wrong number of pixels and a mask that covers part of a byte", () => {
    expect(() => DmdImage.fromPixels(8, 2, new Array(15).fill(0))).toThrow(
      /15 values, but a 8 x 2 image has 16/,
    );
    const mask = new Array(16).fill(0);
    mask[11] = 1;
    expect(() => DmdImage.fromPixels(16, 1, new Array(16).fill(0), { mask })).toThrow(
      /pixels 8-15 in row 0/,
    );
    expect(() => DmdImage.fromPixels(0, 1, [])).toThrow(/not an image size/);
  });
});

describe("fromBmp", () => {
  test("refuses a broken file with a WpcEditError, whatever is wrong with it", () => {
    const { below } = makeRandom(9);
    const whole = DmdImage.fromPixels(20, 10, new Array(200).fill(1)).toBmp();
    const headersLength = 62;
    for (let round = 0; round < 2000; round++) {
      const file = whole.slice(0, below(2) === 0 ? whole.length : below(whole.length));
      for (let i = 0; i < 3; i++) {
        file[below(headersLength)] = [0, 1, 0xff, below(256)][below(4)];
      }
      try {
        DmdImage.fromBmp(file);
      } catch (error) {
        expect(error).toBeInstanceOf(WpcEditError);
      }
    }
  });

  const expected = pixels(13, 5);

  test("reads 1, 4, 8, 24 and 32 bits per pixel, bottom-up and top-down", () => {
    const files = [
      bmp(13, 5, 1, pattern, [0x000000, 0xffffff]),
      bmp(13, 5, 4, (x, y) => pattern(x, y) * 3, [0x000000, 0x111111, 0x222222, 0xff8000]),
      bmp(13, 5, 8, (x, y) => pattern(x, y) + 7, [
        ...new Array(7).fill(0x123456),
        0x000000,
        0xffffff,
      ]),
      bmp(13, 5, 24, (x, y) => (pattern(x, y) ? 0xf29540 : 0x101010)),
      bmp(13, 5, 32, (x, y) => (pattern(x, y) ? 0xffffff : 0x000000)),
      bmp(13, 5, 1, pattern, [0x000000, 0xffffff], true),
    ];
    for (const file of files) {
      const image = DmdImage.fromBmp(file);
      expect([image.width, image.height]).toEqual([13, 5]);
      expect(Array.from(image.toPixels())).toEqual(expected);
    }
  });

  test("the darker colour is unlit, also when the palette is the other way round", () => {
    const file = bmp(13, 5, 1, (x, y) => 1 - pattern(x, y), [0xffffff, 0x000000]);
    expect(Array.from(DmdImage.fromBmp(file).toPixels())).toEqual(expected);
    expect(Array.from(DmdImage.fromBmp(file, { inverted: true }).toPixels())).toEqual(
      expected.map((p) => 1 - p),
    );
  });

  test("a picture in one colour is unlit if black, lit otherwise", () => {
    expect(
      DmdImage.fromBmp(bmp(8, 1, 24, () => 0))
        .toPixels()
        .every((p) => p === 0),
    ).toBe(true);
    expect(
      DmdImage.fromBmp(bmp(8, 1, 24, () => 0xff8000))
        .toPixels()
        .every((p) => p === 1),
    ).toBe(true);
  });

  test("refuses more than two colours, compression and files that aren't BMP", () => {
    expect(() => DmdImage.fromBmp(bmp(3, 1, 24, (x) => x * 0x404040))).toThrow(
      /more than two colours/,
    );
    const compressed = bmp(8, 1, 8, () => 0, [0, 0xffffff]);
    compressed[30] = 1; // BI_RLE8
    expect(() => DmdImage.fromBmp(compressed)).toThrow(/compressed/);
    expect(() => DmdImage.fromBmp(new Uint8Array(100))).toThrow(/not a BMP/);
    const short = bmp(8, 8, 24, () => 0).slice(0, 80);
    expect(() => DmdImage.fromBmp(short)).toThrow(/shorter/);
  });
});

describe.skipIf(graphicRoms.length === 0)(
  "toBmp() and fromBmp() with every image in the ROMs",
  () => {
    test.each(graphicRoms)("%s", (name) => {
      const rom = loadRom(name);
      let different = 0;
      const equal = (a: Uint8Array, b: Uint8Array) =>
        a.length === b.length && a.every((v, i) => v === b[i]);
      const same = (image: DmdImage, plane: number) => {
        const pixels = image.toPixels(plane);
        if (!equal(DmdImage.fromBmp(image.toBmp({ plane })).toPixels(), pixels)) {
          different++;
        }
        if (
          !equal(
            DmdImage.fromBmp(image.toBmp({ plane, inverted: true }), { inverted: true }).toPixels(),
            pixels,
          )
        ) {
          different++;
        }
      };
      for (const image of rom.fullFrames) {
        if (image !== null) {
          same(image, 0);
        }
      }
      for (const font of rom.fonts) {
        for (const [, glyph] of font) {
          if (glyph !== null && glyph.width > 0 && glyph.height > 0) {
            glyph.planes.forEach((_, plane) => same(glyph, plane));
          }
        }
      }
      expect(different).toBe(0);
    });
  },
);
