import { RomData } from "../stores/ROM.js";
import { FullFrameImageData } from "../stores/FullFrameImageData.js";
import { VariableSizedImageData } from "../stores/VariableSizedImageData.js";
import { DataParser } from "./DataParser.js";
import { DmdDecoder } from "./DmdDecoder.js";
export declare class RomContext {
    readonly rom: RomData;
    readonly ffData: FullFrameImageData;
    readonly vsData: VariableSizedImageData;
    readonly parser: DataParser;
    readonly decoder: DmdDecoder;
    constructor();
}
