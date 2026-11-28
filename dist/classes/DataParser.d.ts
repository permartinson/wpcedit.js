import type { RomContext } from "./RomContext.js";
export type WpcPointer = {
    addr: number;
    page: number;
};
export declare class DataParser {
    private readonly rom;
    private readonly vsData;
    private readonly ffData;
    constructor(ctx: RomContext);
    private wordAt;
    initTableAddrs(dataType: number): 0 | -1 | undefined;
    private skipPointer;
    getFirstImageIndex(tableIndex: number): number;
    getNextImageIndex(imageIndex: number, tableIndex: number): number;
    getLastImageIndex(imageIndex: number, tableIndex: number): {
        last: number;
        indices: number[];
    };
    getPrevImageIndex(imageIndex: number, tableIndex: number): number;
    private isValidTableIndex;
    getROMAddressOfVariableSizedImageTable(tableIndex: number): number | null;
    extractWPCAddrAndPageOfImageTable(tableIndex: number): WpcPointer | null;
    private getROMAddressFromWPCAddrAndPage;
    private getAddrToWPCAddressOfVariableSizedImageTable;
    getROMAddressFromAddrOf3ByteWPCAddrPage(src: number): number | null;
    getROMAddressFrom3ByteWPCAddrPage(addrHigh: number, addrLow: number, page: number): number | null;
    private getROMAddressFromWPCPointer;
    getROMAddressOfVariableSizedImageIndex(tableIndex: number, imageIndex: number): number | null;
    private extractWPCAddrAndPageFromBuffer;
    private validateWPCPointer;
    private processHitType;
    preAnalyzeVariableSizedImageTable(): 0 | -1;
    getVariableSizedImageTableMetadata(tableIndex: number): {
        height: number;
        spacing: number;
    } | null;
}
