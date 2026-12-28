/** The matrices of lamps and switches have 8 columns with 8 rows. */
export const MATRIX_SIZE = 64;
const ROWS = 8;

/** The list that tells the places of the lamps has a byte for each, after one that is 0. */
export const LAMP_ORDER_LENGTH = MATRIX_SIZE + 1;

/** The number of a place in a matrix, from 1, as in the manual: 11-18, 21-28 and so on to 88. */
export function matrixNumber(place: number): number {
  return (Math.floor((place - 1) / ROWS) + 1) * 10 + ((place - 1) % ROWS) + 1;
}
