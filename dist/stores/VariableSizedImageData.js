import { WPC } from "../resources/Constants.js";
export class VariableSizedImageData {
    constructor() {
        this.tableAddress = 0;
        this.address = 0;
        this.currentTableIndex = 0;
        this.currentImageIndex = 0;
        this.currentImageXSize = 0;
        this.currentImageYSize = 0;
        this.currentImageXShift = 0;
        this.currentImageYShift = 0;
        this.minTableIndex = 0;
        this.minImageIndex = 0;
        this.maxTableIndex = 0;
        this.maxImageIndex = 0;
        const plane = new Uint8Array(WPC.DmdPageBytes);
        const dmdPlane = {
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
