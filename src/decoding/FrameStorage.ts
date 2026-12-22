/** How a game scrambles the type byte of its full frame images. */
export interface TypeScramble {
  readonly xor: number;
  /** The byte to subtract, counted from the type byte. */
  readonly subtractedByte: number;
}

/**
 * How a full frame image says which encoding it has. Most games have a type
 * byte first in every image. The earliest games had only one encoding, 0x01,
 * and stored the images without a type byte.
 */
export interface FrameStorage {
  readonly hasTypeByte: boolean;
  /** Undefined if the type byte is stored as it is. */
  readonly scramble?: TypeScramble;
  /** True if type 0x04 means another image, whose upper half is mirrored to the lower half. */
  readonly isType4Mirrored?: boolean;
}

export const PLAIN: FrameStorage = { hasTypeByte: true };
export const WITHOUT_TYPE_BYTE: FrameStorage = { hasTypeByte: false };

/** The encoding of the images that have no type byte. */
const ONLY_ENCODING = 0x01;

/** The type byte of the image at a position in the ROM, as it is before a game scrambles it. */
export function readTypeByte(rom: Uint8Array, address: number, storage: FrameStorage): number {
  const { hasTypeByte, scramble } = storage;
  if (!hasTypeByte) {
    return ONLY_ENCODING;
  }
  return scramble
    ? ((rom[address] ^ scramble.xor) - rom[address + scramble.subtractedByte]) & 0xff
    : rom[address];
}

/** Turns an image with a plain type byte into the bytes the game expects in its ROM. */
export function toStoredBytes(bytes: Uint8Array, storage: FrameStorage): Uint8Array {
  const { hasTypeByte, scramble } = storage;
  if (!hasTypeByte) {
    return bytes.slice(1);
  }
  const stored = bytes.slice();
  if (scramble) {
    stored[0] = (bytes[0] + bytes[scramble.subtractedByte]) ^ scramble.xor;
  }
  return stored;
}

/** The encodings the game can draw images in that are stored this way, of the ones given. */
export function writableEncodings(
  encodings: readonly number[],
  storage: FrameStorage,
): readonly number[] {
  if (!storage.hasTypeByte) {
    return encodings.filter((encoding) => encoding === ONLY_ENCODING);
  }
  return storage.isType4Mirrored ? encodings.filter((encoding) => encoding !== 0x04) : encodings;
}
