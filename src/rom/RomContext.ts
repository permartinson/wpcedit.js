import { decodeFullFrame } from "../decoding/decodeFullFrame.js";
import type { DecodedFullFrame } from "../decoding/decodeFullFrame.js";
import type { FontTable } from "../tables/FontTable.js";
import { followPointer, POINTER_LENGTH, readTables } from "../tables/readTables.js";
import type { FoundTable } from "../tables/readTables.js";
import { RomData } from "./RomData.js";

/** The data of one ROM, and the tables that lead to its images. */
export class RomContext {
  public readonly rom = new RomData();
  public fontList: FoundTable | undefined;
  public fontTables: readonly FontTable[] = [];
  public graphics: FoundTable | undefined;

  /** Reads the ROM. Throws if it isn't a WPC ROM with fonts and images. */
  public load(data: Uint8Array) {
    this.rom.setRom(data);
    const { fontList, fontTables, graphics } = readTables(this.rom);
    this.fontList = fontList;
    this.fontTables = fontTables;
    this.graphics = graphics;
  }

  /** The position of the pointer to a full frame image, or undefined if there is no graphics table. */
  public fullFramePointer(index: number): number | undefined {
    return this.graphics && this.graphics.address + POINTER_LENGTH * index;
  }

  /** The full frame image at the index in the graphics table, or undefined if it isn't an image. */
  public decodeFullFrame(index: number): DecodedFullFrame | undefined {
    const pointerAddress = this.fullFramePointer(index);
    const address =
      pointerAddress === undefined ? undefined : followPointer(this.rom, pointerAddress);
    return address === undefined ? undefined : decodeFullFrame(this.rom.data, address);
  }
}
