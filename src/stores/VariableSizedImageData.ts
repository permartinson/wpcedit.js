import * as Defines from "../resources/Defines.js";
import { WPC } from "../resources/Constants.js";

export class VariableSizedImageData {
  public tableAddress = 0;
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
