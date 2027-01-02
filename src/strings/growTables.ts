import type { RomData, RomWrite } from "../rom/RomData.js";
import type { BlockPlan, PlannedPart } from "../space/BlockPlan.js";
import type { StringTable } from "./StringTable.js";

const HEADER_LENGTH = 3;
const ADDRESS_LENGTH = 2;

/** String tables that get more strings, at the end. */
export interface Growth {
  /** One for each language. */
  readonly tables: readonly StringTable[];
  /** The bytes of the new strings, without the 0x00 after them. The same in all languages. */
  readonly texts: readonly Uint8Array[];
  /** Other bytes for some of the strings that are there, by their places in the tables. */
  readonly replaced?: ReadonlyMap<number, Uint8Array>;
  /** If a table can go to another page, with copies of all its strings, when its own is full. */
  readonly canMove: boolean;
}

/**
 * Plans new, longer versions of string tables. A table must be in the same page as its strings, so
 * it stays in its page if there is room. Gives the new pointers to the tables, which are right
 * when everything in the plan has its place.
 */
export function growTables(
  rom: RomData,
  plan: BlockPlan,
  { tables, texts, canMove, replaced }: Growth,
): () => RomWrite[] {
  const grown = new Map<number, PlannedPart>();
  for (const table of tables) {
    if (!grown.has(table.address)) {
      grown.set(table.address, growTable(rom, plan, table, { texts, canMove, replaced }));
    }
  }
  return () =>
    tables.flatMap(({ address, pointerAddress }) => {
      const part = grown.get(address);
      return part === undefined
        ? []
        : [{ address: pointerAddress, bytes: new Uint8Array(plan.pointerTo(part)) }];
    });
}

function growTable(
  rom: RomData,
  plan: BlockPlan,
  { address, entries }: StringTable,
  { texts, canMove, replaced }: Omit<Growth, "tables">,
): PlannedPart {
  const count = entries.length + texts.length;
  const length = HEADER_LENGTH + ADDRESS_LENGTH * count;
  const own = rom.addresses.pageOf(address);
  const newTexts = [...texts, ...(replaced?.values() ?? [])];
  const textLength = newTexts.reduce((sum, text) => sum + text.length + 1, 0);
  const moves = canMove && plan.roomIn(own) < length + textLength;
  const page = moves ? plan.largestPage : own;
  const addText = (text: Uint8Array) => {
    const part = plan.add(page, text.length + 1, () => [...text, 0]);
    return () => plan.pointerTo(part).slice(0, ADDRESS_LENGTH);
  };
  const copies = new Map<number, () => number[]>();
  const old = entries.map((entry) => {
    const other = replaced?.get(entry.index);
    if (other !== undefined) {
      return addText(other);
    }
    if (!moves) {
      const pointer = rom.wordAt(entry.pointerAddress);
      return () => [pointer >> 8, pointer & 0xff];
    }
    const copy = copies.get(entry.address) ?? addText(entry.bytes);
    copies.set(entry.address, copy);
    return copy;
  });
  const pointers = [...old, ...texts.map(addText)];
  return plan.add(page, length, () => [
    count >> 8,
    count & 0xff,
    ADDRESS_LENGTH,
    ...pointers.flatMap((pointer) => pointer()),
  ]);
}
