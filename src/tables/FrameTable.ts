import { decodeFullFrame } from "../decoding/decodeFullFrame.js";
import type { FrameStorage } from "../decoding/FrameStorage.js";
import type { RomData } from "../rom/RomData.js";
import type { DrawingCode } from "./drawingCode.js";
import { followListPointer, POINTER_LENGTH } from "./pointers.js";

/** A full frame image in the graphics table. */
export interface FrameEntry {
  readonly address: number;
  readonly storage: FrameStorage;
}

/**
 * The full frame images in the graphics table. The table has no length in
 * the ROM. It ends at the number of images that the game's code knows, or
 * before that at the first entry that doesn't lead to an image.
 */
export function readFrameTable(
  rom: RomData,
  tableAddress: number,
  { storages, imageCount = Infinity }: DrawingCode,
): FrameEntry[] {
  const addresses: number[] = [];
  while (addresses.length < imageCount) {
    const address = followListPointer(rom, tableAddress + POINTER_LENGTH * addresses.length);
    const isImage =
      address !== undefined &&
      storages.some((storage) => decodeFullFrame(rom.data, address, storage) !== undefined);
    if (!isImage) {
      break;
    }
    addresses.push(address);
  }
  const [first, ...others] = storages;
  return others.length === 0
    ? addresses.map((address) => ({ address, storage: first }))
    : chooseStorages(rom, addresses, storages);
}

/**
 * When images with and without a type byte are mixed, the right way to read
 * an image is the one that ends exactly where the next image starts. If none
 * or both do, for example because the image is the last one in its page, it
 * is stored like the image before it in the table.
 */
function chooseStorages(
  rom: RomData,
  addresses: readonly number[],
  storages: readonly FrameStorage[],
): FrameEntry[] {
  const starts = [...new Set(addresses)].sort((a, b) => a - b);
  const nextStart = new Map(starts.map((start, i) => [start, starts[i + 1]]));
  let [previous] = storages;
  return addresses.map((address) => {
    const fitting = storages.filter((storage) => {
      const image = decodeFullFrame(rom.data, address, storage);
      return image !== undefined && address + image.size === nextStart.get(address);
    });
    if (fitting.length === 1) {
      [previous] = fitting;
    }
    return { address, storage: previous };
  });
}
