import type { RomData } from "./RomData.js";

/** Bytes to look for. A list means any of its bytes, and `null` means any byte. */
export type BytePattern = readonly (number | readonly number[] | null)[];

function matches(rom: RomData, position: number, pattern: BytePattern): boolean {
  return pattern.every((expected, i) => {
    const byte = rom.data[position + i];
    return (
      expected === null || expected === byte || (Array.isArray(expected) && expected.includes(byte))
    );
  });
}

/** Goes through the positions, from `start`, where the pattern is in the ROM. */
export function* findPattern(rom: RomData, pattern: BytePattern, start = 0): Generator<number> {
  for (let position = start; position <= rom.size - pattern.length; position++) {
    if (rom.data[position] === pattern[0] && matches(rom, position, pattern)) {
      yield position;
    }
  }
}
