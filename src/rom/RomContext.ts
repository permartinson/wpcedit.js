import { decodeFullFrame } from "../decoding/decodeFullFrame.js";
import type { DecodedFullFrame } from "../decoding/decodeFullFrame.js";
import type { DrawingCode } from "../tables/drawingCode.js";
import type { FontTable } from "../tables/FontTable.js";
import type { FrameEntry } from "../tables/FrameTable.js";
import { POINTER_LENGTH } from "../tables/pointers.js";
import { findLookupFunction } from "../strings/lookupFunction.js";
import { readTables } from "../tables/readTables.js";
import type { FoundTable } from "../tables/readTables.js";
import { RomData } from "./RomData.js";
import { WpcEditError } from "../WpcEditError.js";

/** The data of one ROM, and the tables that lead to its images. */
export class RomContext {
  public readonly rom = new RomData();
  public fontList: FoundTable | undefined;
  public fontTables: readonly FontTable[] = [];
  /** Unused bytes that would be read as a font table if anything else was there. */
  public afterFontTables: number | undefined;
  public graphics: FoundTable | undefined;
  /** The full frame images in the graphics table. */
  public frames: readonly FrameEntry[] = [];
  /** What the game's code for drawing full frame images can do. */
  public drawingCode: DrawingCode | undefined;

  /**
   * Reads the ROM. The games with a segment display have no fonts or
   * images, so what shows that such a ROM is a WPC ROM is the function that
   * looks up strings, which nearly all WPC games have. Throws if the ROM has
   * neither.
   */
  public load(data: Uint8Array) {
    this.rom.setRom(data);
    const tables = readTables(this.rom);
    if (tables.fontList === undefined && findLookupFunction(this.rom) === undefined) {
      throw new WpcEditError(
        "not-a-wpc-rom",
        "Could not determine data table location in ROM image.",
      );
    }
    this.fontList = tables.fontList;
    this.fontTables = tables.fontTables;
    this.afterFontTables = tables.afterFontTables;
    this.graphics = tables.graphics;
    this.frames = tables.frames;
    this.drawingCode = tables.drawingCode;
  }

  /** The position of the pointer to a full frame image, or undefined if there is no graphics table. */
  public fullFramePointer(index: number): number | undefined {
    return this.graphics && this.graphics.address + POINTER_LENGTH * index;
  }

  /** The full frame image at the index in the graphics table, or undefined if there is none. */
  public decodeFullFrame(index: number): DecodedFullFrame | undefined {
    const entry = this.frames[index];
    return entry && decodeFullFrame(this.rom.data, entry.address, entry.storage);
  }
}
