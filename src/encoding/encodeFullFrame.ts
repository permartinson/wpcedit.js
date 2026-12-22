import { decodeFullFrameBytes } from "../decoding/decodeFullFrame.js";
import { DMD_HEIGHT, DMD_WIDTH, FULL_FRAME_BYTES, planePosition } from "../decoding/display.js";
import type { Direction } from "../decoding/display.js";
import { FRAME_ENCODINGS } from "../decoding/frameEncodings.js";
import type { DmdImage } from "../images/DmdImage.js";
import { FRAME_ENCODERS } from "./frameEncoders.js";
import type { FrameBytes } from "./frameEncoders.js";
import { WpcEditError } from "../WpcEditError.js";

/** One way an image can be encoded. */
export interface EncodingCandidate {
  /** The encoding (the type byte, 0x00-0x0B). */
  readonly encoding: number;
  /** The number of bytes, with the type byte. */
  readonly size: number;
}

/** The result of `encodeFullFrame()`. */
export interface EncodeResult {
  /** The encoding that was chosen. */
  readonly encoding: number;
  /** The bytes to write in the ROM, starting with the type byte. */
  readonly bytes: Uint8Array;
  /** Every encoding that was tried and can show the image, smallest first. */
  readonly candidates: readonly EncodingCandidate[];
}

/** Options for `encodeFullFrame()`. */
export interface EncodeOptions {
  /** Only try these encodings. */
  readonly encodings?: readonly number[];
  /** When several encodings are equally small, choose this one. */
  readonly prefer?: number;
}

/** All encodings the encoder writes. */
export const ENCODABLE: readonly number[] = [...FRAME_ENCODERS.keys()];

/** The 512 bytes of a full frame image, and of its mask if some of it is transparent. */
interface FramePlanes {
  readonly data: Uint8Array;
  /** 0xFF where the game leaves 8 pixels as they are, and 0x00 where it writes them. */
  readonly mask: Uint8Array | null;
}

const ROW_BYTES = DMD_WIDTH / 8;

/**
 * Encodes a full frame image in every encoding that can show it, checks each
 * by decoding it, and returns the smallest. Throws if the image isn't a full
 * frame, or has a mask or XOR data that no encoding can hold.
 */
export function encodeFullFrame(image: DmdImage, options: EncodeOptions = {}): EncodeResult {
  const frame = framePlanes(image);
  const allowed = options.encodings ?? ENCODABLE;
  const encoded = ENCODABLE.filter((encoding) => allowed.includes(encoding))
    .map((encoding) => encodeAs(encoding, frame))
    .filter((bytes) => bytes !== undefined);
  if (encoded.length === 0) {
    throw new WpcEditError(
      "invalid-image",
      frame.mask
        ? "None of the allowed encodings can show an image with a mask (only 0x08-0x0B can)."
        : "None of the allowed encodings could encode the image.",
    );
  }
  const isPreferred = (bytes: Uint8Array) => Number(bytes[0] === options.prefer);
  encoded.sort((a, b) => a.length - b.length || isPreferred(b) - isPreferred(a) || a[0] - b[0]);
  const [bytes] = encoded;
  const candidates = encoded.map((other) => ({ encoding: other[0], size: other.length }));
  return { encoding: bytes[0], bytes, candidates };
}

/** The encoded image, or undefined if the encoding can't show it. */
function encodeAs(encoding: number, frame: FramePlanes): Uint8Array | undefined {
  const encoder = FRAME_ENCODERS.get(encoding);
  const format = FRAME_ENCODINGS.get(encoding);
  if (!encoder || !format || (frame.mask && !encoder.canSkip)) {
    return undefined;
  }
  const bytes = new Uint8Array([encoding, ...encoder.encode(inOrder(frame, format.direction))]);
  return decodesTo(bytes, frame) ? bytes : undefined;
}

function inOrder({ data, mask }: FramePlanes, direction: Direction): FrameBytes {
  const positions = Array.from(data, (_, count) => planePosition(count, direction));
  const skipped = positions.map((position) => mask !== null && mask[position] !== 0);
  const values = positions.map((position, i) => (skipped[i] ? 0 : data[position]));
  return { values, skipped };
}

/** True if the bytes decode to exactly the image, and the decoder reads all of them and no more. */
function decodesTo(bytes: Uint8Array, { data, mask }: FramePlanes): boolean {
  const decoded = decodeFullFrameBytes(bytes);
  if (decoded?.size !== bytes.length) {
    return false;
  }
  return data.every((value, i) => {
    const skipped = mask?.[i] ?? 0;
    return decoded.skipped[i] === skipped && decoded.data[i] === (skipped ? 0 : value);
  });
}

/** The data and mask of an image. Throws if it can't be encoded. */
function framePlanes(image: DmdImage): FramePlanes {
  if (image.width !== DMD_WIDTH || image.height !== DMD_HEIGHT) {
    throw new WpcEditError(
      "invalid-image",
      `A full frame image is 128 x 32 pixels, not ${image.width} x ${image.height}.`,
    );
  }
  const [data] = image.planes;
  const mask = maskWithXor(image);
  if (data.length !== FULL_FRAME_BYTES) {
    throw new WpcEditError(
      "invalid-image",
      `A full frame image is ${FULL_FRAME_BYTES} bytes (128 x 32 pixels), not ${data.length}.`,
    );
  }
  if (mask === null) {
    return { data, mask };
  }
  checkMask(mask);
  return { data, mask: mask.some((byte) => byte !== 0) ? mask : null };
}

/**
 * The mask of an image. XOR data with the value 0 leaves the display as it
 * is, so it counts as mask. Throws for other XOR data.
 */
function maskWithXor({ mask, xor, xorFlags }: DmdImage): Uint8Array | null {
  if (!xorFlags?.some((flag) => flag !== 0)) {
    return mask;
  }
  if (xor?.some((bits, i) => xorFlags[i] !== 0 && bits !== 0)) {
    throw new WpcEditError(
      "invalid-image",
      "The image flips pixels with XOR, which the encoder doesn't write.",
    );
  }
  return xorFlags.map((flag, i) => (flag !== 0 || mask?.[i] ? 0xff : 0x00));
}

function checkMask(mask: Uint8Array) {
  if (mask.length !== FULL_FRAME_BYTES) {
    throw new WpcEditError(
      "invalid-image",
      `The mask must be ${FULL_FRAME_BYTES} bytes, like the image.`,
    );
  }
  const partial = mask.findIndex((byte) => byte !== 0x00 && byte !== 0xff);
  if (partial >= 0) {
    const row = Math.floor(partial / ROW_BYTES);
    const firstPixel = (partial % ROW_BYTES) * 8;
    throw new WpcEditError(
      "invalid-image",
      `The mask covers 8 pixels per byte, so each byte must be 0x00 or 0xFF: byte ${partial} (row ${row}, pixels ${firstPixel}-${firstPixel + 7}) is not.`,
    );
  }
}
