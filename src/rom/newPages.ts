import { AddressMap } from "./AddressMap.js";
import { PAGE_LENGTH } from "./layout.js";
import { log } from "./log.js";
import { findPattern } from "./pattern.js";
import type { BytePattern } from "./pattern.js";
import type { RomData } from "./RomData.js";

/**
 * When a game starts, it looks for extra code in one page, which is free or
 * doesn't exist in the games that were sold. If the first byte of the page
 * is its number, the game runs the code after it.
 *
 *   LDB #page; LDX #$4000
 */
const LOAD_EXTRA_CODE_PAGE: BytePattern = [0xc6, null, 0x8e, 0x40, 0x00];

/**
 * The pages that come before the others when a ROM is made larger. They are
 * free, and start with their number, as other pages do: the game reads some
 * of the numbers to find out how large the ROM is. The page for extra code
 * is without its number, so that the game doesn't run what is there.
 */
export function makeNewPages(rom: RomData, size: number): Uint8Array {
  const extraCodePages = [...findPattern(rom, LOAD_EXTRA_CODE_PAGE)].map((position) =>
    rom.byteAt(position + 1),
  );
  if (extraCodePages.length === 0) {
    log("No code that looks for extra code was found");
  }
  const { firstWpcPage } = new AddressMap(size);
  const pages = new Uint8Array(size - rom.size).fill(0xff);
  for (let page = 0; page < pages.length / PAGE_LENGTH; page++) {
    const wpcPage = firstWpcPage + page;
    if (!extraCodePages.includes(wpcPage)) {
      pages[page * PAGE_LENGTH] = wpcPage;
    }
  }
  return pages;
}

/** The ROM with new pages before the others, so that each keeps its number. */
export function withNewPages(newPages: Uint8Array, data: Uint8Array): Uint8Array {
  const expanded = new Uint8Array(newPages.length + data.length);
  expanded.set(newPages);
  expanded.set(data, newPages.length);
  return expanded;
}
