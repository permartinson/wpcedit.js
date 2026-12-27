import {
  BANKED_ADDRESS,
  FIXED_ADDRESS,
  FIXED_LENGTH,
  FIXED_PAGE,
  PAGE_LENGTH,
  PAGE_NUMBER_END,
} from "./layout.js";

/** An address as the game's code sees it (0x4000-0xFFFF) and the page it is in. */
export interface WpcPointer {
  readonly address: number;
  /** The page number the game uses, or 0xFF for the fixed area. */
  readonly page: number;
}

/**
 * Translates between positions in the ROM file and the addresses the game's
 * code uses. The game sees one banked page at 0x4000-0x7FFF and the fixed
 * area, the last two pages of the ROM, at 0x8000-0xFFFF.
 *
 * "Page" is the position divided by 0x4000. The game numbers the pages from
 * `firstWpcPage`.
 */
export class AddressMap {
  /** The position where the fixed area starts. */
  public readonly fixedStart: number;
  /** The game's number for the first page. The first byte of a page also has it, but not in all ROMs. */
  public readonly firstWpcPage: number;

  constructor(public readonly romSize: number) {
    this.fixedStart = romSize - FIXED_LENGTH;
    this.firstWpcPage = PAGE_NUMBER_END - romSize / PAGE_LENGTH;
  }

  public get bankedPageCount(): number {
    return this.fixedStart / PAGE_LENGTH;
  }

  public isFixed(position: number): boolean {
    return position >= this.fixedStart;
  }

  /** The page of a position in the ROM. */
  public pageOf(position: number): number {
    return Math.floor(position / PAGE_LENGTH);
  }

  /** The number the game uses for a page. The fixed area has 0xFF. */
  public wpcPage(page: number): number {
    return page >= this.bankedPageCount ? FIXED_PAGE : this.firstWpcPage + page;
  }

  /** True if code or tables at one of the positions can reach the other with a 2-byte address. */
  public inSameArea(a: number, b: number): boolean {
    if (this.isFixed(a) || this.isFixed(b)) {
      return this.isFixed(a) && this.isFixed(b);
    }
    return this.pageOf(a) === this.pageOf(b);
  }

  public toPointer(position: number): WpcPointer {
    const page = this.wpcPage(this.pageOf(position));
    return this.isFixed(position)
      ? { address: FIXED_ADDRESS + position - this.fixedStart, page }
      : { address: BANKED_ADDRESS + (position % PAGE_LENGTH), page };
  }

  /**
   * The position an address and a page number refer to, or undefined if
   * there is no such place. The page doesn't matter for the fixed area.
   */
  public toPosition(address: number, wpcPage: number): number | undefined {
    if (address >= FIXED_ADDRESS && address <= 0xffff) {
      return this.fixedStart + address - FIXED_ADDRESS;
    }
    const page = wpcPage - this.firstWpcPage;
    if (address >= BANKED_ADDRESS && page >= 0 && page < this.bankedPageCount) {
      return page * PAGE_LENGTH + address - BANKED_ADDRESS;
    }
    return undefined;
  }
}
