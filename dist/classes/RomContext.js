import { RomData } from "../stores/ROM.js";
import { FullFrameImageData } from "../stores/FullFrameImageData.js";
import { VariableSizedImageData } from "../stores/VariableSizedImageData.js";
import { DataParser } from "./DataParser.js";
import { DmdDecoder } from "./DmdDecoder.js";
export class RomContext {
    constructor() {
        this.rom = new RomData();
        this.ffData = new FullFrameImageData();
        this.vsData = new VariableSizedImageData();
        this.parser = new DataParser(this);
        this.decoder = new DmdDecoder(this);
    }
}
