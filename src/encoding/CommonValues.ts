import { COMMON_VALUE_COUNT } from "../decoding/BitReader.js";

const ALL_VALUES: readonly number[] = Array.from({ length: 256 }, (_, value) => value);

/** The bits that a value takes when it isn't a common value. */
const OTHER_VALUE_BITS = 9;

function countValues(values: readonly number[]): Uint32Array {
  const counts = new Uint32Array(ALL_VALUES.length);
  for (const value of values) {
    counts[value]++;
  }
  return counts;
}

/** The bytes 0-255 that are used least, starting with the ones that aren't used at all. */
export function leastUsed(values: readonly number[], length: number): number[] {
  const counts = countValues(values);
  return [...ALL_VALUES].sort((a, b) => counts[a] - counts[b] || a - b).slice(0, length);
}

function mostUsed(values: readonly number[], length: number): number[] {
  const counts = countValues(values);
  return [...ALL_VALUES].sort((a, b) => counts[b] - counts[a] || a - b).slice(0, length);
}

/** The 8 values in the header of a bit stream image, the most common first. */
export class CommonValues {
  public readonly values: readonly number[];
  /** The number of bits that each value 0-255 takes in the bit stream. */
  public readonly costs = new Uint8Array(ALL_VALUES.length).fill(OTHER_VALUE_BITS);

  /** Takes the 8 values that are used most, and always `required` if it is used at all. */
  constructor(symbols: readonly number[], required?: number) {
    const values = mostUsed(symbols, COMMON_VALUE_COUNT);
    if (required !== undefined && symbols.includes(required) && !values.includes(required)) {
      values[COMMON_VALUE_COUNT - 1] = required;
    }
    this.values = values;
    this.values.forEach((value, place) => {
      this.costs[value] = Math.min(place + 2, COMMON_VALUE_COUNT);
    });
  }

  /** The place (0-7) of a common value, or undefined for another value. */
  public placeOf(value: number): number | undefined {
    const place = this.values.indexOf(value);
    return place < 0 ? undefined : place;
  }
}
