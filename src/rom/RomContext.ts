import { RomData } from "./RomData.js";
import { FullFrameImageData } from "../decoding/FullFrameImageData.js";
import { VariableSizedImageData } from "../decoding/VariableSizedImageData.js";
import { DataParser } from "../tables/DataParser.js";
import { DmdDecoder } from "../decoding/DmdDecoder.js";

/**
 * Everything the library knows about one ROM: the ROM data, the state of
 * the full frame and font decoding, and the parser and decoder that work on
 * them. In the original WPC Edit these are the members of the DMD class
 * (CommonData, FullFrameImageData, VariableSizedImageData).
 */
export class RomContext {
  public readonly rom = new RomData();
  public readonly ffData = new FullFrameImageData();
  public readonly vsData = new VariableSizedImageData();
  public readonly parser: DataParser;
  public readonly decoder: DmdDecoder;

  constructor() {
    this.parser = new DataParser(this);
    this.decoder = new DmdDecoder(this);
  }
}
