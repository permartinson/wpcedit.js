import { legacy } from "../stores/Legacy.js";
import { DataTypes, WPC } from "../resources/Constants.js";
export class VariableSizedImage {
    static init() {
        if (VariableSizedImage.instance) {
            return this.instance;
        }
        this.instance = new VariableSizedImage();
        return this.instance;
    }
    constructor() {
    }
    prev(steps) {
        legacy.ctx.decoder.decodePreviousIndex(steps, DataTypes.FontData);
    }
    next(steps) {
        legacy.ctx.decoder.decodeNextIndex(steps, DataTypes.FontData);
    }
    get maxImageIndex() {
        return legacy.ctx.vsData.maxImageIndex;
    }
    get minImageIndex() {
        return legacy.ctx.vsData.minImageIndex;
    }
    get maxTableIndex() {
        return legacy.ctx.vsData.maxTableIndex;
    }
    get minTableIndex() {
        return legacy.ctx.vsData.minTableIndex;
    }
    get indexMap() {
        return legacy.ctx.rom.vSImageTableMap;
    }
    set index(index) {
        legacy.ctx.vsData.currentImageIndex = index;
    }
    get index() {
        return legacy.ctx.vsData.currentImageIndex;
    }
    set table(table) {
        legacy.ctx.vsData.currentTableIndex = table;
    }
    get table() {
        return legacy.ctx.vsData.currentTableIndex;
    }
    getImageAt(table, index) {
        legacy.ctx.vsData.currentTableIndex = table;
        legacy.ctx.vsData.currentImageIndex = index;
        VariableSizedImage._getCurrent();
        return VariableSizedImage.currentPlane;
    }
    get plane() {
        VariableSizedImage._getCurrent();
        return VariableSizedImage.currentPlane;
    }
    placeInFullFrame(vsPlane, xOffset, yOffset, fullFrameImage = new Uint8Array(WPC.DmdPageBytes)) {
        const vsByteWidth = Math.ceil(vsPlane.width / 8);
        const bitOffset = ((xOffset % 8) + 8) % 8;
        const rowBytes = WPC.DmdCols / 8;
        const bytesPerRow = Math.ceil((bitOffset + vsPlane.width + 1) / 8);
        const vsImageLength = bytesPerRow * vsPlane.height;
        const startMask = 0xff >> (8 - bitOffset);
        const endBits = (bitOffset + vsPlane.width) % 8;
        const endMask = (0xff << endBits) & 0xff;
        for (let i = 0; i < vsImageLength; i++) {
            const col = i % bytesPerRow;
            const row = Math.floor(i / bytesPerRow);
            const prevByteIndex = vsByteWidth * row + (col - 1);
            const thisByteIndex = vsByteWidth * row + col;
            const destXPos = Math.floor(xOffset / 8) + col;
            const destYPos = yOffset + row;
            const destPos = destYPos * rowBytes + destXPos;
            if (destXPos < 0 || destXPos >= rowBytes || destYPos < 0 || destYPos >= WPC.DmdRows) {
                continue;
            }
            const sourceByte = fullFrameImage[destPos];
            let mergeByte = sourceByte & startMask;
            let prevByte = 0x00;
            let thisByte = 0x00;
            if (col > 0) {
                prevByte = (vsPlane.image[prevByteIndex] >> (8 - bitOffset)) & 0xff;
                mergeByte = 0x00;
            }
            if (col < bytesPerRow) {
                thisByte = (vsPlane.image[thisByteIndex] << bitOffset) & 0xff;
                thisByte = (mergeByte + thisByte) & 0xff;
            }
            let destByte = prevByte + thisByte;
            if (col == bytesPerRow - 1) {
                destByte = destByte & (0xff >> (8 - endBits));
                destByte = destByte + (sourceByte & endMask);
            }
            fullFrameImage[destPos] = destByte;
        }
        return fullFrameImage;
    }
    static _getCurrent() {
        var _a;
        legacy.ctx.decoder.decodeVariableSizedImageData();
        VariableSizedImage.currentPlane.image =
            legacy.ctx.vsData.planes.plane0.data;
        VariableSizedImage.currentPlane.mask =
            legacy.ctx.vsData.planes.plane0.skipped;
        VariableSizedImage.currentPlane.xor =
            legacy.ctx.vsData.planes.plane0.xorBits;
        VariableSizedImage.currentPlane.type =
            legacy.ctx.vsData.planes.plane0.encoding;
        VariableSizedImage.currentPlane.width =
            legacy.ctx.vsData.currentImageXSize;
        VariableSizedImage.currentPlane.height =
            legacy.ctx.vsData.currentImageYSize;
        VariableSizedImage.currentPlane.xOffset =
            legacy.ctx.vsData.currentImageXShift;
        VariableSizedImage.currentPlane.yOffset =
            legacy.ctx.vsData.currentImageYShift;
        VariableSizedImage.currentPlane.address = legacy.ctx.vsData.address;
        VariableSizedImage.currentPlane.tableAddress =
            (_a = legacy.ctx.parser.getROMAddressOfVariableSizedImageTable(legacy.ctx.vsData.currentTableIndex)) !== null && _a !== void 0 ? _a : -1;
    }
}
VariableSizedImage.currentPlane = {
    width: 0,
    height: 0,
    image: new Uint8Array(),
    mask: new Uint8Array(),
    xor: new Uint8Array(WPC.DmdPageBytes),
    flags: new Uint8Array(WPC.DmdPageBytes),
    xOffset: 0,
    yOffset: 0,
    type: 255,
    address: 0,
    tableAddress: 0,
};
