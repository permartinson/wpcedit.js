import type { AddressMap } from "../rom/AddressMap.js";
import { PAGE_LENGTH } from "../rom/layout.js";
import type { Range } from "./ranges.js";

/**
 * The marker that `rom.strings.add()` writes the first time it writes in a
 * page: `WPCE`, the version of the marker, the page number the game uses
 * (the WPC page register) and the marker's own WPC address (2 bytes, high
 * byte first). Everything after it up to the end of the page is what
 * WPCEdit has written, and 0xFF.
 */
export const MARKER_TAG: readonly number[] = [0x57, 0x50, 0x43, 0x45];
export const MARKER_VERSION = 1;
/** The length of the marker in bytes. */
export const MARKER_LENGTH = 8;

/** The bytes of a marker at a position in a banked page. */
export function markerBytes(addresses: AddressMap, position: number): number[] {
  const { address, page } = addresses.toPointer(position);
  return [...MARKER_TAG, MARKER_VERSION, page, address >> 8, address & 0xff];
}

function isMarkerAt(
  addresses: AddressMap,
  position: number,
  bytes: Uint8Array,
  offset: number,
): boolean {
  return (
    bytes[offset] === MARKER_TAG[0] &&
    markerBytes(addresses, position).every((byte, i) => bytes[offset + i] === byte)
  );
}

/**
 * True if the bytes, written at the position, would hold a marker for their
 * own place. The library would take it as the start of what WPCEdit has added.
 */
export function holdsMarker(addresses: AddressMap, position: number, bytes: Uint8Array): boolean {
  return (
    !addresses.isFixed(position) &&
    bytes.some((_, offset) => isMarkerAt(addresses, position + offset, bytes, offset))
  );
}

/** The position after the last byte in a page that isn't 0xFF, or the start of the page. */
export function endOfContent(data: Uint8Array, page: number): number {
  const start = page * PAGE_LENGTH;
  let end = start + PAGE_LENGTH;
  while (end > start && data[end - 1] === 0xff) {
    end--;
  }
  return end;
}

/** The bytes with a 0x00 after them, unless they end with one: `findMarker()` needs it. */
export function endWithZero(bytes: Uint8Array): Uint8Array {
  return bytes[bytes.length - 1] === 0x00 ? bytes : new Uint8Array([...bytes, 0x00]);
}

/**
 * Finds the marker in a banked page: the first one that is at its own
 * address, has the page's number, and is followed only by data that ends
 * with 0x00, and then 0xFF up to the end of the page. Gives the area from
 * the marker to the end of the data.
 */
export function findMarker(
  data: Uint8Array,
  addresses: AddressMap,
  page: number,
): Range | undefined {
  const pageStart = page * PAGE_LENGTH;
  const pageEnd = pageStart + PAGE_LENGTH;
  const contentEnd = endOfContent(data, page);
  for (let start = pageStart; start < contentEnd; start++) {
    const end = start + MARKER_LENGTH;
    if (end > pageEnd || !isMarkerAt(addresses, start, data, start)) {
      continue;
    }
    // The last byte of a marker can be 0xFF, so the content can end inside it.
    if (contentEnd <= end) {
      return { start, end };
    }
    if (data[contentEnd - 1] === 0x00) {
      return { start, end: contentEnd };
    }
  }
  return undefined;
}
