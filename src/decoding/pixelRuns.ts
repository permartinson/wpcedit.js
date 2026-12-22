import { BitStream } from "./BitStream.js";
import { FULL_FRAME_BYTES } from "./display.js";
import type { FrameWriter } from "./FrameWriter.js";
import type { RomReader } from "./RomReader.js";

const FULL_FRAME_PIXELS = 8 * FULL_FRAME_BYTES;

/** 15 pixels of a run that goes on with the next code. */
const LONG_RUN = { code: "00", length: 15 };

/** The codes for the lengths of runs. Common lengths have short codes. */
const RUN_LENGTHS: ReadonlyMap<string, number> = new Map([
  ["01", 1],
  ["1001", 2],
  ["1011", 3],
  ["1101", 4],
  ["1000", 5],
  ["1010", 6],
  ["1100", 7],
  ["111001", 8],
  ["111011", 9],
  ["111101", 10],
  ["111111", 11],
  ["111000", 12],
  ["111010", 13],
  ["111100", 14],
  ["111110", 15],
]);

/**
 * 0x03: the lengths of runs of pixels, as a bit stream. The first run is
 * unlit and one pixel longer than what shows, the next one is lit, and so
 * on. After the last run, one more code marks the end.
 */
export function decodePixelRuns(source: RomReader, frame: FrameWriter) {
  const bits = new BitStream(source);
  let position = -1;
  let byte = 0;
  let isLit = false;
  while (position < FULL_FRAME_PIXELS) {
    const { length, goesOn } = readRun(bits);
    for (let i = 0; i < length; i++, position++) {
      // The leftmost pixel is the lowest bit.
      byte |= isLit ? 1 << (position % 8) : 0;
      if (position % 8 === 7 && !frame.isFull) {
        frame.write(byte);
        byte = 0;
      }
    }
    isLit = goesOn ? isLit : !isLit;
  }
  readRun(bits);
  bits.finishByte();
}

function readRun(bits: BitStream): { length: number; goesOn: boolean } {
  let code = "";
  for (;;) {
    code += bits.next() ? "1" : "0";
    if (code === LONG_RUN.code) {
      return { length: LONG_RUN.length, goesOn: true };
    }
    const length = RUN_LENGTHS.get(code);
    if (length !== undefined) {
      return { length, goesOn: false };
    }
  }
}
