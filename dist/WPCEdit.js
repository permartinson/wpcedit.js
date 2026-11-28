import { DataParser } from "./classes/DataParser.js";
import { Settings } from "./stores/Settings.js";
import { VariableSizedImageData } from "./stores/VariableSizedImageData.js";
import { FullFrameImageData } from "./stores/FullFrameImageData.js";
import { VariableSizedImage } from "./classes/VariableSizedImage.js";
import { FullFrameImage } from "./classes/FullFrameImage.js";
import { ROM } from "./stores/ROM.js";
import { DataTypes } from "./resources/Constants.js";
import { Checksum } from "./classes/Checksum.js";
export { DmdImage } from "./classes/DmdImage.js";
export class WPCEdit {
    constructor() {
        Settings.init();
        FullFrameImageData.init();
        VariableSizedImageData.init();
    }
    static init() {
        if (WPCEdit.instance) {
            return this.instance;
        }
        this.instance = new WPCEdit();
        return this.instance;
    }
    static reloadData() {
        let status = { error: false, msg: '' };
        VariableSizedImageData.currentImageIndex = 0;
        VariableSizedImageData.currentTableIndex = 0;
        VariableSizedImageData.maxImageIndex = 0;
        VariableSizedImageData.maxTableIndex = 0;
        VariableSizedImageData.minImageIndex = 0;
        VariableSizedImageData.minTableIndex = 0;
        if (DataParser.initTableAddrs(DataTypes.FontData) != 0) {
            const msg = "Could not determine data table location in ROM image.";
            console.warn(msg);
            status.error = true;
            status.msg = msg;
        }
        FullFrameImageData.currentImageIndex = 0;
        if (DataParser.preAnalyzeVariableSizedImageTable() == -1) {
            const msg = "Error from DataParser.preAnalyzeVariableSizedImageTable()";
            console.warn(msg);
            status.error = true;
            status.msg = msg;
            return status;
        }
        VariableSizedImageData.currentTableIndex = VariableSizedImageData.minTableIndex;
        VariableSizedImageData.currentImageIndex = DataParser.getFirstImageIndex(VariableSizedImageData.currentTableIndex);
        if (VariableSizedImageData.currentImageIndex == -1) {
            const msg = "Error setting up first image index.";
            status.error = true;
            status.msg = msg;
            return status;
        }
        return status;
    }
    static setRom(data) {
        const result = ROM.setRom(data);
        let status = { error: false, msg: '' };
        if (!result.error) {
            const reload = this.reloadData();
            if (reload.error) {
                status.error = true;
                status.msg = reload.msg;
                console.warn(status.msg);
            }
        }
        else {
            status.error = true;
            status.msg = result.msg;
            console.warn(status.msg);
        }
        return status;
    }
    static get verbose() {
        return Settings.verboseMode;
    }
    static set verbose(state) {
        Settings.verboseMode = state;
    }
}
WPCEdit.fullFrameImage = FullFrameImage.init();
WPCEdit.variableSizedImage = VariableSizedImage.init();
WPCEdit.checksum = Checksum;
;
