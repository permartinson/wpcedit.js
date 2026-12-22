/**
 * Unit tests for the full frame image encodings, with made-up ROMs.
 */
import { describe, expect, test } from "vitest";
import { decodeFullFrame } from "../src/decoding/decodeFullFrame.js";

const imageAddress = 0x38010;

function decodeImage(image: number[]) {
  const data = new Uint8Array(0x40000);
  data.set(image, imageAddress);
  return decodeFullFrame(data, imageAddress)!;
}

describe("encoding 0x00 (raw)", () => {
  test("keeps all 512 bytes of the image", () => {
    const pixels = Array.from({ length: 512 }, (_, i) => i & 0xff);
    const plane = decodeImage([0x00, ...pixels]);
    expect(plane.data.length).toBe(512);
    expect(Array.from(plane.data)).toEqual(pixels);
  });
});

// Packs a string of "0" and "1" into bytes, first bit in bit 7.
function packBits(bits: string) {
  const bytes = new Array(Math.ceil(bits.length / 8) + 1).fill(0);
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] === "1") {
      bytes[i >> 3] |= 0x80 >> (i & 7);
    }
  }
  return bytes;
}

describe("encoding 0x0A/0x0B (bit stream with repeat bytes)", () => {
  test("stops when the plane is full, without writing over the last byte", () => {
    // Repeat bytes, selected by 1 to 5 one-bits followed by a zero-bit
    const repeatBytes = [0xaa, 0xff, 0x00, 0x02, 0x05, 0, 0, 0];
    const [aa, ff, zero, two, five] = ["10", "110", "1110", "11110", "111110"];
    const stream =
      zero + // first count 0: start with skips
      ff + // skip 255 bytes
      ff +
      aa.repeat(255) + // 255 data bytes 0xAA
      zero + // no skips
      two +
      aa +
      aa + // 2 data bytes 0xAA: the plane is now full (512 bytes)
      five; // the image is complete before this skip count; it must not be used
    const plane = decodeImage([0x0b, ...repeatBytes, ...packBits(stream)]);
    expect(plane.data[254]).toBe(0x00);
    expect(plane.data[255]).toBe(0xaa);
    expect(plane.data[511]).toBe(0xaa);
  });
});

describe("encoding 0x03 (lengths of runs of pixels)", () => {
  const [one, two, eight] = ["01", "1001", "111001"];
  const long = "00"; // 15 pixels, and the run goes on
  const end = one;

  test("starts with unlit pixels, the leftmost in the lowest bit", () => {
    // 4096 pixels: 1 unlit (stored as 2), 8 lit, and the rest unlit.
    const rest = long.repeat(272) + "1100"; // 272 x 15 + 7
    const image = decodeImage([0x03, ...packBits(two + eight + rest + end)]);
    expect([...image.data.subarray(0, 3)]).toEqual([0b11111110, 0b00000001, 0]);
    expect(image.data.subarray(2).every((byte) => byte === 0)).toBe(true);
  });

  test("ends with one more code, and at a whole byte", () => {
    const rest = long.repeat(273) + two; // 273 x 15 + 2 = 4097
    const bits = rest + end;
    const image = decodeImage([0x03, ...packBits(bits)]);
    expect(image.size).toBe(1 + Math.ceil(bits.length / 8));
  });
});

describe("repeat count 0", () => {
  test("means 256 repeats (0x02)", () => {
    // special flag byte 0xAA, then 256 x 0x55 and 256 x 0x66
    const plane = decodeImage([0x02, 0xaa, 0xaa, 0x00, 0x55, 0xaa, 0x00, 0x66]);
    expect(plane.data[255]).toBe(0x55);
    expect(plane.data[256]).toBe(0x66);
    expect(plane.data[511]).toBe(0x66);
  });
});
