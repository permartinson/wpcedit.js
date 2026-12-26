import type { FontTable } from "../tables/FontTable.js";

/** A character number and the 2-byte address of its glyph. */
export interface FontTableEntry {
  readonly index: number;
  readonly address: number;
}

const ADDRESS_LENGTH = 2;

/** The numbers as ranges, each with the first and the last number. */
function rangesOf(indices: readonly number[]): [first: number, last: number][] {
  const ranges: [number, number][] = [];
  for (const index of indices) {
    const range = ranges[ranges.length - 1];
    if (range !== undefined && range[1] === index - 1) {
      range[1] = index;
    } else {
      ranges.push([index, index]);
    }
  }
  return ranges;
}

/** Everything in the table before the addresses. See `FontTable` for the format. */
function encodeStart(indices: readonly number[], { glyphHeight, spacing }: FontTable): number[] {
  return [...rangesOf(indices).flat(), 0x00, glyphHeight, spacing];
}

/** The number of bytes in a font table with the character numbers, which must be in order. */
export function fontTableLength(indices: readonly number[], old: FontTable): number {
  return encodeStart(indices, old).length + ADDRESS_LENGTH * indices.length;
}

/** The bytes of a font table with the height and the spacing of an old one. */
export function encodeFontTable(entries: readonly FontTableEntry[], old: FontTable): number[] {
  return [
    ...encodeStart(
      entries.map(({ index }) => index),
      old,
    ),
    ...entries.flatMap(({ address }) => [address >> 8, address & 0xff]),
  ];
}
