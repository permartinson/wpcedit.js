import type { RomData, RomWrite } from "../rom/RomData.js";
import { WpcEditError } from "../WpcEditError.js";
import type { RomSpace } from "./RomSpace.js";

/** Something new for a page. Its bytes can have the addresses of other parts in them. */
export interface PlannedPart {
  readonly page: number;
  /** Counted from the first part in the page. */
  readonly offset: number;
  readonly length: number;
  readonly bytes: () => readonly number[];
}

/** Ends the data in a page. See `endWithZero()`. */
const END_LENGTH = 1;

/**
 * New data for several pages, where some of it has the addresses of the rest. Everything gets its
 * place first, so that it can be written at once, or not at all.
 */
export class BlockPlan {
  private readonly parts: PlannedPart[] = [];
  private readonly starts = new Map<number, number>();

  constructor(
    private readonly rom: RomData,
    private readonly space: RomSpace,
  ) {}

  /** The bytes that are left in a page. */
  public roomIn(page: number): number {
    const largest = Math.max(0, ...this.space.free(page).map(({ start, end }) => end - start));
    const end = new Uint8Array(END_LENGTH);
    return largest - this.space.lengthWithMarker(end, page) - this.lengthIn(page);
  }

  /** The page with the most room. */
  public get largestPage(): number {
    const pages = Array.from({ length: this.rom.addresses.bankedPageCount }, (_, page) => page);
    const rooms = pages.map((page) => this.roomIn(page));
    return rooms.indexOf(Math.max(...rooms));
  }

  /** Makes room in a page. `bytes` is asked when everything has its place. */
  public add(page: number, length: number, bytes: PlannedPart["bytes"]): PlannedPart {
    if (this.roomIn(page) < length) {
      throw new WpcEditError(
        "no-free-space",
        `There is no free space for ${length} bytes in page ${page}.`,
      );
    }
    const part = { page, offset: this.lengthIn(page), length, bytes };
    this.parts.push(part);
    return part;
  }

  /** The 2-byte address of a part, and then its page. Only when the bytes are asked for. */
  public pointerTo({
    page,
    offset,
  }: PlannedPart): readonly [high: number, low: number, page: number] {
    const pointer = this.rom.addresses.toPointer((this.starts.get(page) ?? 0) + offset);
    return [pointer.address >> 8, pointer.address & 0xff, pointer.page];
  }

  /** What to write, with one block for each page. */
  public writes(): RomWrite[] {
    const blocks = [...new Set(this.parts.map(({ page }) => page))].map((page) => {
      const placement = this.space.place(new Uint8Array(this.lengthIn(page) + END_LENGTH), page);
      if (placement === undefined) {
        throw new WpcEditError("no-free-space", `There is no free space in page ${page}.`);
      }
      this.starts.set(page, placement.address);
      return { page, ...placement };
    });
    return blocks.map(({ page, address, write }) => {
      const bytes = write.bytes.slice();
      for (const part of this.partsIn(page)) {
        bytes.set(part.bytes(), address - write.address + part.offset);
      }
      this.space.refuseMarker(bytes.subarray(address - write.address), address);
      return { address: write.address, bytes };
    });
  }

  private partsIn(page: number): PlannedPart[] {
    return this.parts.filter((part) => part.page === page);
  }

  private lengthIn(page: number): number {
    return this.partsIn(page).reduce((sum, { length }) => sum + length, 0);
  }
}
