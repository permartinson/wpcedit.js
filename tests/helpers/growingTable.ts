/** A made-up ROM with one string table, for tests of what may change in it. */
import { WPCEdit } from "../../src/WPCEdit.js";
import type { Rom } from "../../src/WPCEdit.js";
import type { RomWrite } from "../../src/rom/RomData.js";
import type { TableGrowth } from "../../src/rom/tableGrowth.js";
import { FIRST_PAGE, makeBytes } from "./madeUpRom.js";

// The function that looks up strings, with the lists of pointers at $8200, $8203 and $8206.
// prettier-ignore
const LOOKUP = [
  0x1f, 0x10, 0x4d, 0x2b, 5, 0x8e, 0x82, 0x00, 0x20, 0, 0x8e, 0x82, 0x06,
  0x85, 0x40, 0x26, 0, 0x8e, 0x82, 0x03, 0x84, 0x3f, 0x8d, 0,
];
const POINTER = 0x38200;
const TEXTS = ["ONE", "TWO", "THREE"];
/** Where the longer table and its text are written. */
const NEW_TABLE = 0x200;

const textBytes = (text: string) => [...Buffer.from(text), 0];

/** The bytes of a table at a position in the first page, with its texts right after it. */
function tableBytes(position: number, texts: readonly string[]): number[] {
  let next = 0x4000 + position + 3 + 2 * texts.length;
  const pointers = texts.flatMap((text) => {
    const address = next;
    next += text.length + 1;
    return [address >> 8, address & 0xff];
  });
  return [0, texts.length, 2, ...pointers, ...texts.flatMap(textBytes)];
}

export const makeTableRom = (): Rom =>
  WPCEdit.load(
    makeBytes([
      [0x38100, LOOKUP],
      [POINTER, [0x41, 0x00, FIRST_PAGE]],
      [0x100, tableBytes(0x100, TEXTS)],
    ]),
  );

export const textsIn = (rom: Rom) => rom.strings.table("game", 0)?.entries.map(({ text }) => text);

/** Replaces the table with a new one. `growing` is how many more strings it is said to get. */
export function replaceTable(rom: Rom, texts: readonly string[], growing: number | undefined) {
  const strings = growing === undefined ? undefined : new Map([["game/0/0", growing]]);
  const writes = [
    { address: NEW_TABLE, bytes: new Uint8Array(tableBytes(NEW_TABLE, texts)) },
    { address: POINTER, bytes: new Uint8Array([0x42, 0x00, FIRST_PAGE]) },
  ];
  // Only the library itself can say that a table grows.
  const { write } = rom as unknown as {
    write(writes: readonly RomWrite[], verify?: () => void, growing?: TableGrowth): void;
  };
  write.call(rom, writes, () => undefined, { strings });
}
