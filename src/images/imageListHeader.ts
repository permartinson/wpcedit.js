import type { RomData } from "../rom/RomData.js";
import type { Range } from "../space/ranges.js";
import { POINTER_LENGTH } from "../tables/pointers.js";
import { WpcEditError } from "../WpcEditError.js";

/** `WPCI`, and the version of the header. */
const START: readonly number[] = [0x57, 0x50, 0x43, 0x49, 0x01];
/** The start, the number of images and the header's own address, two bytes each. */
export const IMAGE_LIST_HEADER_LENGTH = START.length + 4;
const LARGEST_COUNT = 0xffff;

/** An image in a list is two images in the ROM: one for each plane. */
export const PLANES = 2;
/** The length of the pointers to one image in a list. */
export const ROW_LENGTH = PLANES * POINTER_LENGTH;

/**
 * The header of a list of images that isn't the game's own. Right after it comes, for each image, a
 * 3-byte pointer to the plane that is shown for a longer time, and then one to the other. Both are
 * images as `rom.fullFrames.add()` writes them. `address` is the one that the game uses for the
 * first byte of the header. `rom.imageLists` finds the list if it is written with `rom.space.add()`,
 * but not in an area from `rom.space.release()`.
 */
export function imageListHeader(address: number, count: number): Uint8Array {
  if (!Number.isInteger(count) || count < 1 || count > LARGEST_COUNT) {
    throw new WpcEditError("invalid-index", `A list can't have ${count} images.`);
  }
  return Uint8Array.of(...START, count >> 8, count & 0xff, (address >> 8) & 0xff, address & 0xff);
}

/** The position of the first row of a list, and how many there are. */
export interface FoundImageList {
  readonly address: number;
  readonly count: number;
}

/** Finds the lists in the areas that WPCEdit has written. */
export function findImageLists(rom: RomData, areas: readonly Range[]): FoundImageList[] {
  return areas.flatMap(({ start, end }) => {
    const found: FoundImageList[] = [];
    for (let position = start; position + IMAGE_LIST_HEADER_LENGTH <= end; position++) {
      const count = countAt(rom, position);
      const address = position + IMAGE_LIST_HEADER_LENGTH;
      if (count > 0 && address + count * ROW_LENGTH <= end) {
        found.push({ address, count });
      }
    }
    return found;
  });
}

/** The number of images if there is a header at a position, which must have its own address in it. */
function countAt(rom: RomData, position: number): number {
  const isStart = START.every((byte, i) => rom.byteAt(position + i) === byte);
  const count = isStart ? rom.wordAt(position + START.length) : 0;
  const { address } = rom.addresses.toPointer(position);
  return rom.wordAt(position + START.length + 2) === address ? count : 0;
}
