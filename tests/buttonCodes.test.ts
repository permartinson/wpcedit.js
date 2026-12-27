/** rom.buttonCodes: the codes that the player can enter with the buttons. */
import { describe, expect, test } from "vitest";
import { ButtonCodes } from "../src/codes/ButtonCodes.js";
import { WPCEdit } from "../src/WPCEdit.js";
import { knownButtonCodes } from "./helpers/knownButtonCodes.js";
import { knownRoms } from "./helpers/knownRoms.js";
import { makeRom } from "./helpers/madeUpRom.js";
import type { RomContents } from "./helpers/madeUpRom.js";
import { hasRom, loadRom, readRom, romFiles, romId } from "./helpers/roms.js";

describe.each(romFiles)("%s", (name) => {
  test.skipIf(!knownRoms.has(romId(readRom(name))))("has the codes that the game knows", () => {
    const codes = loadRom(name).buttonCodes.map(
      ({ form, numbers }) => `${form} ${numbers.join("-")}`,
    );
    expect(codes.sort()).toEqual(knownButtonCodes(romId(readRom(name))).sort());
  });

  test("the map of the ROM has the tables", () => {
    const rom = loadRom(name);
    const tables = rom.space.areas().filter(({ use }) => use === "codeTable");
    for (const { form, address } of rom.buttonCodes) {
      const isInTable = tables.some(({ start, end }) => start <= address && address < end);
      expect(isInTable).toBe(form !== "compares");
    }
  });

  test("a larger ROM has the same codes", () => {
    const rom = loadRom(name);
    const describeCodes = () =>
      rom.buttonCodes.map(({ numbers, address, handlerAddress }) =>
        [numbers.join("-"), address, handlerAddress]
          .map((it) => (typeof it === "number" ? rom.addresses.format(it) : it))
          .join(" "),
      );
    const before = describeCodes();
    const size = rom.expandableTo.at(-1);
    if (size !== undefined) {
      rom.expand(size);
    }
    expect(describeCodes()).toEqual(before);
    expect(WPCEdit.load(rom.toBytes()).buttonCodes).toEqual(rom.buttonCodes);
  });
});

/** The place in the code that the emulator came to when the code was entered. */
test.each([
  ["mm_g11.1_0.rom", [2, 18, 5], "BRE", "3b:770b"],
  ["jy_g11.1_2.rom", [1, 1, 6, 5], undefined, "20:6bdd"],
  ["shad_x6.rom", [13, 1, 2, 0, 0], "MAB", "3d:799b"],
  ["addam_l7.rom", [7, 14, 20], "GNT", "36:7e0a"],
  ["brose_l4.rom", [3, 15, 23], "COW", "30:7d39"],
])("%s has the code %s", (name, numbers, letters, handler) => {
  if (!hasRom(name)) {
    return;
  }
  const rom = loadRom(name);
  const code = rom.buttonCodes.find((it) => it.numbers.join() === numbers.join());
  expect(code?.letters).toBe(letters);
  expect(code && rom.addresses.format(code.handlerAddress)).toBe(handler);
});

const codesIn = (contents: RomContents) => new ButtonCodes(makeRom(contents)).all();

/** The bytes with one of them changed. */
const withByte = (bytes: readonly number[], index: number, value: number) =>
  bytes.map((byte, i) => (i === index ? value : byte));

/** The first page starts at the position 0, and at the address 0x4000 for the game. */
const AT = 0x100;

describe("a table with a function for each code", () => {
  // Two entries end at 0x410b, and the functions are at 0x4200 and 0x9000.
  const header = [0x00, 0x02, 0x04];
  const fixed = [...header, 0x41, 0x0b, 0x42, 0x00, 0x41, 0x0e, 0x90, 0x00, 13, 1, 2, 2, 2, 2];
  const varied = [
    ...header,
    0x41,
    0x0b,
    0x42,
    0x00,
    0x41,
    0x0e,
    0x90,
    0x00,
    7,
    11,
    0,
    9,
    9,
    9,
    9,
    0,
  ];

  const endless = [...header, 0x41, 0x0b, 0x42, 0x00, 0x41, 0x0f, 0x90, 0x00, 7, 11, 1, 0].concat(
    Array<number>(20).fill(9),
  );

  test("three numbers in each", () => {
    expect(codesIn([[AT, fixed]])).toEqual([
      {
        numbers: [13, 1, 2],
        form: "pointers",
        letters: "MAB",
        address: 0x10b,
        handlerAddress: 0x200,
      },
      {
        numbers: [2, 2, 2],
        form: "pointers",
        letters: "BBB",
        address: 0x10e,
        handlerAddress: 0x39000,
      },
    ]);
  });

  test("as many numbers as they have before a zero", () => {
    expect(codesIn([[AT, varied]]).map(({ numbers }) => numbers)).toEqual([
      [7, 11],
      [9, 9, 9, 9],
    ]);
  });

  test("the first can be empty", () => {
    const table = [...header, 0x41, 0x0b, 0x42, 0x00, 0x41, 0x0d, 0x42, 0x01, 0, 0, 7, 11, 0];
    expect(codesIn([[AT, table]])).toMatchObject([{ numbers: [7, 11], address: 0x10d }]);
  });

  test.each([
    ["one entry", withByte(fixed, 1, 1)],
    ["numbers somewhere else", withByte(fixed, 4, 0x0c)],
    ["a function that isn't in the ROM", withByte(fixed, 5, 0x20)],
    ["a number that no code has", withByte(fixed, 11, 27)],
    ["no zero after the last code", endless],
  ])("not with %s", (_, table) => {
    expect(codesIn([[AT, table]])).toEqual([]);
  });
});

describe("codes with 4 digits", () => {
  // prettier-ignore
  const pack = [0x48, 0x48, 0x48, 0x48, 0xaa, 0x80, 0xe6, 0x80, 0x58, 0x58, 0x58, 0x58, 0xea, 0x84];
  // prettier-ignore
  const searchList = [
    ...pack, 0x8e, 0x42, 0x00, 0x10, 0xae, 0x84, 0x10, 0x8c, 0xff, 0xff, 0x27, 0x13, 0x6c, 0xe4,
    0x10, 0xa3, 0x81, 0x26, 0xf0,
  ];
  // The branch at the end goes 5 bytes further.
  const searchTable = [
    ...pack,
    ...[0xed, 0x61, 0x8e, 0x42, 0x00, 0xbd, 0xad, 0x01],
    ...[0x10, 0xac, 0x61, 0x27, 0x05],
  ];

  test("in a list", () => {
    const codes = codesIn([
      [AT, searchList],
      [0x200, [0x11, 0x65, 0x05, 0x16, 0xff, 0xff]],
    ]);
    const handlerAddress = AT + searchList.length;
    expect(codes).toEqual([
      { numbers: [1, 1, 6, 5], form: "digits", letters: undefined, address: 0x200, handlerAddress },
      { numbers: [0, 5, 1, 6], form: "digits", letters: undefined, address: 0x202, handlerAddress },
    ]);
  });

  test("in a table", () => {
    const codes = codesIn([
      [AT, searchTable],
      [0x200, [0x00, 0x02, 0x05, 0x05, 0x16, 1, 0, 1, 0x77, 0x77, 0, 0x6c, 0x49]],
    ]);
    const handlerAddress = AT + searchTable.length + 5;
    expect(codes).toMatchObject([
      { numbers: [0, 5, 1, 6], address: 0x203, handlerAddress },
      { numbers: [7, 7, 7, 7], address: 0x208, handlerAddress },
    ]);
  });

  test("not with anything else than digits, or without an end", () => {
    const list = (...bytes: number[]): RomContents => [
      [AT, searchList],
      [0x200, bytes],
    ];
    expect(codesIn(list(0x11, 0x65, 0x1a, 0x00, 0xff, 0xff))).toEqual([]);
    expect(codesIn(list(...Array<number>(400).fill(0x11)))).toEqual([]);
    const table = [0x00, 0x01, 0x05, 0xa5, 0x16, 1, 0, 1];
    expect(codesIn([[AT, searchTable], [0x200, table]])).toEqual([]); // prettier-ignore
    expect(codesIn([[AT, pack]])).toEqual([]);
  });

  test("not if the list or the table is in the memory", () => {
    const inMemory = (code: number[]) => withByte(code, code.indexOf(0x8e) + 1, 0x02);
    expect(codesIn([[AT, inMemory(searchList)]])).toEqual([]);
    expect(codesIn([[AT, inMemory(searchTable)]])).toEqual([]);
  });
});

describe("rows with a number for each button", () => {
  const compare = [0xb6, 0x08, 0x0e, 0xa1, 0x80, 0x26, 0x16];
  const counters = [0x80e, 0x80f, 0x811];
  const load = [0x8e, 0x42, 0x00, 0x1f, 0x13];
  const next = [0x5c, 0xc1, 0x02, 0x22, 0x08, 0x33, 0xc9, 0x00, 0x04, 0x1f, 0x31];
  const compares = counters.flatMap((it) => withByte(compare, 2, it & 0xff));
  const code = [...load, ...compares, 0xbd, 0x74, 0xd5, ...next];
  const rows = [5, 18, 18, 0xee, 3, 1, 0, 0xee];

  test("has as many numbers as the code compares", () => {
    const handlerAddress = AT + load.length + 3 * compare.length;
    expect(
      codesIn([
        [AT, code],
        [0x200, rows],
      ]),
    ).toEqual([
      // prettier-ignore
      { numbers: [5, 18, 18], form: "rows", letters: "ERR", address: 0x200, handlerAddress, counters },
      { numbers: [3, 1, 0], form: "rows", letters: "CA", address: 0x204, handlerAddress, counters },
    ]);
  });

  test("not with two compares, without a next row, or with other numbers", () => {
    const short = [...load, ...compare, ...compare, 0xbd, 0x74, 0xd5, ...next];
    const withoutNext = code.slice(0, -next.length);
    expect(codesIn([[AT, short], [0x200, rows]])).toEqual([]); // prettier-ignore
    expect(codesIn([[AT, withoutNext], [0x200, rows]])).toEqual([]); // prettier-ignore
    expect(codesIn([[AT, code], [0x200, withByte(rows, 4, 99)]])).toEqual([]); // prettier-ignore
  });
});

describe("numbers in the code", () => {
  const compare = (counter: number, number: number, distance = 0x26) => [
    ...[0xb6, 0x07, counter],
    ...[0x81, number, 0x26, distance],
  ];
  // The first compare goes to the next code, 16 bytes further.
  const first = [...compare(0x26, 13, 0x10), ...compare(0x27, 1), ...compare(0x28, 2), 0x20, 0x17];
  const second = [...compare(0, 7).slice(3), ...compare(0x27, 14), ...compare(0x28, 20)];

  test("several codes with the first counter loaded once", () => {
    expect(codesIn([[AT, [...first, ...second]]])).toEqual([
      {
        numbers: [13, 1, 2],
        form: "compares",
        letters: "MAB",
        address: 0x103,
        handlerAddress: 0x115,
        counters: [0x726, 0x727, 0x728],
      },
      {
        numbers: [7, 14, 20],
        form: "compares",
        letters: "GNT",
        address: 0x117,
        handlerAddress: 0x129,
        counters: [0x726, 0x727, 0x728],
      },
    ]);
  });

  test("the last counter can count before it is compared", () => {
    const code = [...compare(8, 3), ...compare(9, 15), 0x7c, 0x07, 10, ...compare(10, 23)];
    expect(codesIn([[AT, code]])).toMatchObject([
      { letters: "COW", handlerAddress: AT + code.length },
    ]);
  });

  test("not with the same counter twice, a zero, or a counter that isn't loaded", () => {
    const codes = (...counters: [number, number][]) =>
      counters.flatMap(([counter, number]) => compare(counter, number));
    expect(codesIn([[AT, codes([1, 3], [1, 15], [2, 23])]])).toEqual([]);
    expect(codesIn([[AT, codes([1, 0], [2, 15], [3, 23])]])).toEqual([]);
    expect(codesIn([[AT, second]])).toEqual([]);
  });
});
