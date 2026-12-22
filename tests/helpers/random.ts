/** Random numbers that are the same every time, so that a failing test can be run again. */
export function makeRandom(seed: number) {
  let state = seed;
  /** A whole number from 0 up to, but not including, `limit`. */
  const below = (limit: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 0x100000000) * limit);
  };
  const bytes = (length: number) => Uint8Array.from({ length }, () => below(256));
  return { below, bytes };
}
