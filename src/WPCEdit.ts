import { Settings } from "./stores/Settings.js";
import { Rom } from "./classes/Rom.js";
import { DmdImage } from "./classes/DmdImage.js";
import { mergePlanes, placeInFullFrame } from "./classes/Compose.js";
import { WPC } from "./resources/Constants.js";

export { DmdImage } from "./classes/DmdImage.js";
export type { BmpOptions, DmdImageData } from "./classes/DmdImage.js";
export { Rom } from "./classes/Rom.js";
export type { Font, FullFrames, Reference, RomChecksum, TableLocation } from "./classes/Rom.js";
export { escapeText, STRINGS_FORMAT_VERSION, unescapeText } from "./classes/Strings.js";
export type { PageSpace, RomSpace, SpaceArea, SpaceKind, SpaceSummary, SpaceUse } from "./classes/Space.js";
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
  public static placeInFrame(glyph: DmdImage, x: number, y: number, background?: DmdImage): DmdImage {
    const planes = glyph.planes.map((plane, i) => {
      const frame = (background?.planes[i] ?? background?.planes[0])?.slice() ?? new Uint8Array(frameSize);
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
      mergePlanes(frame.planes[0], other.planes[0], other.mask ?? empty, other.xor ?? empty, other.xorFlags ?? empty),
    ]);
  }

  /** Logs what the library does to the console. */
  public static get verbose(): boolean {
    return Settings.verboseMode;
  }

  public static set verbose(state: boolean) {
    Settings.verboseMode = state;
  }
}
