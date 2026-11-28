/**
 * Unit tests for the full frame image encodings, with made-up ROMs.
 * Each test shows a difference from DMD.cpp that has been fixed.
 */
import { describe, expect, test } from "vitest";
import { ROM } from "../src/stores/ROM.js";
import { DmdDecoder } from "../src/classes/DmdDecoder.js";
import { FullFrameImageData } from "../src/stores/FullFrameImageData.js";

const tableAddress = 0x100;
const imageAddress = 0x38010; // WPC address 0x8010 in non-banked ROM (256 KB ROM)

function decodeImage(image: number[]) {
  const data = new Uint8Array(0x40000);
  data.set([0x80, 0x10, 0xff], tableAddress); // graphics table entry 0 -> 0x8010
  data.set(image, imageAddress);
  ROM.setRom(data);
  FullFrameImageData.init();
  FullFrameImageData.tableAddress = tableAddress;
  DmdDecoder.decodeFullFrameGraphic(0);
  return FullFrameImageData.planes.plane0;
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
    if (bits[i] == "1") {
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
      ff + aa.repeat(255) + // 255 data bytes 0xAA
      zero + // no skips
      two + aa + aa + // 2 data bytes 0xAA: the plane is now full (512 bytes)
      five; // DMD.cpp stops before this skip count; it must not be used
    const plane = decodeImage([0x0b, ...repeatBytes, ...packBits(stream)]);
    expect(plane.data[254]).toBe(0x00);
    expect(plane.data[255]).toBe(0xaa);
    expect(plane.data[511]).toBe(0xaa);
  });
});

describe("repeat count 0", () => {
  test("means 256 repeats, like the unsigned char in DMD.cpp (0x02)", () => {
    // special flag byte 0xAA, then 256 x 0x55 and 256 x 0x66
    const plane = decodeImage([0x02, 0xaa, 0xaa, 0x00, 0x55, 0xaa, 0x00, 0x66]);
    expect(plane.data[255]).toBe(0x55);
    expect(plane.data[256]).toBe(0x66);
    expect(plane.data[511]).toBe(0x66);
  });
});
