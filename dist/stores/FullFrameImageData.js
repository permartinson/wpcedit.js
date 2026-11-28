import { WPC } from "../resources/Constants.js";
export class FullFrameImageData {
    constructor() {
        this.tableAddress = 0;
        this.currentImageIndex = 0;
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
