import * as Defines from "../resources/Defines.js";
import { WPC } from "../resources/Constants.js";

export class FullFrameImageData {
  public tableAddress = 0;
  /** The ROM position of the 3-byte pointer to the table (-1 if not found). */
  public pointerAddress = -1;
  /** The ROM position of the instruction where the pointer was found (-1 if not found). */
  public codeAddress = -1;
  public currentImageIndex = 0;
  public planes!: Defines.DmdPlanes;

  constructor() {
    const plane = new Uint8Array(WPC.DmdPageBytes);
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
