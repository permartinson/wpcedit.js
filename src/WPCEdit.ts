import { logging } from "./rom/log.js";
import { DMD_HEIGHT, DMD_WIDTH, FULL_FRAME_BYTES } from "./decoding/display.js";
import { Rom } from "./rom/Rom.js";
import { DmdImage } from "./images/DmdImage.js";
import { drawGlyph, drawOnTop } from "./images/drawing.js";
import { encodeFullFrame } from "./encoding/encodeFullFrame.js";
import type { EncodeOptions, EncodeResult } from "./encoding/encodeFullFrame.js";

export { WpcEditError } from "./WpcEditError.js";
export type { WpcEditErrorCode } from "./WpcEditError.js";
export { DmdImage } from "./images/DmdImage.js";
export type { BmpOptions, BmpReadOptions, DmdImageData, PixelOptions } from "./images/DmdImage.js";
export { Rom } from "./rom/Rom.js";
export type { GameInfo } from "./game/GameInfo.js";
export type { VersionStyle } from "./game/version.js";
export type { HighScore, HighScoreChange, HighScores } from "./game/HighScores.js";
export type { Scores } from "./game/Scores.js";
export type { ButtonCode, ButtonCodeForm } from "./codes/ButtonCodes.js";
export type { IlluminationString, Lamp, Solenoid, Switch } from "./hardware/Hardware.js";
export type { SoundCall, SoundCalls } from "./sounds/SoundCalls.js";
export type { Adjustment, Adjustments, DefaultCondition } from "./game/Adjustments.js";
export type { AdjustmentExtension, NewAdjustment } from "./game/newAdjustment.js";
export type { Font } from "./images/Font.js";
export type { FullFrameEditOptions, FullFrameInfo } from "./images/FullFrameEditor.js";
export type { FullFrames } from "./images/FullFrames.js";
export type { ImageList } from "./images/ImageLists.js";
export { IMAGE_LIST_HEADER_LENGTH, imageListHeader } from "./images/imageListHeader.js";
export type { GlyphUsage } from "./images/GlyphEditor.js";
export type { GlyphAddition, NewGlyph } from "./images/GlyphPlanner.js";
export type { RomChecksum } from "./rom/Checksum.js";
export type { Patch, Reference, TableLocation } from "./rom/Rom.js";
export type { GlyphInfo } from "./decoding/glyphLayout.js";
export type { EncodeOptions, EncodeResult, EncodingCandidate } from "./encoding/encodeFullFrame.js";
export type { RomAddresses } from "./rom/RomAddresses.js";
export type { WpcPointer } from "./rom/AddressMap.js";
export type { RomWrite } from "./rom/RomData.js";
export type { RomTable } from "./tables/romTable.js";
export { STRINGS_FORMAT_VERSION } from "./strings/exportStrings.js";
export type { StringExport, StringExportEntry } from "./strings/exportStrings.js";
export type { RomStrings, StringUsage } from "./strings/RomStrings.js";
export type { RomString, StringSource, StringTable } from "./strings/StringTable.js";
export { escapeText, unescapeText } from "./strings/text.js";
export type { RomSpace } from "./space/RomSpace.js";
export type { PageSpace, SpaceArea, SpaceKind, SpaceSummary, SpaceUse } from "./space/SpaceArea.js";

const composed = (planes: Uint8Array[]) =>
  new DmdImage({ width: DMD_WIDTH, height: DMD_HEIGHT, planes, encoding: 255, address: -1 });

export class WPCEdit {
  private constructor() {}

  /** Reads a ROM file. Copies the data, and throws a WpcEditError if it isn't a WPC ROM. */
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
    const planes = glyph.planes.map((_, plane) => {
      const behind = background?.planes[plane] ?? background?.planes[0];
      const frame = behind ? new Uint8Array(behind) : new Uint8Array(FULL_FRAME_BYTES);
      drawGlyph(frame, glyph, plane, x, y);
      return frame;
    });
    return composed(planes);
  }

  /**
   * Shows the full frame other on top of frame, the way the game does:
   * pixels masked in other come from frame, and other's xor bits flip
   * pixels of frame. Returns a new image.
   */
  public static mergePlanes(frame: DmdImage, other: DmdImage): DmdImage {
    return composed([drawOnTop(frame.planes[0], other)]);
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
    return encodeFullFrame(image, options);
  }

  /** Logs which tables the library finds, and why it skips something, to the console. */
  public static get verbose(): boolean {
    return logging.verbose;
  }

  public static set verbose(state: boolean) {
    logging.verbose = state;
  }
}
