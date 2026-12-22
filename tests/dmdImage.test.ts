/**
 * DmdImage: toPixels() and toBmp(), with made-up images.
 */
import { describe, expect, test } from "vitest";
import { DmdImage } from "../src/classes/DmdImage.js";

// A made-up plane with a fixed pseudo-random pattern
function makeImage(width: number, height: number, seed: number) {
  const data = new Uint8Array(Math.ceil(width / 8) * height);
  let value = seed;
  for (let i = 0; i < data.length; i++) {
    value = (value * 1103515245 + 12345) & 0x7fffffff;
    data[i] = value >> 16;
  }
  // Clear the unused bits at the end of each row
  const rowBytes = Math.ceil(width / 8);
  if (width % 8) {
    for (let y = 0; y < height; y++) {
      data[y * rowBytes + rowBytes - 1] &= 0xff >> (8 - (width % 8));
    }
  }
  return new DmdImage({ width, height, planes: [data], encoding: 0, address: 0 });
}

// The BMP export of the app (wpcedit 0.2.0, mainStore.exportAs1bitBmp and
// helpers/export.js writeBmp), which works for 128 x 32 images
function appBmp(source: Uint8Array, inverted: boolean, width: number, height: number) {
  const mirror = (n: number) =>
    parseInt(n.toString(2).padStart(8, "0").split("").reverse().join(""), 2);
  const image = Uint8Array.from(source, mirror);
  if (inverted) {
    for (let i = 0; i < image.length; i++) image[i] = ~image[i];
  }
  const mirrored = new Uint8Array(image.length);
  const widthInBytes = Math.ceil(width / 8);
  for (let i = 0; i < height; i++) {
    const offset = i * widthInBytes;
    mirrored.set(
      image.slice(offset, offset + widthInBytes),
      mirrored.length - widthInBytes - offset,
    );
  }
  const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
  const offset = 54 + 8;
  return new Uint8Array([
    0x42,
    0x4d,
    ...u32(offset + mirrored.length),
    ...u32(0),
    ...u32(offset),
    ...u32(40),
    ...u32(width),
    ...u32(height),
    1,
    0,
    1,
    0,
    ...u32(0),
    ...u32(mirrored.length),
    ...u32(2835),
    ...u32(2835),
    ...u32(0),
    ...u32(0),
    ...u32(0),
    ...u32(0xffffff),
    ...mirrored,
  ]);
}

// Reads pixel (x, y) from a 1-bit BMP file: 1 if it uses palette entry 1 (white)
function bmpPixel(bmp: Uint8Array, x: number, y: number) {
  const view = new DataView(bmp.buffer);
  const width = view.getInt32(18, true);
  const height = view.getInt32(22, true);
  const rowBytes = Math.ceil(width / 32) * 4;
  const pos = view.getUint32(10, true) + (height - 1 - y) * rowBytes + (x >> 3);
  return (bmp[pos] >> (7 - (x & 7))) & 1;
}

describe("toPixels", () => {
  test("gives one byte per pixel, row by row from the top left", () => {
    const image = makeImage(13, 5, 1);
    const pixels = image.toPixels();
    expect(pixels.length).toBe(13 * 5);
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 13; x++) {
        const bit = (image.planes[0][y * 2 + (x >> 3)] >> (x & 7)) & 1;
        expect(pixels[y * 13 + x]).toBe(bit);
      }
    }
  });
});

describe("toBmp", () => {
  test.each([false, true])(
    "is the same file as the app's export for 128 x 32 (inverted: %s)",
    (inverted) => {
      const image = makeImage(128, 32, 7);
      expect(Array.from(image.toBmp({ inverted }))).toEqual(
        Array.from(appBmp(image.planes[0], inverted, 128, 32)),
      );
    },
  );

  test.each([
    [42, 31],
    [5, 7],
    [33, 3],
    [128, 32],
  ])("pads the rows to 4 bytes and keeps every pixel (%i x %i)", (width, height) => {
    const image = makeImage(width, height, width + height);
    const bmp = image.toBmp();
    const view = new DataView(bmp.buffer);
    const rowBytes = Math.ceil(width / 32) * 4;
    expect(view.getInt32(18, true)).toBe(width);
    expect(view.getInt32(22, true)).toBe(height);
    expect(view.getUint32(2, true)).toBe(bmp.length);
    expect(bmp.length).toBe(62 + rowBytes * height);
    const inverted = image.toBmp({ inverted: true });
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        expect(bmpPixel(bmp, x, y)).toBe(image.pixel(x, y));
        expect(bmpPixel(inverted, x, y)).toBe(1 - image.pixel(x, y));
      }
    }
  });
});
