import type { RomWrite } from "../rom/RomData.js";
import { BlockPlan } from "../space/BlockPlan.js";
import type { PlannedPart } from "../space/BlockPlan.js";
import { POINTER_LENGTH } from "../tables/pointers.js";
import { WpcEditError } from "../WpcEditError.js";
import type { DmdImage } from "./DmdImage.js";
import type { FullFrameEditOptions, FullFrameEditor, NewImage } from "./FullFrameEditor.js";
import type { ImageHost, ImageWriter } from "./ImageWriter.js";

const LARGEST_COUNT = 0xffff;
/** What `add()` writes after data in free space, so that the end of it is known. */
const END = 0x00;

/** The graphics table as it is now, and where the game's code has the number of images. */
interface CurrentTable {
  readonly address: number;
  readonly pointerAddress: number;
  readonly count: number;
  readonly countAddresses: readonly number[];
}

interface AppendPlan {
  /** In free space. */
  readonly added: readonly RomWrite[];
  /** The pointer to the table, if it is moved. */
  readonly pointer: readonly RomWrite[];
  readonly tableAddress: number;
}

/** Adds full frame images with new numbers. See `FullFrames.append()`. */
export class FullFrameAppender {
  constructor(
    private readonly host: ImageHost,
    private readonly writer: ImageWriter,
    private readonly editor: FullFrameEditor,
  ) {}

  public append(images: readonly DmdImage[], options: FullFrameEditOptions): number[] {
    const table = this.currentTable();
    const added = images.map((image) => this.editor.newImage(image, options));
    if (added.length === 0) {
      return [];
    }
    const count = table.count + added.length;
    if (count > LARGEST_COUNT) {
      throw new WpcEditError("invalid-index", `The game can't have ${count} full frame images.`);
    }
    const before = this.addresses();
    const plan = this.planInPlace(table, added) ?? this.planMove(table, added);
    const counts = table.countAddresses.map((address) => ({
      address,
      bytes: new Uint8Array([count >> 8, count & 0xff]),
    }));
    const verify = () => {
      this.check(before, added, plan.tableAddress);
    };
    this.host.write([...plan.added, ...plan.pointer, ...counts], verify, { frames: added.length });
    plan.added.forEach((write) => this.host.space.reserve(write));
    return added.map(({ bytes, storage }, i) => {
      const index = table.count + i;
      const { address } = this.host.ctx.frames[index];
      this.writer.known.rooms.set(address, bytes.length);
      this.writer.known.frameStarts.set(address, storage);
      return index;
    });
  }

  private currentTable(): CurrentTable {
    const { graphics, drawingCode, frames } = this.host.ctx;
    const countAddresses = drawingCode?.imageCountAddresses ?? [];
    if (graphics === undefined || countAddresses.length === 0) {
      throw new WpcEditError(
        "not-found",
        "The game's code has no number of full frame images that can be found, so there can't be more of them.",
      );
    }
    const { rom } = this.host.ctx;
    if (countAddresses.some((address) => rom.wordAt(address) !== frames.length)) {
      throw new WpcEditError(
        "not-found",
        `The library finds ${frames.length} full frame images, but the game's code has another number.`,
      );
    }
    const { address, pointerAddress } = graphics;
    return { address, pointerAddress, count: frames.length, countAddresses };
  }

  /** Makes the table longer where it is, if an earlier `append()` put it last in its page. */
  private planInPlace(table: CurrentTable, images: readonly NewImage[]): AppendPlan | undefined {
    const { rom } = this.host.ctx;
    const { space } = this.host;
    const page = rom.addresses.pageOf(table.address);
    const end = table.address + table.count * POINTER_LENGTH;
    const marker = space.marker(page);
    const length = images.length * POINTER_LENGTH;
    const isLast =
      marker >= 0 &&
      marker < table.address &&
      rom.byteAt(end) === END &&
      space.free(page).some((area) => area.start === end + 1 && area.end - area.start >= length);
    if (!isLast) {
      return undefined;
    }
    const plan = new BlockPlan(rom, space);
    const parts = this.placeImages(plan, images, { page, length: Infinity });
    if (parts === undefined) {
      return undefined;
    }
    const blocks = plan.writes();
    const rows = new Uint8Array([...parts.flatMap((part) => plan.pointerTo(part)), END]);
    space.refuseMarker(rows, end);
    return {
      added: [...blocks, { address: end, bytes: rows }],
      pointer: [],
      tableAddress: table.address,
    };
  }

  /** Writes a longer table in the smallest free space that it fits in. */
  private planMove(table: CurrentTable, images: readonly NewImage[]): AppendPlan {
    const { rom } = this.host.ctx;
    const length = (table.count + images.length) * POINTER_LENGTH;
    const empty = new BlockPlan(rom, this.host.space);
    const pages = this.editor
      .bankedPages()
      .map((page) => ({ page, room: empty.roomIn(page) }))
      .filter(({ room }) => room >= length)
      .sort((a, b) => a.room - b.room);
    if (pages.length === 0) {
      throw new WpcEditError(
        "no-free-space",
        `The longer table of full frame images needs ${length} bytes of free space in one page, and no page has that.`,
      );
    }
    for (const { page } of pages) {
      const plan = new BlockPlan(rom, this.host.space);
      const parts = this.placeImages(plan, images, { page, length });
      if (parts === undefined) {
        continue;
      }
      const old = rom.data.slice(table.address, table.address + table.count * POINTER_LENGTH);
      // The table comes last in its page, so that it can get longer.
      const moved = plan.add(page, length, () => [
        ...old,
        ...parts.flatMap((part) => plan.pointerTo(part)),
      ]);
      const added = plan.writes();
      const pointer = plan.pointerTo(moved);
      return {
        added,
        pointer: [{ address: table.pointerAddress, bytes: new Uint8Array(pointer) }],
        tableAddress: rom.addresses.toPosition(pointer[0] * 0x100 + pointer[1], pointer[2]) ?? -1,
      };
    }
    throw new WpcEditError("no-free-space", "There is no free space for all of the new images.");
  }

  /**
   * Finds a place for every image, and only if there is no other in the page of the table, which
   * needs `length` bytes there. Gives undefined if they don't fit.
   */
  private placeImages(
    plan: BlockPlan,
    images: readonly NewImage[],
    table: { readonly page: number; readonly length: number },
  ): PlannedPart[] | undefined {
    const pages = this.editor.bankedPages().filter((page) => page !== table.page);
    const parts: PlannedPart[] = [];
    for (const { bytes } of images) {
      const page =
        pages.find((one) => plan.roomIn(one) >= bytes.length) ??
        (plan.roomIn(table.page) - table.length >= bytes.length ? table.page : undefined);
      if (page === undefined) {
        return undefined;
      }
      parts.push(plan.add(page, bytes.length, () => [...bytes]));
    }
    return parts;
  }

  private addresses(): number[] {
    return this.host.ctx.frames.map(({ address }) => address);
  }

  /** Throws unless the old images are where they were, and the new ones come after them. */
  private check(before: readonly number[], added: readonly NewImage[], tableAddress: number) {
    const now = this.addresses();
    const isSame =
      this.host.ctx.graphics?.address === tableAddress &&
      now.length === before.length + added.length &&
      before.every((address, i) => now[i] === address);
    if (!isSame) {
      throw new WpcEditError(
        "would-lose-data",
        "The library would find other full frame images than before, so nothing was changed.",
      );
    }
    added.forEach(({ encoded, bytes }, i) => {
      this.editor.check(before.length + i, encoded, bytes.length);
    });
  }
}
