/** rom.checksum.update() with made-up ROMs, for sums of the other bytes from 0 to 0xFFFF. */
import { describe, expect, test } from "vitest";
import { RomChecksum } from "../src/rom/Checksum.js";
import { RomData } from "../src/rom/RomData.js";
import { codeOf } from "./helpers/codeOf.js";

/** A ROM where all bytes except the delta and the checksum have the sum. */
function romWithSum(sum: number, delta = 0) {
  const data = new Uint8Array(0x40000);
  data.fill(0xff, 0, Math.floor(sum / 0xff));
  data[Math.floor(sum / 0xff)] = sum % 0xff;
  data.set([delta >> 8, delta & 0xff], data.length - 0x14);
  const rom = new RomData();
  rom.setRom(data);
  return new RomChecksum(rom, () => undefined);
}

describe("update()", () => {
  // From 64771 the sum is so close to 0x10000 that it can start over at 0.
  const sums = [...Array.from({ length: 32 }, (_, i) => i * 0x800), 64771, 65025, 65026, 65535];

  test.each([1, 12, 99])("finds a checksum for version %i, whatever the sum is", (version) => {
    for (const sum of sums) {
      const checksum = romWithSum(sum);
      expect(checksum.update(version), `sum ${sum}`).toBe(1);
      expect(checksum.isValid, `sum ${sum}`).toBe(true);
      expect(checksum.stored & 0xff).toBe(parseInt(String(version), 16));
      expect(checksum.delta).not.toBe(0x00ff);
    }
  });

  test("keeps the version when none is given", () => {
    const checksum = romWithSum(0x1234);
    checksum.update(94);
    expect(checksum.update()).toBe(0);
    expect(checksum.update(undefined, true)).toBe(1);
    expect(checksum.isValid).toBe(true);
    expect(checksum.stored & 0xff).toBe(0x94);
  });

  test("refuses a version that doesn't have two decimal digits, and changes nothing", () => {
    for (const version of [-1, 100, 1.2, NaN, Infinity]) {
      const checksum = romWithSum(0x1234);
      expect(codeOf(() => checksum.update(version))).toBe("invalid-version");
      expect([checksum.stored, checksum.delta]).toEqual([0, 0]);
    }
  });

  test("finds a checksum when the old delta is high, or turns off the check", () => {
    for (const delta of [0xfffe, 0x00ff]) {
      const checksum = romWithSum(0x1234, delta);
      expect(checksum.update(12)).toBe(1);
      expect(checksum.isValid).toBe(true);
    }
  });
});
