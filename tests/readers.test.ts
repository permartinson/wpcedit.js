/**
 * Unit tests for the small helper classes RomReader, BitReader, BitWriter
 * and FrameWriter.
 */
import { describe, expect, test } from "vitest";
import { BitReader } from "../src/decoding/BitReader.js";
import { FrameWriter } from "../src/decoding/FrameWriter.js";
import { EndOfRomError, RomReader } from "../src/decoding/RomReader.js";
import { BitWriter } from "../src/encoding/BitWriter.js";
import { CommonValues } from "../src/encoding/CommonValues.js";

function read(bytes: number[]) {
  return new RomReader(new Uint8Array([...bytes, 0, 0]), 0);
}

describe("RomReader", () => {
  test("reads bytes and moves forward", () => {
    const source = read([0x11, 0x22, 0x33]);
    expect(source.peek()).toBe(0x11);
    expect(source.next()).toBe(0x11);
    expect(source.next()).toBe(0x22);
    expect(source.position).toBe(2);
    source.skip();
    expect(source.position).toBe(3);
  });

  test("throws at the end of the ROM", () => {
    const source = new RomReader(new Uint8Array(10), 7);
    source.next();
    expect(() => source.next()).toThrow(EndOfRomError);
  });
});

describe("BitReader", () => {
  test("reads a value of 8 bits after a 0 bit", () => {
    const source = read([0b01010101, 0b11000000]);
    const bits = new BitReader(source, []);
    expect(bits.next()).toBe(0b10101011);
    expect(source.position).toBe(1);
    bits.finishByte();
    expect(source.position).toBe(2);
  });

  test("reads the place of a common value after a 1 bit", () => {
    // 1 0 is place 0, 1 110 is place 2 and 1 1111111 is place 7.
    const bits = new BitReader(read([0b10111011, 0b11111100]), [10, 11, 12, 13, 14, 15, 16, 17]);
    expect([bits.next(), bits.next(), bits.next()]).toEqual([10, 12, 17]);
  });

  test("doesn't skip a byte when the bits end with one", () => {
    const source = read([0xff]);
    const bits = new BitReader(source, [0, 1, 2, 3, 4, 5, 6, 7]);
    expect(bits.next()).toBe(7);
    bits.finishByte();
    expect(source.position).toBe(1);
  });

  test("reads what BitWriter writes", () => {
    const values = [5, 5, 200, 0, 5, 9, 1, 2, 3, 4, 6, 7, 8, 255];
    const common = new CommonValues(values);
    const writer = new BitWriter(common);
    values.forEach((value) => writer.write(value));
    const reader = new BitReader(read(writer.bytes), common.values);
    expect(values.map(() => reader.next())).toEqual(values);
  });
});

describe("FrameWriter", () => {
  test("writes rows from left to right", () => {
    const frame = new FrameWriter("rows");
    frame.write(1);
    frame.skip();
    frame.xor(3);
    expect([...frame.data.subarray(0, 3)]).toEqual([1, 0, 0]);
    expect([...frame.skipped.subarray(0, 3)]).toEqual([0, 0xff, 0]);
    expect([...frame.xorFlags.subarray(0, 3)]).toEqual([0, 0, 0xff]);
    expect([...frame.xorBits.subarray(0, 3)]).toEqual([0, 0, 3]);
  });

  test("writes columns from top to bottom, then moves to the next column", () => {
    const frame = new FrameWriter("columns");
    for (let i = 0; i < 33; i++) {
      frame.write(i + 1);
    }
    expect(frame.data[0]).toBe(1); // row 0, column 0
    expect(frame.data[16]).toBe(2); // row 1, column 0
    expect(frame.data[31 * 16]).toBe(32); // row 31, column 0
    expect(frame.data[1]).toBe(33); // row 0, column 1
  });

  test("is full after 512 bytes", () => {
    const frame = new FrameWriter("columns");
    for (let i = 0; i < 511; i++) {
      frame.write(0xaa);
    }
    expect(frame.isFull).toBe(false);
    frame.write(0xbb);
    expect(frame.isFull).toBe(true);
    expect(frame.data[511]).toBe(0xbb);
  });
});
