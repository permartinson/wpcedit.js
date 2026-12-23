/**
 * Scores and some other numbers in the games have their decimal digits as
 * hex digits: 0x0500 is 500. Gives the number, or NaN if it isn't one.
 */
export function fromBcd(value: number): number {
  return Number(value.toString(16).replace(/[a-f]/, "x"));
}

export function toBcd(number: number): number {
  return parseInt(String(number), 16);
}
