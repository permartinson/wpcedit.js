import { DMD_HEIGHT, DMD_WIDTH } from "../decoding/display.js";
import { GlyphHeader } from "../decoding/GlyphHeader.js";
import type { GlyphInfo } from "../decoding/glyphLayout.js";
import type { DmdImage } from "../images/DmdImage.js";
import { WpcEditError } from "../WpcEditError.js";

/** Headers the encoder can write over: the ones the decoder knows. */
export const EDITABLE_HEADERS: readonly (number | null)[] = [null, ...Object.values(GlyphHeader)];

/**
 * Encodes a glyph or sprite in the smallest form that holds it: without a
 * header when it has one plane and the table's height, otherwise with a
 * 0x00 header (0xFD if the glyph had that), or 0xFF for two planes. The
 * offsets of the old header are kept, and a glyph that had a header keeps
 * it if it still fits in the old glyph's place, so that fewer bytes change.
 * Throws for an image the ROM can't hold.
 */
export function encodeGlyph(
  image: DmdImage,
  tableHeight: number,
  old: GlyphInfo | null,
): Uint8Array {
  checkGlyph(image);
  const { width, height } = image;
  const [plane0, plane1] = image.planes;
  const offsetsAndSize = [...(old?.offsets ?? [0, 0]), height, width];
  if (image.planes.length === 2) {
    return new Uint8Array([GlyphHeader.bicolorDirect, ...offsetsAndSize, ...plane1, ...plane0]);
  }
  const header = old?.header === GlyphHeader.fd ? GlyphHeader.fd : GlyphHeader.monochrome;
  const withHeader = new Uint8Array([header, ...offsetsAndSize, ...plane0]);
  const keepsHeader = old !== null && old.header !== null && withHeader.length <= old.size;
  return height !== tableHeight || keepsHeader ? withHeader : new Uint8Array([width, ...plane0]);
}

function checkGlyph({ width, height, mask, planes }: DmdImage) {
  if (width < 1 || width > DMD_WIDTH || height < 1 || height > DMD_HEIGHT) {
    throw new WpcEditError(
      "invalid-image",
      `A glyph or sprite can be 1-128 pixels wide and 1-32 high, not ${width} x ${height}.`,
    );
  }
  if (mask?.some((byte) => byte !== 0)) {
    throw new WpcEditError(
      "invalid-image",
      "Fonts and sprites have no mask in the ROM, so the image can't have one.",
    );
  }
  if (planes.length > 2) {
    throw new WpcEditError("invalid-image", "A sprite has at most two planes.");
  }
  const length = Math.ceil(width / 8) * height;
  planes.forEach((plane, i) => {
    if (plane.length !== length) {
      throw new WpcEditError(
        "invalid-image",
        `Plane ${i} has ${plane.length} bytes, but a ${width} x ${height} image has ${length}.`,
      );
    }
  });
}
