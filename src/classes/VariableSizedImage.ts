import { legacy } from "../stores/Legacy.js";
import { DataTypes, WPC } from "../resources/Constants.js";
import { Plane } from "../resources/Plane.js";

export class VariableSizedImage {
  private static instance: VariableSizedImage;

  private static currentPlane: Plane = {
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

  public static init() {
    if (VariableSizedImage.instance) {
      return this.instance;
    }
    this.instance = new VariableSizedImage();
    return this.instance;
  }

  private constructor() {
  }

  public prev(steps: number) {
    legacy.ctx.decoder.decodePreviousIndex(steps, DataTypes.FontData);
  }

  public next(steps: number) {
    legacy.ctx.decoder.decodeNextIndex(steps, DataTypes.FontData);
  }

  public get maxImageIndex() {
    return legacy.ctx.vsData.maxImageIndex;
  }

  public get minImageIndex() {
    return legacy.ctx.vsData.minImageIndex;
  }

  public get maxTableIndex() {
    return legacy.ctx.vsData.maxTableIndex;
  }

  public get minTableIndex() {
    return legacy.ctx.vsData.minTableIndex;
  }

  public get indexMap() {
    return legacy.ctx.rom.vSImageTableMap;
  }

  public set index(index: number) {
    legacy.ctx.vsData.currentImageIndex = index;
  }

  public get index() {
    return legacy.ctx.vsData.currentImageIndex;
  }

  public set table(table: number) {
    legacy.ctx.vsData.currentTableIndex = table;
  }

  public get table() {
    return legacy.ctx.vsData.currentTableIndex;
  }

  public getImageAt(table: number, index: number) {
    legacy.ctx.vsData.currentTableIndex = table;
    legacy.ctx.vsData.currentImageIndex = index;
    VariableSizedImage._getCurrent();
    return VariableSizedImage.currentPlane;
  }

  public get plane(): Plane {
    VariableSizedImage._getCurrent();
    return VariableSizedImage.currentPlane;
  }

  public placeInFullFrame(
    vsPlane: Plane,
    xOffset: number,
    yOffset: number,
    fullFrameImage: Uint8Array = new Uint8Array(WPC.DmdPageBytes)
  ): Uint8Array {
    const vsByteWidth = Math.ceil(vsPlane.width / 8); // The size of the VS image, rounded up to full bytes
    // The bits will be moved this amount within the destination bytes (0-7, also when xOffset is negative):
    const bitOffset = ((xOffset % 8) + 8) % 8;
    const rowBytes = WPC.DmdCols / 8;

    // Calculate how many bytes the VS image will need when the offset has been applied:
    const bytesPerRow = Math.ceil((bitOffset + vsPlane.width + 1) / 8);
    const vsImageLength = bytesPerRow * vsPlane.height;

    // Masks values for merging the fullframe image with the VS image
    const startMask = 0xff >> (8 - bitOffset);
    const endBits = (bitOffset + vsPlane.width) % 8; // The number of bits used in the last byte of a row (0 = all 8)
    const endMask = (0xff << endBits) & 0xff;

    for (let i = 0; i < vsImageLength; i++) {
      const col = i % bytesPerRow;
      const row = Math.floor(i / bytesPerRow);

      // References to the original bytes in the VS image:
      const prevByteIndex = vsByteWidth * row + (col - 1);
      const thisByteIndex = vsByteWidth * row + col;

      // Calculate the byte position in the fullframe image that will be written over by the new bytes:
      const destXPos = Math.floor(xOffset / 8) + col;
      const destYPos = yOffset + row;
      const destPos = destYPos * rowBytes + destXPos;

      // Cut off the parts that are outside the full frame image. Without this, a byte past the
      // right edge would be written at the start of the next row.
      if (destXPos < 0 || destXPos >= rowBytes || destYPos < 0 || destYPos >= WPC.DmdRows) {
        continue;
      }

      // Store the original value of that byte so that we can merge them:
      const sourceByte = fullFrameImage[destPos];
      let mergeByte = sourceByte & startMask; // removing the bits that should contain the VS image

      // Figuring out the new byte values, after the offset has been applied:
      let prevByte = 0x00;
      let thisByte = 0x00;

      // Move the bits to their new position:
      if (col > 0) {
        prevByte = (vsPlane.image[prevByteIndex] >> (8 - bitOffset)) & 0xff;
        mergeByte = 0x00; // Only merge with the fullframe image if it is the first byte in the line
      }
      if (col < bytesPerRow) {
        thisByte = (vsPlane.image[thisByteIndex] << bitOffset) & 0xff;
        thisByte = (mergeByte + thisByte) & 0xff;
      }
      let destByte = prevByte + thisByte; // Combine the bytes

      // Remove the last bits and merge with the fullframe image:
      if (col == bytesPerRow - 1) {
        destByte = destByte & (0xff >> (8 - endBits));
        destByte = destByte + (sourceByte & endMask);
      }
      // Store the byte back into the fullframe image:
      fullFrameImage[destPos] = destByte;
    }
    return fullFrameImage;
  }

  private static _getCurrent() {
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
    // The ROM address of this font or sprite table (not of the list of tables)
    VariableSizedImage.currentPlane.tableAddress =
      legacy.ctx.parser.getROMAddressOfVariableSizedImageTable(
        legacy.ctx.vsData.currentTableIndex
      ) ?? -1;
  }
}
