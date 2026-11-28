import { placeInFullFrame } from "./Compose.js";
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
    return placeInFullFrame(vsPlane.image, vsPlane.width, vsPlane.height, xOffset, yOffset, fullFrameImage);
  }

  private static _getCurrent() {
    legacy.ctx.decoder.decodeVariableSizedImageData();
    VariableSizedImage.currentPlane.image =
      legacy.ctx.vsData.planes.plane0.data;
    VariableSizedImage.currentPlane.mask =
      legacy.ctx.vsData.planes.plane0.skipped;
    VariableSizedImage.currentPlane.xor =
      legacy.ctx.vsData.planes.plane0.xorBits;
    VariableSizedImage.currentPlane.flags =
      legacy.ctx.vsData.planes.plane0.xorFlags;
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
