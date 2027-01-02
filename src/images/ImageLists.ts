import { PLAIN } from "../decoding/FrameStorage.js";
import { decodeFullFrame } from "../decoding/decodeFullFrame.js";
import type { DecodedFullFrame } from "../decoding/decodeFullFrame.js";
import { DMD_HEIGHT, DMD_WIDTH } from "../decoding/display.js";
import type { RomWrite } from "../rom/RomData.js";
import { BlockPlan } from "../space/BlockPlan.js";
import type { PlannedPart } from "../space/BlockPlan.js";
import { markedAreas } from "../space/mapAreas.js";
import { POINTER_LENGTH } from "../tables/pointers.js";
import { WpcEditError } from "../WpcEditError.js";
import { DmdImage } from "./DmdImage.js";
import type { FullFrameEditor, FullFrameEditOptions, NewImage } from "./FullFrameEditor.js";
import { findImageLists, PLANES, ROW_LENGTH } from "./imageListHeader.js";
import type { ImageHost, ImageWriter } from "./ImageWriter.js";

/** A list of images that was added to the ROM, and isn't in the game's own. */
export interface ImageList extends Iterable<DmdImage | null> {
  /** The ROM position of the pointers to the first image. */
  readonly address: number;
  /** The number of images. */
  readonly count: number;
  /**
   * An image with two planes, or null if it can't be decoded. The game shows `planes[0]` for a
   * longer time than `planes[1]`. They are the same in an image with only unlit and full pixels.
   */
  get(index: number): DmdImage | null;
  /**
   * Changes an image. It takes the place of the old one if it fits there and nothing else uses it,
   * and is written in free space otherwise. An image with one plane gets the same in both. Throws,
   * and changes nothing, if there is no room or the image can't be encoded.
   */
  edit(index: number, image: DmdImage, options?: FullFrameEditOptions): void;
}

/** One or both planes of an image, which are written once. */
interface NewPlane {
  readonly planes: readonly number[];
  readonly pixels: Uint8Array;
  readonly image: NewImage;
}

/** Finds the lists that were added, and changes the images in them. */
export class ImageLists {
  private found: readonly ImageList[] | undefined;

  constructor(
    private readonly host: ImageHost,
    private readonly writer: ImageWriter,
    private readonly editor: FullFrameEditor,
  ) {}

  /** Forgets the lists after the ROM data has changed. */
  public invalidate() {
    this.found = undefined;
  }

  public all(): readonly ImageList[] {
    this.found ??= this.find();
    return this.found;
  }

  private find(): ImageList[] {
    const { rom } = this.host.ctx;
    return findImageLists(rom, markedAreas(rom.data, rom.addresses)).map(({ address, count }) => {
      const get = (index: number) =>
        isIndex(index, count) ? this.read(address + index * ROW_LENGTH) : null;
      return {
        address,
        count,
        get,
        edit: (index, image, options = {}) => {
          if (!isIndex(index, count)) {
            throw new WpcEditError("not-found", `There is no image ${index} in the list.`);
          }
          this.edit(address + index * ROW_LENGTH, image, options);
        },
        *[Symbol.iterator]() {
          for (let index = 0; index < count; index++) {
            yield get(index);
          }
        },
      };
    });
  }

  /** The image with its pointers at a position. */
  private read(row: number): DmdImage | null {
    const [first, second] = this.targets(row).map((target) => this.decode(target));
    if (first === undefined || second === undefined) {
      return null;
    }
    const { address, encoding } = first;
    const planes = [first.data, second.data];
    return new DmdImage({ width: DMD_WIDTH, height: DMD_HEIGHT, planes, encoding, address });
  }

  private decode(position: number | undefined): DecodedFullFrame | undefined {
    const { rom, drawingCode } = this.host.ctx;
    // The same way as `newImage()` in `FullFrameEditor` writes them.
    const [storage] = drawingCode?.storages ?? [PLAIN];
    return position === undefined ? undefined : decodeFullFrame(rom.data, position, storage);
  }

  /** Where the pointers to an image lead. */
  private targets(row: number): (number | undefined)[] {
    const { rom } = this.host.ctx;
    return Array.from({ length: PLANES }, (_, plane) => {
      const at = row + plane * POINTER_LENGTH;
      return rom.addresses.toPosition(rom.wordAt(at), rom.byteAt(at + 2));
    });
  }

  private edit(row: number, image: DmdImage, options: FullFrameEditOptions) {
    const { host } = this;
    const added = this.newPlanes(image, options);
    const places = this.oldPlaces(row);
    const plan = new BlockPlan(host.ctx.rom, host.space);
    const writes: RomWrite[] = [];
    const pointers: (() => readonly number[])[] = [];
    for (const { planes, image: one } of added) {
      const { length } = one.bytes;
      const old = places.findIndex(({ room }) => room >= length);
      const [place] = old < 0 ? [] : places.splice(old, 1);
      if (place !== undefined) {
        writes.push({ address: place.address, bytes: one.bytes });
      }
      const part = place === undefined ? this.placeNew(plan, one.bytes) : undefined;
      for (const plane of planes) {
        pointers[plane] = () => this.pointerTo(plan, part, place?.address);
      }
    }
    const blocks = plan.writes();
    const bytes = new Uint8Array(pointers.flatMap((pointer) => [...pointer()]));
    const before = this.layout();
    host.write([...writes, ...blocks, { address: row, bytes }], () => {
      this.check(row, added, before);
    });
    blocks.forEach((block) => host.space.reserve(block));
  }

  /** An image with the same pixels in both planes is only written once. */
  private newPlanes(image: DmdImage, options: FullFrameEditOptions): NewPlane[] {
    const { width, height, planes, mask, xorFlags } = image;
    if ([mask, xorFlags].some((bytes) => bytes?.some((byte) => byte !== 0))) {
      throw new WpcEditError("invalid-image", "An image in an added list can't be transparent.");
    }
    const newPlane = (pixels: Uint8Array, ...numbers: number[]): NewPlane => {
      const data = { width, height, planes: [pixels], encoding: 255, address: -1 };
      return { planes: numbers, pixels, image: this.editor.newImage(new DmdImage(data), options) };
    };
    const [first, second = first] = planes;
    const isSame = first.length === second.length && first.every((byte, i) => second[i] === byte);
    return isSame ? [newPlane(first, 0, 1)] : [newPlane(first, 0), newPlane(second, 1)];
  }

  /** The places of the planes that an image has now, if no other image uses them. */
  private oldPlaces(row: number): { readonly address: number; readonly room: number }[] {
    const others = new Set<number | undefined>(this.host.ctx.frames.map(({ address }) => address));
    for (const { address, count } of this.all()) {
      for (let at = address; at < address + count * ROW_LENGTH; at += ROW_LENGTH) {
        if (at !== row) {
          this.targets(at).forEach((target) => others.add(target));
        }
      }
    }
    return [...new Set(this.targets(row))].flatMap((target) => {
      const old = others.has(target) ? undefined : this.decode(target);
      if (old === undefined) {
        return [];
      }
      const { address, size } = old;
      const room = this.writer.roomAt(address, size);
      this.writer.known.rooms.set(address, room);
      return [{ address, room }];
    });
  }

  private placeNew(plan: BlockPlan, bytes: Uint8Array): PlannedPart {
    const page = this.editor.bankedPages().find((one) => plan.roomIn(one) >= bytes.length);
    if (page === undefined) {
      throw new WpcEditError(
        "no-free-space",
        `There is no free space for ${bytes.length} bytes in any page.`,
      );
    }
    return plan.add(page, bytes.length, () => [...bytes]);
  }

  /** The bytes of a pointer to an image in free space, or in the place of an old one. */
  private pointerTo(
    plan: BlockPlan,
    part: PlannedPart | undefined,
    position = 0,
  ): readonly number[] {
    if (part !== undefined) {
      return plan.pointerTo(part);
    }
    const { address, page } = this.host.ctx.rom.addresses.toPointer(position);
    return [address >> 8, address & 0xff, page];
  }

  /** The lists, to compare before and after a change. */
  private layout(): string {
    return this.all()
      .map(({ address, count }) => `${address}:${count}`)
      .join();
  }

  private check(row: number, added: readonly NewPlane[], before: string) {
    const planes = this.read(row)?.planes;
    const isRight = added.every(({ planes: numbers, pixels }) =>
      numbers.every((plane) => pixels.every((byte, i) => planes?.[plane][i] === byte)),
    );
    if (!isRight || this.layout() !== before) {
      throw new WpcEditError(
        "would-lose-data",
        "The image didn't come out as written, so nothing was changed.",
      );
    }
  }
}

const isIndex = (index: number, count: number) =>
  Number.isInteger(index) && index >= 0 && index < count;
