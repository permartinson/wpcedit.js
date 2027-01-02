import type { FrameStorage } from "../decoding/FrameStorage.js";
import { hex } from "../rom/hex.js";
import type { RomContext } from "../rom/RomContext.js";
import { endWithZero } from "../space/marker.js";
import type { RomSpace } from "../space/RomSpace.js";
import type { KnownArea } from "../space/SpaceArea.js";
import type { RomWrite } from "../rom/RomData.js";
import type { TableGrowth } from "../rom/tableGrowth.js";
import type { Font } from "./Font.js";
import { WpcEditError } from "../WpcEditError.js";

/** What the image editing needs from the `Rom`. */
export interface ImageHost {
  readonly ctx: RomContext;
  readonly space: RomSpace;
  /** Everything the library knows in the ROM. */
  known(): readonly KnownArea[];
  /**
   * Writes, reads the ROM again, runs `verify`, and puts everything back if it throws.
   * Only the tables in `growing` may get more glyphs or images.
   */
  write(writes: readonly RomWrite[], verify: () => void, growing?: TableGrowth): void;
  /** The number of full frame images. */
  fullFrameCount(): number;
  /** The font and sprite tables as they are now. */
  fonts(): readonly Font[];
}

/** The images and glyphs in the ROM before the first change, and those added since. */
interface KnownImages {
  /** The number of bytes there is room for where each image or glyph starts. */
  readonly rooms: Map<number, number>;
  /** Where the full frame images start, and how each is stored. */
  readonly frameStarts: Map<number, FrameStorage>;
  readonly glyphStarts: Set<number>;
  /** The encodings of the ROM's own full frame images, of those the game can draw. */
  readonly encodings: readonly number[];
}

function findImages({ ctx, fonts }: ImageHost): KnownImages {
  const frames = ctx.frames.flatMap((_, index) => ctx.decodeFullFrame(index) ?? []);
  const glyphs = fonts().flatMap((font) =>
    font.indices.flatMap((index) => {
      const info = font.info(index);
      return info !== null && font.glyph(index) !== null ? [info] : [];
    }),
  );
  const rooms = new Map<number, number>();
  for (const { address, size } of [...frames, ...glyphs]) {
    rooms.set(address, Math.max(rooms.get(address) ?? 0, size));
  }
  const encodings = new Set(frames.map(({ encoding }) => encoding));
  ctx.drawingCode?.undrawable.forEach((encoding) => encodings.delete(encoding));
  return {
    rooms,
    frameStarts: new Map(ctx.frames.map(({ address, storage }) => [address, storage])),
    glyphStarts: new Set(glyphs.map(({ address }) => address)),
    encodings: [...encodings].sort((a, b) => a - b),
  };
}

/** The parts of changing full frame images and glyphs that are the same for both. */
export class ImageWriter {
  private images: KnownImages | undefined;

  constructor(private readonly host: ImageHost) {}

  /** Looks for the images the first time, which must be before the first change. */
  public get known(): KnownImages {
    this.images ??= findImages(this.host);
    return this.images;
  }

  /** Forgets the images, after `rom.revert()`. */
  public reset() {
    this.images = undefined;
  }

  /** Moves the images after `length` bytes of new pages have come first in the ROM. */
  public expand(length: number) {
    const { images } = this;
    if (images === undefined) {
      return;
    }
    const move = <T>(byStart: Map<number, T>) =>
      new Map([...byStart].map(([start, value]) => [start + length, value]));
    this.images = {
      ...images,
      rooms: move(images.rooms),
      frameStarts: move(images.frameStarts),
      glyphStarts: new Set([...images.glyphStarts].map((start) => start + length)),
    };
  }

  /** The number of bytes there is room for where an image of this size is. */
  public roomAt(address: number, size: number): number {
    return Math.max(size, this.images?.rooms.get(address) ?? 0);
  }

  /**
   * Writes new bytes in free space in the first of the pages that has
   * room, with a marker first if the page has none, and a 0x00 after them
   * unless they end with one, so that the marked area ends with 0x00 also
   * after an image (see `findMarker()`). Returns where the bytes are.
   */
  public add(bytes: Uint8Array, pages: readonly number[]): number {
    const { space } = this.host;
    const { rooms } = this.known;
    const padded = endWithZero(bytes);
    for (const page of pages) {
      const address = space.writeNew(padded, page, () => undefined);
      if (address !== undefined) {
        rooms.set(address, bytes.length);
        return address;
      }
    }
    const where = pages.length === 1 ? `page ${pages[0]}` : "any page";
    throw new WpcEditError(
      "no-free-space",
      `There is no free space for ${padded.length} bytes in ${where}.`,
    );
  }

  /**
   * Throws if writing `bytes` at `address` would change a byte of anything
   * else the library knows (a string, a table, another image or glyph).
   * Bytes that stay the same are fine: some glyphs share their last bytes
   * with the next one.
   */
  public refuseOverlap(address: number, bytes: Uint8Array, ownUses: readonly KnownArea["use"][]) {
    const { data } = this.host.ctx.rom;
    const changed = [...bytes.keys()].filter((i) => data[address + i] !== bytes[i]);
    for (const { start, end, use } of this.host.known()) {
      const isOwn = start === address && ownUses.includes(use);
      const hit = isOwn
        ? undefined
        : changed.find((i) => address + i >= start && address + i < end);
      if (hit !== undefined) {
        throw new WpcEditError(
          "would-overwrite",
          `The new bytes would change ${hex(address + hit)}, which belongs to a ${use} at ${hex(start)}. Use add() and move().`,
        );
      }
    }
  }
}
