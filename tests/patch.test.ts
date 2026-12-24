/** rom.patch() and rom.space.add(): changing the game's code. */
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import type { Rom, WpcEditErrorCode } from "../src/WPCEdit.js";
import { hasRom, loadRom, readRom, romFiles } from "./helpers/roms.js";

/** LDA $05E4; CMPA #2; BLS +2; LDA #2; RTS */
const CODE = new Uint8Array([0xb6, 0x05, 0xe4, 0x81, 0x02, 0x23, 0x02, 0x86, 0x02, 0x39]);

const isSame = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;
const pageWithRoom = (rom: Rom) => rom.space.summary().pages.find(({ free }) => free > 64)!.page;

function expectRefused(rom: Rom, code: WpcEditErrorCode, change: () => void) {
  const before = rom.toBytes();
  expect(change).toThrow(expect.objectContaining({ name: "WpcEditError", code }));
  expect(isSame(rom.toBytes(), before)).toBe(true);
}

describe.each(romFiles)("%s", (name) => {
  test("added code is known as added when the ROM is saved and loaded again", () => {
    const rom = loadRom(name);
    const page = pageWithRoom(rom);
    const { start } = rom.space.free(page)[0];
    const address = rom.space.add(CODE, page);
    // After the marker, and with a 0x00 after it, since the code doesn't end with one.
    expect(address).toBe(start + 8);
    expect([...rom.toBytes().subarray(address, address + 12)]).toEqual([...CODE, 0x00, 0xff]);
    const end = address + CODE.length + 1;
    const saved = WPCEdit.load(rom.toBytes());
    for (const { space } of [rom, saved]) {
      expect(space.areas().filter(({ use }) => use === "added")).toEqual([
        { start, end, kind: "used", use: "added" },
      ]);
      expect(space.free(page)[0].start).toBe(end);
    }
    // What is added next goes right after it.
    expect(saved.space.add(new Uint8Array([1, 0]), page)).toBe(end);
    expect(saved.strings.add("NEXT", page)).toBe(end + 2);
  });

  test("replaces bytes only if the expected ones are there", () => {
    const rom = loadRom(name);
    const original = readRom(name);
    const address =
      rom.scores.count && rom.space.areas().find((a) => a.use === "scoreTable")!.start + 8;
    const expected = original.slice(address, address + 2);
    const bytes = new Uint8Array([0x12, 0x34]);
    expectRefused(rom, "unexpected-bytes", () =>
      rom.patch(address, { expected: new Uint8Array([expected[0], expected[1] ^ 1]), bytes }),
    );
    expectRefused(rom, "unexpected-bytes", () =>
      rom.patch(address, { expected: expected.slice(1), bytes }),
    );
    expect(rom.isModified).toBe(false);
    rom.patch(address, { expected, bytes });
    expect(rom.isModified).toBe(true);
    const changed = original.slice();
    changed.set(bytes, address);
    expect(isSame(rom.toBytes(), changed)).toBe(true);
    // The same change can't be made twice, but it can be undone.
    expectRefused(rom, "unexpected-bytes", () => rom.patch(address, { expected, bytes }));
    rom.patch(address, { expected: bytes, bytes: expected });
    expect(isSame(rom.toBytes(), original)).toBe(true);
  });

  test("refuses places outside the ROM and pages without room", () => {
    const rom = loadRom(name);
    const one = new Uint8Array([0]);
    for (const address of [-1, 0.5, NaN, rom.size]) {
      expectRefused(rom, "invalid-address", () =>
        rom.patch(address, { expected: one, bytes: one }),
      );
    }
    const pages = rom.space.summary().pages.length;
    for (const page of [-1, 0.5, pages - 1, pages]) {
      expectRefused(rom, "no-free-space", () => rom.space.add(CODE, page));
    }
    const page = pageWithRoom(rom);
    const { start, end } = rom.space.free(page)[0];
    // The marker has 8 bytes, and the 0x00 one.
    expectRefused(rom, "no-free-space", () =>
      rom.space.add(new Uint8Array(end - start - 8).fill(1), page),
    );
    expect(rom.space.add(new Uint8Array(end - start - 9).fill(1), page)).toBe(start + 8);
  });

  test("refuses a patch that makes the library lose a string table", () => {
    const rom = loadRom(name);
    const { address } = rom.strings.table("game", 0)!;
    const expected = rom.toBytes().slice(address, address + 2);
    expectRefused(rom, "would-lose-data", () =>
      rom.patch(address, { expected, bytes: new Uint8Array([0, 1]) }),
    );
  });
});

test.skipIf(!hasRom("jy_g11.1_2.rom"))("Junk Yard gets the same score in every video mode", () => {
  const rom = loadRom("jy_g11.1_2.rom");
  const loadLevel = new Uint8Array([0xb6, 0x05, 0xe4]); // LDA $05E4
  const levelOne = new Uint8Array([0x86, 0x01, 0x12]); // LDA #1; NOP
  for (const address of [0x665b, 0x67af, 0x6a69]) {
    rom.patch(rom.addresses.toFile(0x22, address), { expected: loadLevel, bytes: levelOne });
  }
  const table = rom.readTable(rom.addresses.toFile(0x22, 0x640a));
  const [first] = table.entries;
  table.entries.forEach((expected, i) => {
    const address = table.end - table.entryLength * (table.count - i);
    rom.patch(address, { expected, bytes: first });
  });
  expect(rom.readTable(table.start).entries).toEqual(Array(5).fill(first));
});
