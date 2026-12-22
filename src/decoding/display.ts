/** The size of the dot matrix display in pixels. */
export const DMD_WIDTH = 128;
export const DMD_HEIGHT = 32;
/** The number of bytes in a full frame plane, with 8 pixels per byte. */
export const FULL_FRAME_BYTES = (DMD_WIDTH * DMD_HEIGHT) / 8;

/**
 * The order in which an encoding writes the bytes of a full frame, from the
 * top left: row by row, or each 8 pixels wide column from top to bottom.
 */
export type Direction = "rows" | "columns";

/** The number of bytes in a row. */
export const ROW_BYTES = DMD_WIDTH / 8;

/** Where in a plane the byte number `count` is written. */
export function planePosition(count: number, direction: Direction): number {
  return direction === "rows"
    ? count
    : (count % DMD_HEIGHT) * ROW_BYTES + Math.floor(count / DMD_HEIGHT);
}
