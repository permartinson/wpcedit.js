import type { AddressMap } from "../rom/AddressMap.js";
import { PAGE_LENGTH } from "../rom/layout.js";
import type { RomWrite } from "../rom/RomData.js";
import { freeSpaceAtEnds, mapAreas, markedAreas } from "./mapAreas.js";
import { endWithZero, findMarker, holdsMarker, MARKER_LENGTH, markerBytes } from "./marker.js";
import type { Range } from "./ranges.js";
import type { KnownArea, SpaceArea, SpaceKind, SpaceSummary } from "./SpaceArea.js";
import { WpcEditError } from "../WpcEditError.js";

/** What `RomSpace` needs from the ROM. */
export interface SpaceHost {
  /** The data as it was loaded, with the pages that `rom.expand()` has added since. */
  original(): Uint8Array;
  /** The data as it is now. */
  current(): Uint8Array;
  addresses(): AddressMap;
  /** Everything the library knows in the ROM now. */
  known(): readonly KnownArea[];
  /** Writes and reads the ROM again. Puts everything back if something the library knows is lost. */
  write(writes: readonly RomWrite[], verify?: () => void): void;
}

/** New data in free space, before it is written. See `RomSpace.place()`. */
export interface Placement {
  /** The position of the data. */
  readonly address: number;
  /** The data, after a marker if the page had none. */
  readonly write: RomWrite;
}

/**
 * A map of the ROM: what is used, what is free and what is unknown.
 *
 * Free space follows one rule, worked out from 41 ROMs (see the README):
 * the 0xFF bytes at the end of a 16 kB page that the tools left when the
 * game's program didn't fill the page. Only banked pages count (not the
 * fixed area with the game's main code), only the 0xFF run that reaches
 * the end of the page, and only from 16 bytes after the last byte that
 * isn't 0xFF or that a known structure uses. The rule is applied to the
 * ROM as it was loaded; every byte changed since then, and everything the
 * library knows about now, is not free.
 *
 * A page where an `add()` has written has a marker (see
 * `MARKER_TAG`). The marker and what comes after it are `added`, and in a
 * ROM loaded with a marker, free space starts right after the last added
 * data, without a new margin.
 */
export class RomSpace {
  private originalFree: readonly Range[] | undefined;
  private cachedAreas: readonly SpaceArea[] | undefined;
  private readonly reserved: Range[] = [];
  private readonly released: Range[] = [];

  constructor(private readonly host: SpaceHost) {}

  /**
   * Forgets the map after the ROM data has changed.
   * @internal
   */
  public invalidate() {
    this.cachedAreas = undefined;
  }

  /**
   * Forgets everything, also the free space of the loaded ROM.
   * @internal
   */
  public reset() {
    this.originalFree = undefined;
    this.reserved.length = 0;
    this.released.length = 0;
    this.cachedAreas = undefined;
  }

  /**
   * Moves what is remembered after `length` bytes of new pages have come first in the ROM.
   * @internal
   */
  public expand(length: number) {
    const { host } = this;
    const move = ({ start, end }: Range) => ({ start: start + length, end: end + length });
    const isNew = ({ start }: Range) => start < length;
    this.originalFree = this.originalFree && [
      ...freeSpaceAtEnds(host.original(), host.addresses(), host.known()).filter(isNew),
      ...this.originalFree.map(move),
    ];
    for (const ranges of [this.reserved, this.released]) {
      ranges.splice(0, ranges.length, ...ranges.map(move));
    }
    this.cachedAreas = undefined;
  }

  /** The whole ROM as areas, in order, without gaps. */
  public areas(): readonly SpaceArea[] {
    this.cachedAreas ??= this.findAreas();
    return this.cachedAreas;
  }

  /** The free areas, in the whole ROM or in one page (ROM position / 0x4000). */
  public free(page?: number): SpaceArea[] {
    const { host } = this;
    return this.areas().filter(
      ({ kind, start }) =>
        kind === "free" && (page === undefined || host.addresses().pageOf(start) === page),
    );
  }

  /** How many bytes are used, free and unknown, in all and per page. */
  public summary(): SpaceSummary {
    const size = this.host.current().length;
    const pages = Array.from({ length: size / PAGE_LENGTH }, (_, page) => ({
      page,
      wpcPage: this.wpcPage(page),
      used: 0,
      free: 0,
      unknown: 0,
    }));
    for (const { start, end, kind } of this.areas()) {
      // An area can go on over several pages.
      for (let page = Math.floor(start / PAGE_LENGTH); page * PAGE_LENGTH < end; page++) {
        const pageStart = page * PAGE_LENGTH;
        const pageEnd = pageStart + PAGE_LENGTH;
        pages[page][kind] += Math.min(end, pageEnd) - Math.max(start, pageStart);
      }
    }
    const total = (kind: SpaceKind) => pages.reduce((sum, page) => sum + page[kind], 0);
    return { size, used: total("used"), free: total("free"), unknown: total("unknown"), pages };
  }

  /**
   * The ROM position of the marker that an `add()` wrote in a page (ROM
   * position / 0x4000), or -1 if the page has none. See `MARKER_TAG`.
   */
  public marker(page: number): number {
    const addresses = this.host.addresses();
    if (!Number.isInteger(page) || page < 0 || page >= addresses.bankedPageCount) {
      return -1;
    }
    return findMarker(this.host.current(), addresses, page)?.start ?? -1;
  }

  /**
   * Writes bytes, such as code or a table, in the free space of a page (ROM
   * position / 0x4000), and returns their ROM position. Nothing in the game
   * uses them until something else is changed to, for example with
   * `rom.patch()`. As for strings and images, the first `add()` in a page
   * writes a marker first, and there is a 0x00 after the bytes unless they
   * end with one, so that the area is known as `added` also when the saved
   * ROM is loaded again. Throws, and changes nothing, if there is no room.
   */
  public add(bytes: Uint8Array, page: number): number {
    const ended = endWithZero(bytes);
    const address = this.writeNew(ended, page);
    if (address === undefined) {
      throw new WpcEditError(
        "no-free-space",
        `There is no free space for ${this.lengthWithMarker(ended, page)} bytes in page ${page}.`,
      );
    }
    return address;
  }

  /**
   * Counts an area as free from now on, such as the place of a table that has been moved, until
   * the ROM is loaded again or `rom.revert()`. **The library can't know that it is free.** Some code
   * in the game can still use it, and then the game breaks, perhaps in a way that is seldom seen.
   * So look for that code first, play the game with other bytes in the area, and don't do this if
   * there is any other room. Nothing is written. Data that is written there has no marker, so the
   * area is `unknown` when the saved ROM is loaded again, except for what the library knows, such as
   * images. Throws if the area isn't in one banked page, or has anything that the library knows.
   */
  public release(start: number, end: number) {
    const { host } = this;
    const addresses = host.addresses();
    const isInPage =
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      start < end &&
      addresses.pageOf(start) < addresses.bankedPageCount &&
      addresses.pageOf(start) === addresses.pageOf(end - 1);
    if (!isInPage) {
      throw new WpcEditError("invalid-address", "The area isn't in one banked page of the ROM.");
    }
    const used = this.areas().find(
      (area) => area.kind === "used" && area.start < end && area.end > start,
    );
    if (used !== undefined) {
      throw new WpcEditError(
        "would-overwrite",
        `The area has a part that is used (${used.use}), so it can't be free.`,
      );
    }
    this.released.push({ start, end });
    this.cachedAreas = undefined;
  }

  /**
   * Writes new data in the free space of a page, with a marker first if the
   * page has none. Gives its position, or undefined if there is no room.
   * `verify` is given when the data is an image or a glyph.
   * @internal
   */
  public writeNew(bytes: Uint8Array, page: number, verify?: () => void): number | undefined {
    const placement = this.place(bytes, page);
    if (placement === undefined) {
      return undefined;
    }
    this.host.write([placement.write], verify);
    this.reserve(placement.write);
    return placement.address;
  }

  /** The page number the game uses for a page (ROM position / 0x4000). @internal */
  public wpcPage(page: number): number {
    return this.host.addresses().wpcPage(page);
  }

  /**
   * Finds room for new data in the free space of a page, and for a marker
   * before it if the page has none. Gives undefined if there is no room.
   * Throws if the data would hold a marker of its own.
   * @internal
   */
  public place(bytes: Uint8Array, page: number): Placement | undefined {
    const addresses = this.host.addresses();
    const length = this.lengthWithMarker(bytes, page);
    const area = this.free(page).find(({ start, end }) => end - start >= length);
    if (area === undefined) {
      return undefined;
    }
    // A marker says that everything after it is added, which isn't so in the middle of a page.
    const isReleased = this.released.some(
      ({ start, end }) => area.start >= start && area.start < end,
    );
    const needsMarker = !isReleased && length > bytes.length;
    const marker = needsMarker ? markerBytes(addresses, area.start) : [];
    const address = area.start + marker.length;
    this.refuseMarker(bytes, address);
    return {
      address,
      write: { address: area.start, bytes: new Uint8Array([...marker, ...bytes]) },
    };
  }

  /** The number of bytes that `place()` needs in a page. @internal */
  public lengthWithMarker(bytes: Uint8Array, page: number): number {
    return bytes.length + (this.marker(page) < 0 ? MARKER_LENGTH : 0);
  }

  /**
   * Throws if data written at a position would hold a marker for its own
   * place. Data with `WPCE` in it is fine otherwise.
   * @internal
   */
  public refuseMarker(bytes: Uint8Array, address: number) {
    if (holdsMarker(this.host.addresses(), address, bytes)) {
      throw new WpcEditError(
        "holds-marker",
        "The data would hold a WPCEdit marker (WPCE and its own address), so it can't be written there.",
      );
    }
  }

  /**
   * Remembers that an area is used by data that nothing points to yet, so
   * that the library doesn't know it as a string or an image.
   * @internal
   */
  public reserve({ address, bytes }: RomWrite) {
    this.reserved.push({ start: address, end: address + bytes.length });
    this.cachedAreas = undefined;
  }

  private findAreas(): readonly SpaceArea[] {
    const { host } = this;
    const original = host.original();
    const current = host.current();
    const addresses = host.addresses();
    const known = host.known();
    this.originalFree ??= freeSpaceAtEnds(original, addresses, known);
    return mapAreas({
      original,
      current,
      known,
      originalFree: this.originalFree,
      added: markedAreas(current, addresses),
      reserved: this.reserved,
      released: this.released,
    });
  }
}
