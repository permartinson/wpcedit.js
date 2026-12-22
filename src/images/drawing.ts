import { DMD_HEIGHT, DMD_WIDTH } from "../decoding/display.js";
import type { DmdImage } from "./DmdImage.js";

const ROW_BYTES = DMD_WIDTH / 8;

/**
 * Draws one plane of a glyph into a plane of a full frame, with its top left
 * corner at (left, top). The parts outside the frame are cut off.
 */
export function drawGlyph(
  frame: Uint8Array,
  glyph: DmdImage,
  plane: number,
  left: number,
  top: number,
) {
  for (let y = 0; y < glyph.height; y++) {
    for (let x = 0; x < glyph.width; x++) {
      const isInside =
        left + x >= 0 && left + x < DMD_WIDTH && top + y >= 0 && top + y < DMD_HEIGHT;
      if (isInside) {
        setPixel(frame, left + x, top + y, glyph.pixel(x, y, plane));
      }
    }
  }
}

function setPixel(frame: Uint8Array, x: number, y: number, isLit: number) {
  const position = y * ROW_BYTES + (x >> 3);
  const bit = 1 << (x & 7);
  frame[position] = isLit ? frame[position] | bit : frame[position] & ~bit;
}

/**
 * The plane that the display shows when the game draws a full frame image on
 * top of what is there: masked bytes stay as they are, and XOR bits flip
 * pixels.
 */
export function drawOnTop(display: Uint8Array, image: DmdImage): Uint8Array {
  const { mask, xor, xorFlags } = image;
  const [plane] = image.planes;
  const length = Math.min(display.length, plane.length);
  return display.slice(0, length).map((shown, i) => {
    if (mask?.[i] === 0xff) {
      return shown;
    }
    const flipped = (shown ^ (xor?.[i] ?? 0)) & (xorFlags?.[i] ?? 0);
    return plane[i] | flipped;
  });
}
