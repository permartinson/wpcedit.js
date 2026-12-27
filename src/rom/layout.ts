/** The ROM is divided into pages of 16 KB. */
export const PAGE_LENGTH = 0x4000;
/** The game numbers the pages so that the last page of the ROM is 0x3F, whatever the size is. */
export const PAGE_NUMBER_END = 0x40;
/** The WPC address where the game sees the banked page it has selected. */
export const BANKED_ADDRESS = 0x4000;
/** The WPC address where the game always sees the fixed area: the last two pages of the ROM. */
export const FIXED_ADDRESS = 0x8000;
export const FIXED_LENGTH = 0x8000;
/** The page number in pointers to the fixed area. */
export const FIXED_PAGE = 0xff;
/** The sizes of ROM that WPC games have, in bytes. Only the oldest ones have the smallest. */
export const ROM_SIZES: readonly number[] = [0x20000, 0x40000, 0x80000, 0x100000];
