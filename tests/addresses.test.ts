/** rom.addresses and rom.readTable(): the addresses and tables of the game's own code. */
import { describe, expect, test } from "vitest";
import { AddressMap } from "../src/rom/AddressMap.js";
import { RomAddresses } from "../src/rom/RomAddresses.js";
import { readRomTable } from "../src/tables/romTable.js";
import { makeRom } from "./helpers/madeUpRom.js";
import { hasRom, loadRom, romFiles } from "./helpers/roms.js";

const addressesOf = (size: number) => new RomAddresses(() => new AddressMap(size));
const invalid = expect.objectContaining({ name: "WpcEditError", code: "invalid-address" });

describe("addresses", () => {
  const addresses = addressesOf(0x80000);

  test.each([
    [0, 0x20, 0x4000, "20:4000"],
    [0xa40d, 0x22, 0x640d, "22:640d"],
    [0x77fff, 0x3d, 0x7fff, "3d:7fff"],
    [0x78000, 0xff, 0x8000, "ff:8000"],
    [0x7ffff, 0xff, 0xffff, "ff:ffff"],
  ])("position %i is page %i, address %i", (position, page, address, text) => {
    expect(addresses.toGame(position)).toEqual({ page, address });
    expect(addresses.toFile(page, address)).toBe(position);
    expect(addresses.format(position)).toBe(text);
  });

  test("writes a page below 0x10 with two digits", () => {
    expect(addressesOf(0x100000).format(0x4001)).toBe("01:4001");
  });

  test.each([
    [0x20000, "38:4000"],
    [0x40000, "30:4000"],
    [0x80000, "20:4000"],
    [0x100000, "00:4000"],
  ])("the first page of a ROM with %i bytes is %s", (size, text) => {
    expect(addressesOf(size).format(0)).toBe(text);
  });

  test("the page doesn't matter for the fixed area", () => {
    expect(addresses.toFile(0x22, 0x8000)).toBe(0x78000);
  });

  test("refuses what isn't in the ROM", () => {
    for (const position of [-1, 0x80000, 1.5, NaN]) {
      expect(() => addresses.toGame(position)).toThrow(invalid);
      expect(() => addresses.format(position)).toThrow(invalid);
    }
    for (const [page, address] of [
      [0x1f, 0x4000],
      [0x3e, 0x4000],
      [0x22, 0x3fff],
      [0xff, 0x10000],
      [0xff, 0x4000],
      [0x22, 0x4000 + 0.5],
      [0x22 + 0.5, 0x4000],
    ]) {
      expect(() => addresses.toFile(page, address)).toThrow(invalid);
    }
  });
});

describe("tables", () => {
  test("reads the entries, and where the table starts and ends", () => {
    const rom = makeRom([[0x4100, [0, 2, 3, 1, 2, 3, 4, 5, 6]]]);
    expect(readRomTable(rom, 0x4100)).toEqual({
      start: 0x4100,
      end: 0x4109,
      count: 2,
      entryLength: 3,
      entries: [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])],
    });
  });

  test("a table can end where its page ends, but not after it", () => {
    const rom = makeRom([
      [0x7ffb, [0, 1, 2]],
      [0xbffc, [0, 1, 2]],
      [0x3fffb, [0, 1, 2]],
      [0x3bffe, [0, 1, 2]],
    ]);
    expect(readRomTable(rom, 0x7ffb)?.end).toBe(0x8000);
    expect(readRomTable(rom, 0xbffc)).toBeUndefined();
    expect(readRomTable(rom, 0x3fffb)?.end).toBe(0x40000);
    // The fixed area is two pages that the game always sees.
    expect(readRomTable(rom, 0x3bffe)?.end).toBe(0x3c003);
  });

  test("there is no table without entries", () => {
    const rom = makeRom([[0x4100, [0, 0, 3, 0, 5, 0]]]);
    expect(readRomTable(rom, 0x4100)).toBeUndefined();
    expect(readRomTable(rom, 0x4103)).toBeUndefined();
  });
});

describe.each(romFiles)("%s", (name) => {
  test("every string table can be read as a table", () => {
    const rom = loadRom(name);
    const tables = rom.strings.tables().filter(({ address }) => address >= 0);
    expect(tables.length).toBeGreaterThan(0);
    for (const { address } of tables) {
      const { page, address: wpcAddress } = rom.addresses.toGame(address);
      expect(rom.readTable(rom.addresses.toFile(page, wpcAddress)).start).toBe(address);
    }
  });

  test("refuses a table outside the ROM", () => {
    const rom = loadRom(name);
    for (const address of [-1, rom.size, rom.size - 1, 0.5, NaN]) {
      expect(() => rom.readTable(address)).toThrow(expect.objectContaining({ code: "not-found" }));
    }
  });
});

test.skipIf(!hasRom("jy_g11.1_2.rom"))("reads the scores of Run From Spike in Junk Yard", () => {
  const rom = loadRom("jy_g11.1_2.rom");
  const table = rom.readTable(rom.addresses.toFile(0x22, 0x640a));
  expect(table).toMatchObject({ start: 0xa40a, end: 0xa467, count: 5, entryLength: 18 });
  const starts = table.entries.map((e) => Number(Buffer.from(e.subarray(0, 6)).toString("hex")));
  expect(starts).toEqual([1e6, 2e6, 3e6, 4e6, 5e6]);
});
