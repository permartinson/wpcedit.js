import * as Defines from "../resources/Defines.js";
import type { RomContext } from "./RomContext.js";
export declare class DmdDecoder {
    private readonly ctx;
    private readonly rom;
    private readonly vsData;
    private readonly ffData;
    constructor(ctx: RomContext);
    private get parser();
    decodeNextIndex(count: number, dataType: number): void;
    private incrementVariableSizedImageIndex;
    private decrementVariableSizedImageIndex;
    decodePreviousIndex(count: number, dataType: number): void;
    countFullFrameImages(): number;
    decodeFullFrameGraphic(graphicIndex: number): void;
    decodeVariableSizedImageData(): void;
    decodeVariableSizedImageIndexToPlane(tableIndex: number, imageIndex: number): Defines.DmdPlanes;
    private decodeVariableSizedImage;
    private decodeVariableSizedImageToBits;
    private decodeVariableSizedImageNoHeader;
    private decodeVariableSizedImageHeader;
    getImageEncoding(index: number): number;
    private decodeImageToPlane;
    private decodePlaneInit;
    private decodeFullFrameGraphicImage;
}
