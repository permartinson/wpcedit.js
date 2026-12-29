import { DMD_HEIGHT, FULL_FRAME_BYTES, ROW_BYTES } from "./display.js";
import type { Direction } from "./display.js";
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

const MIRRORED = 0x04;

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
  const isMirrored = storage.isType4Mirrored === true && encoding === MIRRORED;
  const source = new RomReader(rom, storage.hasTypeByte ? address + 1 : address);
  const frame = isMirrored ? decodeMirrored(source) : decodeFrame(source, encoding);
  if (frame === undefined) {
    return undefined;
  }
  const { data, skipped, xorFlags, xorBits } = frame;
  const size = source.position - address;
  return { address, typeByte, encoding, size, data, skipped, xorFlags, xorBits };
}

function decodeFrame(
  source: RomReader,
  encoding: number,
  lengths?: Readonly<Record<Direction, number>>,
): FrameWriter | undefined {
  const format = FRAME_ENCODINGS.get(encoding);
  if (format === undefined) {
    return undefined;
  }
  const frame = new FrameWriter(format.direction, lengths?.[format.direction]);
  try {
    format.decode(source, frame);
  } catch (error) {
    if (!(error instanceof EndOfRomError)) {
      throw error;
    }
  }
  return frame;
}

/** The number of bytes up to the last one in the upper half of the display. */
const UPPER_HALF = { rows: FULL_FRAME_BYTES / 2, columns: FULL_FRAME_BYTES - DMD_HEIGHT / 2 };

/**
 * Another image with its own type byte, which only has to have the upper
 * half. The game copies that to the lower half, upside down.
 */
function decodeMirrored(source: RomReader): FrameWriter | undefined {
  if (source.isAtEnd) {
    return undefined;
  }
  const frame = decodeFrame(source, source.next() & 0x0f, UPPER_HALF);
  for (let row = 0; row < DMD_HEIGHT / 2; row++) {
    const start = row * ROW_BYTES;
    frame?.data.copyWithin(FULL_FRAME_BYTES - start - ROW_BYTES, start, start + ROW_BYTES);
  }
  return frame;
}

/** Decodes the bytes of an image that isn't in a ROM. */
export function decodeFullFrameBytes(bytes: Uint8Array): DecodedFullFrame | undefined {
  const reserve = 16; // Shows in `size` if the decoder reads past the image.
  const rom = new Uint8Array(bytes.length + reserve).fill(0xff);
  rom.set(bytes);
  return decodeFullFrame(rom, 0);
}
