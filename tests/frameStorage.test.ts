/**
 * The ways games store full frame images: with a plain type byte, a
 * scrambled one or none, and with a mirrored upper half. With made-up ROMs.
 */
import { describe, expect, test } from "vitest";
import { decodeFullFrame } from "../src/decoding/decodeFullFrame.js";
import {
  PLAIN,
  readTypeByte,
  toStoredBytes,
  WITHOUT_TYPE_BYTE,
  writableEncodings,
} from "../src/decoding/FrameStorage.js";
import type { FrameStorage } from "../src/decoding/FrameStorage.js";

const SCRAMBLED: FrameStorage = { hasTypeByte: true, scramble: { xor: 0x85, subtractedByte: 3 } };
const MIRRORED: FrameStorage = { hasTypeByte: true, isType4Mirrored: true };

/** Encoding 0x01: the flag 0xAA, then 256 x 0x55 and 256 x 0x66, column by column. */
const image = [0xaa, 0xaa, 0x00, 0x55, 0xaa, 0x00, 0x66];

function decode(bytes: ArrayLike<number>, storage: FrameStorage) {
  const rom = new Uint8Array(0x40000);
  rom.set(bytes, 0x100);
  return decodeFullFrame(rom, 0x100, storage);
}

describe("an image without a type byte", () => {
  test("is in encoding 0x01", () => {
    const decoded = decode(image, WITHOUT_TYPE_BYTE)!;
    expect(decoded.encoding).toBe(0x01);
    expect(decoded.size).toBe(image.length);
    expect(decoded.data).toEqual(decode([0x01, ...image], PLAIN)!.data);
  });

  test("can only be written in encoding 0x01", () => {
    expect(writableEncodings([0x00, 0x01, 0x02], WITHOUT_TYPE_BYTE)).toEqual([0x01]);
    const stored = toStoredBytes(new Uint8Array([0x01, ...image]), WITHOUT_TYPE_BYTE);
    expect([...stored]).toEqual(image);
  });
});

describe("an image with a scrambled type byte", () => {
  test("is stored so that the game reads the right type", () => {
    for (let typeByte = 0; typeByte <= 0xff; typeByte++) {
      const stored = toStoredBytes(new Uint8Array([typeByte, 1, 2, 0xf3]), SCRAMBLED);
      expect(readTypeByte(stored, 0, SCRAMBLED)).toBe(typeByte);
      expect([...stored.subarray(1)]).toEqual([1, 2, 0xf3]);
    }
  });

  test("shows the same as with a plain type byte", () => {
    const plain = new Uint8Array([0x01, ...image]);
    const decoded = decode(toStoredBytes(plain, SCRAMBLED), SCRAMBLED)!;
    expect(decoded.typeByte).toBe(0x01);
    expect(decoded).toEqual(decode(plain, PLAIN));
  });
});

describe("an image whose upper half is mirrored", () => {
  test("has its lower half upside down from the upper half", () => {
    const upperHalf = Array.from({ length: 256 }, (_, i) => i >> 1);
    const decoded = decode([0x04, 0x02, 0xaa, ...upperHalf, 0x77], MIRRORED)!;
    const row = (index: number) => [...decoded.data.subarray(16 * index, 16 * index + 16)];
    expect(row(0)).toEqual(upperHalf.slice(0, 16));
    expect(row(16)).toEqual(row(15));
    expect(row(31)).toEqual(row(0));
    expect(decoded.size).toBe(3 + upperHalf.length);
  });

  test("isn't an image if the ROM ends before the second type byte", () => {
    const rom = new Uint8Array(0x100).fill(0x04);
    // The last two bytes are the reset vector.
    expect(decodeFullFrame(rom, 0x100 - 3, MIRRORED)).toBeUndefined();
    expect(decodeFullFrame(rom, 0x100 - 4, MIRRORED)?.size).toBe(3);
  });

  test("isn't written as encoding 0x04, which the game has no code for", () => {
    expect(writableEncodings([0x00, 0x04, 0x05], MIRRORED)).toEqual([0x00, 0x05]);
  });
});
