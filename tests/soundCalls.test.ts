/** rom.soundCalls: which tracks the games play by number. */
import { describe, expect, test } from "vitest";
import { RomData } from "../src/rom/RomData.js";
import { SoundCalls } from "../src/sounds/SoundCalls.js";
import { WPCEdit } from "../src/WPCEdit.js";
import { hasRom, loadRom, readRom, romFiles } from "./helpers/roms.js";

const isSame = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;
const throwsCode = (code: string) => expect.objectContaining({ name: "WpcEditError", code });

/** These games have functions of their own for sounds. Their tables have at most one call. */
const withoutCalls = ["fshtl_5.rom", "hurcnl_2.rom", "cp_g11.1_6.rom"];

describe.each(romFiles)("%s", (name) => {
  test("has sound calls", () => {
    const { soundCalls } = loadRom(name);
    const all = [...soundCalls];
    expect(all.length).toBe(soundCalls.count);
    expect(all.map(({ number }) => number)).toEqual(all.map((_, i) => i + 1));
    expect(all.filter(({ isList, tracks }) => !isList && tracks.length !== 1)).toEqual([]);
    expect(soundCalls.count > 50).toBe(!withoutCalls.includes(name));
    for (const number of [0, -1, 1.5, soundCalls.count + 1]) {
      expect(soundCalls.get(number)).toBeUndefined();
    }
  });

  test("the map of the ROM has the table and its lists", () => {
    const rom = loadRom(name);
    // Some games have lists that no call leads to. They are unknown, and split the area.
    const [table, ...others] = rom.space.areas().filter(({ use }) => use === "soundTable");
    expect(others.length).toBeLessThanOrEqual(2);
    const { start, end, count, entryLength } = rom.readTable(table.start);
    expect(count).toBe(rom.soundCalls.count + 1);
    expect(table.end).toBeGreaterThanOrEqual(end);
    for (const { number, address } of rom.soundCalls) {
      expect(address).toBe(start + 3 + number * entryLength);
    }
  });

  test.skipIf(withoutCalls.includes(name))("changes one track and nothing else", () => {
    const rom = loadRom(name);
    const before = [...rom.soundCalls];
    const list = before.find(({ isList, tracks }) => isList && tracks.length > 0)!;
    const single = before.find(({ isList }) => !isList)!;
    const last = list.tracks.length - 1;
    rom.soundCalls.edit(single.number, 0x12);
    rom.soundCalls.edit(list.number, 0x23, last);
    expect(rom.soundCalls.get(single.number)).toEqual({ ...single, tracks: [0x12] });
    expect(rom.soundCalls.get(list.number)).toEqual({
      ...list,
      tracks: [...list.tracks.slice(0, last), 0x23],
    });
    expect([...WPCEdit.load(rom.toBytes()).soundCalls]).toEqual([...rom.soundCalls]);
    rom.soundCalls.edit(single.number, single.tracks[0]);
    rom.soundCalls.edit(list.number, list.tracks[last], last);
    expect(isSame(rom.toBytes(), readRom(name))).toBe(true);
  });

  test("refuses other calls and tracks", () => {
    const rom = loadRom(name);
    const { count } = rom.soundCalls;
    for (const [number, index] of [
      [0, 0],
      [count + 1, 0],
      [1.5, 0],
      [1, 1000],
      [1, -1],
    ]) {
      expect(() => rom.soundCalls.edit(number, 1, index)).toThrow(throwsCode("not-found"));
    }
    for (const track of count === 0 ? [] : [-1, 1.5, 0x10000, NaN]) {
      expect(() => rom.soundCalls.edit(1, track)).toThrow(throwsCode("invalid-track"));
    }
    expect(rom.isModified).toBe(false);
  });
});

test.skipIf(!hasRom("jy_g11.1_2.rom"))(
  "Junk Yard has the tracks that it plays in an emulator",
  () => {
    const { soundCalls } = loadRom("jy_g11.1_2.rom");
    const tracks = [0x06, 0x09, 0x08, 0x2e].map((number) => soundCalls.get(number)?.tracks);
    expect(tracks).toEqual([[0x79], [0x7c], [0x7b], [0x7d]]);
    expect(loadRom("jy_g11.1_2.rom").addresses.format(soundCalls.codeAddress)).toBe("ff:bf1f");
  },
);

/** A ROM with nothing but the function that makes a sound call, and a table with some entries. */
function madeUpGame(entryLength: number, entries: readonly number[][], lists: readonly number[]) {
  const bytes = new Uint8Array(0x20000);
  const fixedStart = bytes.length - 0x8000;
  const [functionAt, pointerAt, tableAt] = [fixedStart + 0x3000, fixedStart + 0x200, 0x4000];
  // prettier-ignore
  const code = [0x34, 0x76, 0x32, 0x7d, 0x10, 0xaf, 0x61, 0xd6, 0x11, 0xe7, 0xe4, 0x8e, 0x82, 0x00];
  bytes[0] = 0x38; // The number of the first page.
  bytes.set(code, functionAt);
  bytes.set([0x40, 0x00, 0x39], pointerAt);
  bytes.set([0, entries.length, entryLength, ...entries.flat(), ...lists], tableAt);
  const rom = new RomData();
  rom.setRom(bytes);
  const soundCalls = new SoundCalls({
    rom,
    write: (writes) => writes.forEach(({ address, bytes: value }) => bytes.set(value, address)),
  });
  return { bytes, rom, soundCalls, entriesAt: tableAt + 3 };
}

const tracksOf = (soundCalls: SoundCalls) => [...soundCalls].map(({ tracks }) => tracks);

describe("a game from before DCS sound", () => {
  // The list starts after 3 bytes and 4 entries: 0x4017.
  const entries = [
    [0x00, 0x00, 0x10, 0x00, 0x00],
    [0x86, 0x21, 0x40, 0x00, 0x28],
    [0x15, 0x26, 0x80, 0x00, 0x32],
    [0x40, 0x17, 0x80, 0x00, 0x33],
  ];
  const list = [0x04, 0x9b, 0x01, 0x20, 0x0c, 0x4a, 0x06, 0x80, 0x02, 0x01, 0x20, 0x09, 0x03];
  const game = () => madeUpGame(5, entries, list);

  test("has tracks with one byte, and speech from 7A00", () => {
    const { soundCalls } = game();
    expect(tracksOf(soundCalls)).toEqual([[0x86], [0x7a15], [0x9b, 0x7a4a]]);
    expect(soundCalls.get(3)?.isList).toBe(true);
    expect(soundCalls.areas()).toMatchObject([
      { start: 0x4000, end: 0x4017 },
      { start: 0x4017, end: 0x4017 + list.length },
    ]);
  });

  test("can change a sound to speech, and back", () => {
    const { bytes, soundCalls, entriesAt } = game();
    const before = bytes.slice();
    soundCalls.edit(1, 0x7a22);
    soundCalls.edit(2, 0x99);
    soundCalls.edit(3, 0x7a23, 0);
    soundCalls.edit(3, 0x98, 1);
    soundCalls.invalidate();
    expect(tracksOf(soundCalls)).toEqual([[0x7a22], [0x99], [0x7a23, 0x98]]);
    expect([...bytes.slice(entriesAt + 5, entriesAt + 15)]).toEqual([
      0x22, 0x21, 0x40, 0x00, 0x2a, 0x99, 0x26, 0x80, 0x00, 0x30,
    ]);
    // 0B and 05 play the same kind on the channels of 04 and 0C.
    expect([...bytes.slice(0x4017, 0x401d)]).toEqual([0x0b, 0x23, 0x01, 0x20, 0x05, 0x98]);
    soundCalls.edit(1, 0x86);
    soundCalls.edit(2, 0x7a15);
    soundCalls.edit(3, 0x9b, 0);
    soundCalls.invalidate();
    soundCalls.edit(3, 0x7a4a, 1);
    expect(isSame(bytes, before)).toBe(true);
  });

  test("refuses numbers with two bytes", () => {
    for (const track of [0x100, 0x79ff, 0x7b00, -1]) {
      expect(() => game().soundCalls.edit(1, track)).toThrow(throwsCode("invalid-track"));
    }
  });
});

test("entries can have 7 bytes", () => {
  const entries = [
    [0x00, 0x50, 0x00, 0x00, 0x01, 0x00, 0x00],
    [0x02, 0x70, 0x00, 0x34, 0x10, 0x00, 0x30],
  ];
  expect(tracksOf(madeUpGame(7, entries, []).soundCalls)).toEqual([[0x270]]);
});

test("finds no calls if a list has something else than steps, or no end", () => {
  const entries = [
    [0x00, 0x50, 0x00, 0x01, 0x00, 0x00],
    [0x40, 0x0f, 0x00, 0x01, 0x00, 0x29],
  ];
  expect(tracksOf(madeUpGame(6, entries, [0x04, 0x01, 0x02, 0x03]).soundCalls)).toEqual([[0x102]]);
  expect(madeUpGame(6, entries, [0x04, 0x01, 0x02, 0x44, 0x03]).soundCalls.count).toBe(0);
  const { soundCalls } = madeUpGame(6, entries, [0x04, 0x01, 0x02]);
  expect([soundCalls.count, soundCalls.codeAddress]).toEqual([0, -1]);
});
