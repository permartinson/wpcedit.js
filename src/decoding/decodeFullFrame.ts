import { FRAME_ENCODINGS } from "./frameEncodings.js";
import { PLAIN, readTypeByte } from "./FrameStorage.js";
import type { FrameStorage } from "./FrameStorage.js";
import { FrameWriter } from "./FrameWriter.js";
import { EndOfRomError, RomReader } from "./RomReader.js";

/** A full frame image as it is in the ROM. The planes are described in `FrameWriter`. */
export interface DecodedFullFrame {
  readonly address: number;
  /** The first byte of the image, or 0x01 (the encoding) if the game stores no type byte. */
  readonly typeByte: number;
  /** The lower 4 bits of the type byte. */
  readonly encoding: number;
  /** The number of bytes in the ROM, with the type byte if there is one. */
  readonly size: number;
  readonly data: Uint8Array;
  readonly skipped: Uint8Array;
  readonly xorFlags: Uint8Array;
  readonly xorBits: Uint8Array;
}

/**
 * Decodes the full frame image at a position in the ROM. Gives undefined if
 * no image can start there. An image that is cut off by the end of the ROM
 * is empty from there on.
 */
export function decodeFullFrame(
  rom: Uint8Array,
  address: number,
  storage: FrameStorage = PLAIN,
): DecodedFullFrame | undefined {
  if (address + 1 >= rom.length - 1) {
    return undefined;
  }
  const typeByte = readTypeByte(rom, address, storage);
  const encoding = typeByte & 0x0f;
  const format = FRAME_ENCODINGS.get(encoding);
  if (format === undefined) {
    return undefined;
  }
  const source = new RomReader(rom, storage.hasTypeByte ? address + 1 : address);
  const frame = new FrameWriter(format.direction);
  try {
    format.decode(source, frame);
  } catch (error) {
    if (!(error instanceof EndOfRomError)) {
      throw error;
    }
  }
  const { data, skipped, xorFlags, xorBits } = frame;
  const size = source.position - address;
  return { address, typeByte, encoding, size, data, skipped, xorFlags, xorBits };
}

/** Decodes the bytes of an image that isn't in a ROM. */
export function decodeFullFrameBytes(bytes: Uint8Array): DecodedFullFrame | undefined {
  const reserve = 16; // Shows in `size` if the decoder reads past the image.
  const rom = new Uint8Array(bytes.length + reserve).fill(0xff);
  rom.set(bytes);
  return decodeFullFrame(rom, 0);
}
