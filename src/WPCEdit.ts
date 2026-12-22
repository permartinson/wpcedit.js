import { Settings } from "./stores/Settings.js";
import { Rom } from "./classes/Rom.js";
import { DmdImage } from "./classes/DmdImage.js";
import { mergePlanes, placeInFullFrame } from "./classes/Compose.js";
import { WPC } from "./resources/Constants.js";
import { encodeFullFrameInput, fullFrameInput } from "./classes/encodings/Encoder.js";
import type { EncodeOptions, EncodeResult } from "./classes/encodings/Encoder.js";

export { DmdImage } from "./classes/DmdImage.js";
export type { BmpOptions, BmpReadOptions, DmdImageData, PixelOptions } from "./classes/DmdImage.js";
export { Rom } from "./classes/Rom.js";
export type { Font, FullFrames, Reference, RomChecksum, TableLocation } from "./classes/Rom.js";
export type {
  EncodeOptions,
  EncodeResult,
  EncodingCandidate,
} from "./classes/encodings/Encoder.js";
export { escapeText, STRINGS_FORMAT_VERSION, unescapeText } from "./classes/Strings.js";
export type {
  PageSpace,
  RomSpace,
  SpaceArea,
  SpaceKind,
  SpaceSummary,
  SpaceUse,
} from "./classes/Space.js";
export type {
  RomString,
  RomStrings,
  RomWrite,
  StringExport,
  StringExportEntry,
  StringSource,
  StringTable,
  StringUsage,
} from "./classes/Strings.js";

const frameSize = WPC.DmdPageBytes;
const composed = (planes: Uint8Array[]) =>
  new DmdImage({ width: WPC.DmdCols, height: WPC.DmdRows, planes, encoding: 255, address: -1 });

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

  /** Logs what the library does to the console. */
  public static get verbose(): boolean {
    return Settings.verboseMode;
  }

  public static set verbose(state: boolean) {
    Settings.verboseMode = state;
  }
}
