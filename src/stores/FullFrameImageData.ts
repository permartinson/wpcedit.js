import * as Defines from "../resources/Defines.js";
import { WPC } from "../resources/Constants.js";

export class FullFrameImageData {
  public tableAddress = 0;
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
