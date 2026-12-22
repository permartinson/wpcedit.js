import { DmdDecoder } from "../decoding/DmdDecoder.js";
import { FullFrameImageData } from "../decoding/FullFrameImageData.js";
import { VariableSizedImageData } from "../decoding/VariableSizedImageData.js";
import type { FontTable } from "../tables/FontTable.js";
import { readTables } from "../tables/readTables.js";
import type { FoundTable } from "../tables/readTables.js";
import { RomData } from "./RomData.js";

/** Everything needed to decode the images of one ROM. */
export class RomContext {
  public readonly rom = new RomData();
  public readonly ffData = new FullFrameImageData();
  public readonly vsData = new VariableSizedImageData();
  public readonly decoder = new DmdDecoder(this);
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
    this.ffData.tableAddress = graphics?.address ?? -1;
  }
}
