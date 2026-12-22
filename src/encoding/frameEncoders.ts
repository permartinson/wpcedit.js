import { BitWriter } from "./BitWriter.js";
import { CommonValues, leastUsed } from "./CommonValues.js";

/** The bytes of a full frame, in the order in which the encoding writes them. */
export interface FrameBytes {
  readonly values: readonly number[];
  /** True for the bytes to skip. Their values are 0. */
  readonly skipped: readonly boolean[];
}

/** Writes images in one of the encodings that `frameEncodings.ts` decodes. */
export interface FrameEncoder {
  /** True if the encoding can leave bytes on the display as they are. */
  readonly canSkip: boolean;
  /** Encodes an image. Gives the bytes after the type byte. */
  readonly encode: (frame: FrameBytes) => readonly number[];
}

const RAW: FrameEncoder = { canSkip: false, encode: ({ values }) => values };
const REPEATS: FrameEncoder = { canSkip: false, encode: encodeRepeats };
const PACKED_REPEATS: FrameEncoder = { canSkip: false, encode: encodePackedRepeats };
const SKIPS: FrameEncoder = { canSkip: true, encode: (frame) => encodeSkips(frame, 1) };
const PACKED_SKIPS: FrameEncoder = { canSkip: true, encode: encodePackedSkips };

/** The encoders by type byte. The XOR encodings (0x06 and 0x07) are never written. */
export const FRAME_ENCODERS: ReadonlyMap<number, FrameEncoder> = new Map([
  [0x00, RAW],
  [0x01, REPEATS],
  [0x02, REPEATS],
  [0x04, PACKED_REPEATS],
  [0x05, PACKED_REPEATS],
  [0x08, SKIPS],
  [0x09, SKIPS],
  [0x0a, PACKED_SKIPS],
  [0x0b, PACKED_SKIPS],
]);

const MAX_REPEATS = 256;
const MAX_SKIPS = 255;
/** How many of the bytes that the image uses least to try as the flag. */
const FLAGS_TO_TRY = 4;
/** The common values and the values to write depend on each other, so they are improved in rounds. */
const PACKING_ROUNDS = 4;
/** Without a bit stream every value takes one byte. */
const BYTE_COSTS = new Uint8Array(256).fill(1);

function encodeRepeats({ values }: FrameBytes): number[] {
  const attempts = leastUsed(values, FLAGS_TO_TRY).map((flag) => [
    flag,
    ...insertRepeats(values, flag, BYTE_COSTS),
  ]);
  return attempts.reduce((best, bytes) => (bytes.length < best.length ? bytes : best));
}

function encodePackedRepeats({ values }: FrameBytes): number[] {
  const attempts = leastUsed(values, FLAGS_TO_TRY).map((flag) => ({
    flag,
    packing: pack(values, ({ costs }) => insertRepeats(values, flag, costs)),
  }));
  const { flag, packing } = attempts.reduce((best, attempt) =>
    attempt.packing.bitCount < best.packing.bitCount ? attempt : best,
  );
  return [flag, ...packedBytes(packing)];
}

function encodePackedSkips(frame: FrameBytes): number[] {
  const makeSymbols = ({ values }: CommonValues) => {
    // The first value can be anything but 0, so take the cheapest.
    const cheapest = values.find((value) => value !== 0) ?? 1;
    return encodeSkips(frame, cheapest);
  };
  // In some games the code takes a count of 0 for 256, if it isn't a common
  // value and its bits start at the last bit of a byte.
  const packing = pack(encodeSkips(frame, 1), makeSymbols, 0);
  return packedBytes(packing);
}

/** Replaces runs of the same value with "flag, count, value" where that costs less. */
function insertRepeats(values: readonly number[], flag: number, costs: Uint8Array): number[] {
  const symbols: number[] = [];
  let i = 0;
  while (i < values.length) {
    const value = values[i];
    const length = runLength(values, i, MAX_REPEATS);
    const count = length % MAX_REPEATS; // 0 means 256.
    const repeatCost = costs[flag] + costs[count] + costs[value];
    if (value === flag || repeatCost < length * costs[value]) {
      symbols.push(flag, count, value);
      i += length;
    } else {
      symbols.push(value);
      i++;
    }
  }
  return symbols;
}

/**
 * Writes a count and that many bytes, then a count of bytes to skip, and so
 * on. The first value is 0 if the image starts with bytes to skip, and
 * otherwise `writeFirst`.
 */
function encodeSkips({ values, skipped }: FrameBytes, writeFirst: number): number[] {
  let isSkipping = skipped[0];
  const symbols = [isSkipping ? 0 : writeFirst];
  let i = 0;
  while (i < values.length) {
    // The count is 0 between two parts of a run that is longer than the maximum.
    const length = skipped[i] === isSkipping ? runLength(skipped, i, MAX_SKIPS) : 0;
    symbols.push(length);
    if (!isSkipping) {
      symbols.push(...values.slice(i, i + length));
    }
    i += length;
    isSkipping = !isSkipping;
  }
  return symbols;
}

/** The number of equal items from `start`, up to `max`. */
function runLength<T>(items: readonly T[], start: number, max: number): number {
  let length = 1;
  while (length < max && start + length < items.length && items[start + length] === items[start]) {
    length++;
  }
  return length;
}

/** The values of a bit stream image, before they are written as bits. */
interface Packing {
  readonly commonValues: CommonValues;
  readonly symbols: readonly number[];
  readonly bitCount: number;
}

/** Finds the common values that make the bit stream short. `required` is always one of them. */
function pack(
  firstGuess: readonly number[],
  makeSymbols: (commonValues: CommonValues) => readonly number[],
  required?: number,
): Packing {
  const attempts: Packing[] = [];
  let commonValues = new CommonValues(firstGuess, required);
  for (let round = 0; round < PACKING_ROUNDS; round++) {
    const symbols = makeSymbols(commonValues);
    const { costs } = commonValues;
    const bitCount = symbols.reduce((sum, symbol) => sum + costs[symbol], 0);
    attempts.push({ commonValues, symbols, bitCount });
    commonValues = new CommonValues(symbols, required);
  }
  return attempts.reduce((best, attempt) => (attempt.bitCount < best.bitCount ? attempt : best));
}

function packedBytes({ commonValues, symbols }: Packing): number[] {
  const bits = new BitWriter(commonValues);
  for (const symbol of symbols) {
    bits.write(symbol);
  }
  return [...commonValues.values, ...bits.bytes];
}
