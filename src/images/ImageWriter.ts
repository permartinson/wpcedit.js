import type { DecodedFullFrame } from "../decoding/decodeFullFrame.js";
import { hex } from "../rom/hex.js";
import type { RomContext } from "../rom/RomContext.js";
import { isMarker, MARKER_LENGTH, markerBytes } from "../space/Space.js";
import type { KnownArea, RomSpace } from "../space/Space.js";
import type { RomWrite } from "../strings/Strings.js";
import type { Font } from "./Font.js";

/** What the image editing needs from the `Rom`. */
export interface ImageHost {
  readonly ctx: RomContext;
  readonly space: RomSpace;
  /** Everything the library knows in the ROM. */
  known(): readonly KnownArea[];
  /** Writes, reads the ROM again, runs `verify`, and puts everything back if it throws. */
  write(writes: readonly RomWrite[], verify: () => void): void;
  /** The number of full frame images. */
  fullFrameCount(): number;
  /** The font and sprite tables as they are now. */
  fonts(): readonly Font[];
}

/** The images and glyphs in the ROM before the first change, and those added since. */
interface KnownImages {
  /** The number of bytes there is room for where each image or glyph starts. */
  readonly rooms: Map<number, number>;
  readonly frameStarts: Set<number>;
  readonly glyphStarts: Set<number>;
  /** The encodings of the ROM's own full frame images. */
  readonly encodings: readonly number[];
}

function findImages({ ctx, fullFrameCount, fonts }: ImageHost): KnownImages {
  const frames = Array.from({ length: fullFrameCount() }, (_, index) =>
    ctx.decodeFullFrame(index),
  ).filter((frame): frame is DecodedFullFrame => frame !== undefined);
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
  return {
    rooms,
    frameStarts: new Set(frames.map(({ address }) => address)),
    glyphStarts: new Set(glyphs.map(({ address }) => address)),
    encodings: [...new Set(frames.map(({ encoding }) => encoding))].sort((a, b) => a - b),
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
    const { space, write } = this.host;
    const { rooms } = this.known;
    const padded = bytes[bytes.length - 1] === 0x00 ? bytes : new Uint8Array([...bytes, 0x00]);
    for (const page of pages) {
      const isMarked = space.marker(page) >= 0;
      const length = padded.length + (isMarked ? 0 : MARKER_LENGTH);
      const start = space.find(length, page);
      if (start < 0) {
        continue;
      }
      const marker = isMarked ? [] : markerBytes(start, space.wpcPage(page));
      const address = start + marker.length;
      this.refuseMarker(padded, address);
      write([{ address: start, bytes: new Uint8Array([...marker, ...padded]) }], () => undefined);
      space.reserve(start, start + length);
      rooms.set(address, bytes.length);
      return address;
    }
    const where = pages.length === 1 ? `page ${pages[0]}` : "any page";
    throw new Error(`There is no free space for ${padded.length} bytes in ${where}.`);
  }

  /** Throws if bytes written at `address` would hold a marker for their own place. */
  private refuseMarker(bytes: Uint8Array, address: number) {
    const { addresses } = this.host.ctx.rom;
    if (addresses.isFixed(address)) {
      return;
    }
    const wpcPage = addresses.wpcPage(addresses.pageOf(address));
    if (bytes.some((_, i) => isMarker(bytes, i, address + i, wpcPage))) {
      throw new Error(
        "The data would hold a WPCEdit marker (WPCE and its own address), so it can't be written there.",
      );
    }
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
        throw new Error(
          `The new bytes would change ${hex(address + hit)}, which belongs to a ${use} at ${hex(start)}. Use add() and move().`,
        );
      }
    }
  }
}
