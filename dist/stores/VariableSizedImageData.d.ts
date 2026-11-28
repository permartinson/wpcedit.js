import * as Defines from "../resources/Defines.js";
export declare class VariableSizedImageData {
    tableAddress: number;
    address: number;
    currentTableIndex: number;
    currentImageIndex: number;
    currentImageXSize: number;
    currentImageYSize: number;
    currentImageXShift: number;
    currentImageYShift: number;
    minTableIndex: number;
    minImageIndex: number;
    maxTableIndex: number;
    maxImageIndex: number;
    planes: Defines.DmdPlanes;
    constructor();
}
