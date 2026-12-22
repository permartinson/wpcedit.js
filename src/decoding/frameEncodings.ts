import { BitReader, COMMON_VALUE_COUNT } from "./BitReader.js";
import { FULL_FRAME_BYTES } from "./display.js";
import type { Direction } from "./display.js";
import type { FrameWriter } from "./FrameWriter.js";
import { decodePixelRuns } from "./pixelRuns.js";
import type { RomReader } from "./RomReader.js";

/** One way a full frame image can be stored in the ROM. */
export interface FrameEncoding {
  readonly direction: Direction;
  /** Decodes the bytes after the type byte. */
  readonly decode: (source: RomReader, frame: FrameWriter) => void;
}

/** The encodings, by the lower 4 bits of the type byte. */
export const FRAME_ENCODINGS: ReadonlyMap<number, FrameEncoding> = new Map([
  [0x00, { direction: "rows", decode: decodeRaw }],
  [0x01, { direction: "columns", decode: decodeRepeats }],
  [0x02, { direction: "rows", decode: decodeRepeats }],
  [0x03, { direction: "rows", decode: decodePixelRuns }],
  [0x04, { direction: "columns", decode: decodePackedRepeats }],
  [0x05, { direction: "rows", decode: decodePackedRepeats }],
  [0x06, { direction: "columns", decode: decodeXorRepeats }],
  [0x07, { direction: "rows", decode: decodeXorRepeats }],
  [0x08, { direction: "columns", decode: decodeSkips }],
  [0x09, { direction: "rows", decode: decodeSkips }],
  [0x0a, { direction: "columns", decode: decodePackedSkips }],
  [0x0b, { direction: "rows", decode: decodePackedSkips }],
]);

/** Where the values of an image come from: the bytes in the ROM, or a bit stream. */
interface ValueSource {
  next(): number;
}

/** 0x00: the 512 bytes as they are. */
function decodeRaw(source: RomReader, frame: FrameWriter) {
  for (let i = 0; i < FULL_FRAME_BYTES; i++) {
    frame.write(source.next());
  }
}

/** 0x01 and 0x02: the flag, then the values (see `readRepeats`). */
function decodeRepeats(source: RomReader, frame: FrameWriter) {
  const flag = source.next();
  readRepeats(source, flag, frame, (value) => frame.write(value));
}

/** 0x04 and 0x05: the flag, the 8 common values, then the values as a bit stream. */
function decodePackedRepeats(source: RomReader, frame: FrameWriter) {
  const flag = source.next();
  const bits = new BitReader(source, readCommonValues(source));
  readRepeats(bits, flag, frame, (value) => frame.write(value));
  bits.finishByte();
}

/** 0x06 and 0x07: like 0x01 and 0x02, but a repeated value flips pixels on the display. */
function decodeXorRepeats(source: RomReader, frame: FrameWriter) {
  const flag = source.next();
  readRepeats(source, flag, frame, (value) => frame.xor(value));
}

/** 0x08 and 0x09: see `readSkips`. */
function decodeSkips(source: RomReader, frame: FrameWriter) {
  readSkips(source, frame);
}

/** 0x0A and 0x0B: the 8 common values, then the values as a bit stream. */
function decodePackedSkips(source: RomReader, frame: FrameWriter) {
  const bits = new BitReader(source, readCommonValues(source));
  readSkips(bits, frame);
  bits.finishByte();
}

function readCommonValues(source: RomReader): number[] {
  return Array.from({ length: COMMON_VALUE_COUNT }, () => source.next());
}

/**
 * Every value is written as it is, except the flag, which is followed by a
 * count (0 means 256) and the value to repeat.
 */
function readRepeats(
  source: ValueSource,
  flag: number,
  frame: FrameWriter,
  repeat: (value: number) => void,
) {
  while (!frame.isFull) {
    const value = source.next();
    if (value !== flag) {
      frame.write(value);
      continue;
    }
    const count = source.next() || 256;
    const repeated = source.next();
    for (let i = 0; i < count && !frame.isFull; i++) {
      repeat(repeated);
    }
  }
}

/**
 * A count and that many bytes to write, then a count of bytes to skip, and
 * so on. The first value is 0 if the image starts with bytes to skip.
 */
function readSkips(source: ValueSource, frame: FrameWriter) {
  let isWriting = source.next() !== 0;
  while (!frame.isFull) {
    const count = source.next();
    for (let i = 0; i < count && !frame.isFull; i++) {
      if (isWriting) {
        frame.write(source.next());
      } else {
        frame.skip();
      }
    }
    isWriting = !isWriting;
  }
}
