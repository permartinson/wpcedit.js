import { decodeFullFrame } from "../decoding/decodeFullFrame.js";
import type { DecodedFullFrame } from "../decoding/decodeFullFrame.js";
import type { DrawingCode } from "../tables/drawingCode.js";
import type { FontTable } from "../tables/FontTable.js";
import type { FrameEntry } from "../tables/FrameTable.js";
import { POINTER_LENGTH } from "../tables/pointers.js";
import { readTables } from "../tables/readTables.js";
import type { FoundTable } from "../tables/readTables.js";
import { RomData } from "./RomData.js";

/** The data of one ROM, and the tables that lead to its images. */
export class RomContext {
  public readonly rom = new RomData();
  public fontList: FoundTable | undefined;
  public fontTables: readonly FontTable[] = [];
  public graphics: FoundTable | undefined;
  /** The full frame images in the graphics table. */
  public frames: readonly FrameEntry[] = [];
  /** What the game's code for drawing full frame images can do. */
  public drawingCode: DrawingCode | undefined;

  /** Reads the ROM. Throws if it isn't a WPC ROM with fonts and images. */
  public load(data: Uint8Array) {
    this.rom.setRom(data);
    const { fontList, fontTables, graphics, frames, drawingCode } = readTables(this.rom);
    this.fontList = fontList;
    this.fontTables = fontTables;
    this.graphics = graphics;
    this.frames = frames;
    this.drawingCode = drawingCode;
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
