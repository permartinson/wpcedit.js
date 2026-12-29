/** Text that the code loads directly, also in more than one place. */
import { describe, expect, test } from "vitest";
import { findCodeStrings } from "../src/strings/codeStrings.js";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { makeRom } from "./helpers/madeUpRom.js";
import { hasRom, loadRom } from "./helpers/roms.js";

const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));

describe("findCodeStrings()", () => {
  /** LDX #address; JSR $9000 */
  const show = (address: number) => [0x8e, address >> 8, address & 0xff, 0xbd, 0x90, 0x00];
  const texts = [...ascii("ANN"), 0, ...ascii("BOB"), 0, ...ascii("EVA"), 0];
  const [ann, bob, eva] = [0x4100, 0x4104, 0x4108];

  test("gives a text once, with every place in the code that loads it", () => {
    const code = [ann, bob, eva, bob].flatMap(show);
    const table = findCodeStrings(
      makeRom([
        [0x100, texts],
        [0x200, code],
      ]),
      [],
    );
    expect(table?.entries).toEqual([
      expect.objectContaining({ index: 0, address: 0x100, pointerAddress: 0x201 }),
      expect.objectContaining({
        index: 1,
        address: 0x104,
        codeAddress: 0x206,
        pointerAddress: 0x207,
        otherPointerAddresses: [0x213],
      }),
      expect.objectContaining({ index: 2, address: 0x108, pointerAddress: 0x20d }),
    ]);
    expect(table?.entries[0]).not.toHaveProperty("otherPointerAddresses");
  });
});

const dirtyHarry = "harr_lx2.rom";

describe.skipIf(!hasRom(dirtyHarry))("Dirty Harry, which loads a name in two places", () => {
  const name = "GREG MCKAY";
  const longerName = "GREGORY MCKAY";
  const find = (rom: Rom, expected: string) =>
    rom.strings.table("code", 0, null)?.entries.find(({ text }) => text === expected);

  test("shows a longer name in both", () => {
    const rom = loadRom(dirtyHarry);
    const original = rom.toBytes();
    const entry = find(rom, name)!;
    const pointers = [entry.pointerAddress, ...(entry.otherPointerAddresses ?? [])];
    expect(pointers).toHaveLength(2);

    const address = rom.strings.add(longerName, Math.floor(entry.address / 0x4000));
    const moved = rom.strings.move(entry, address).entry;

    expect(moved.text).toBe(longerName);
    expect([moved.pointerAddress, ...(moved.otherPointerAddresses ?? [])]).toEqual(pointers);
    const references = rom.findReferences(address).map((reference) => reference.address);
    expect(references).toEqual(expect.arrayContaining(pointers));
    const saved = WPCEdit.load(rom.toBytes());
    expect(find(saved, name)).toBeUndefined();
    expect(find(saved, longerName)).toEqual(moved);

    rom.strings.move(moved, entry.address);
    expect(find(rom, name)).toEqual(entry);
    for (const pointer of pointers) {
      expect(rom.toBytes().subarray(pointer, pointer + 2)).toEqual(
        original.subarray(pointer, pointer + 2),
      );
    }
  });
});
