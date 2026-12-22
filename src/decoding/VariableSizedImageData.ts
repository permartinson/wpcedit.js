import { FULL_FRAME_BYTES } from "./display.js";
import * as Defines from "./Defines.js";

export class VariableSizedImageData {
  public tableAddress = 0;
  /** The ROM position of the 3-byte pointer to the table (-1 if not found). */
  public pointerAddress = -1;
  /** The ROM position of the instruction where the pointer was found (-1 if not found). */
  public codeAddress = -1;
  public address = 0;

  public currentTableIndex = 0;
  public currentImageIndex = 0;
  public currentImageXSize = 0;
  public currentImageYSize = 0;

  public currentImageXShift = 0;
  public currentImageYShift = 0;

  public minTableIndex = 0;
  public minImageIndex = 0;
  public maxTableIndex = 0;
  public maxImageIndex = 0;

  /** The glyph indices of each table. */
  public glyphIndices: number[][] = [];

  public planes!: Defines.DmdPlanes;

  constructor() {
    const plane = new Uint8Array(FULL_FRAME_BYTES);
    const dmdPlane: Defines.DmdPlane = {
      status: 0,
      size: 0,
      data: plane,
      skipped: plane,
      xorFlags: plane,
      xorBits: plane,
      encoding: 255,
      address: 0,
      tableAddress: 0,
    };
    this.planes = {
      plane0: dmdPlane,
      plane1: dmdPlane,
    };
  }
}
