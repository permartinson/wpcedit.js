import { logging } from "./rom/log.js";
import { DMD_HEIGHT, DMD_WIDTH, FULL_FRAME_BYTES } from "./decoding/display.js";
import { Rom } from "./rom/Rom.js";
import { DmdImage } from "./images/DmdImage.js";
import { mergePlanes, placeInFullFrame } from "./images/Compose.js";
import { encodeFullFrameInput, fullFrameInput } from "./encoding/Encoder.js";
import type { EncodeOptions, EncodeResult } from "./encoding/Encoder.js";

export { DmdImage } from "./images/DmdImage.js";
export type { BmpOptions, BmpReadOptions, DmdImageData, PixelOptions } from "./images/DmdImage.js";
export { Rom } from "./rom/Rom.js";
export type { Font } from "./images/Font.js";
export type { FullFrames } from "./images/FullFrames.js";
export type { RomChecksum } from "./rom/Checksum.js";
export type { Reference, TableLocation } from "./rom/Rom.js";
export type { EncodeOptions, EncodeResult, EncodingCandidate } from "./encoding/Encoder.js";
export { escapeText, STRINGS_FORMAT_VERSION, unescapeText } from "./strings/Strings.js";
export type {
  PageSpace,
  RomSpace,
  SpaceArea,
  SpaceKind,
  SpaceSummary,
  SpaceUse,
} from "./space/Space.js";
export type {
  RomString,
  RomStrings,
  RomWrite,
  StringExport,
  StringExportEntry,
  StringSource,
  StringTable,
  StringUsage,
} from "./strings/Strings.js";

const frameSize = FULL_FRAME_BYTES;
const composed = (planes: Uint8Array[]) =>
  new DmdImage({ width: DMD_WIDTH, height: DMD_HEIGHT, planes, encoding: 255, address: -1 });

export class WPCEdit {
  private constructor() {}

  /** Reads a ROM file. Copies the data, and throws an Error if it isn't a WPC ROM. */
  public static load(data: Uint8Array): Rom {
    return Rom.load(data);
  }

  /**
   * Draws a font glyph or sprite into a 128 x 32 full frame at (x, y), on
   * top of the background frame if one is given. Parts outside the frame
   * are cut off. Returns a new image.
   */
  public static placeInFrame(
    glyph: DmdImage,
    x: number,
    y: number,
    background?: DmdImage,
  ): DmdImage {
    const planes = glyph.planes.map((plane, i) => {
      const frame =
        (background?.planes[i] ?? background?.planes[0])?.slice() ?? new Uint8Array(frameSize);
      return placeInFullFrame(plane, glyph.width, glyph.height, x, y, frame);
    });
    return composed(planes);
  }

  /**
   * Shows the full frame other on top of frame, the way the game does:
   * pixels masked in other come from frame, and other's xor bits flip
   * pixels of frame. Returns a new image.
   */
  public static mergePlanes(frame: DmdImage, other: DmdImage): DmdImage {
    const empty = new Uint8Array(frameSize);
    return composed([
      mergePlanes(
        frame.planes[0],
        other.planes[0],
        other.mask ?? empty,
        other.xor ?? empty,
        other.xorFlags ?? empty,
      ),
    ]);
  }

  /**
   * Encodes a full frame image (128 x 32) the way the game's ROM holds it:
   * in every encoding that can show it, each checked by decoding it again,
   * and returns the smallest. Pixels where the image's mask is set (0xFF,
   * whole bytes of 8 pixels) are skipped, so that the game leaves what is
   * on the display there; only encodings 0x08-0x0B can do that. XOR data
   * with the value 0 counts as mask. Throws for an image with other XOR
   * data, the wrong size, or a mask byte that isn't 0x00 or 0xFF.
   */
  public static encodeFullFrame(image: DmdImage, options: EncodeOptions = {}): EncodeResult {
    return encodeFullFrameInput(fullFrameInput(image), options);
  }

  /** Logs which tables the library finds, and why it skips something, to the console. */
  public static get verbose(): boolean {
    return logging.verbose;
  }

  public static set verbose(state: boolean) {
    logging.verbose = state;
  }
}
