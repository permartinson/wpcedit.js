import { legacy } from "./stores/Legacy.js";
import { Settings } from "./stores/Settings.js";
import { VariableSizedImage } from "./classes/VariableSizedImage.js";
import { FullFrameImage } from "./classes/FullFrameImage.js";
import { DataTypes, WPC } from "./resources/Constants.js";
import { Checksum } from "./classes/Checksum.js";
import { Rom } from "./classes/Rom.js";
import { DmdImage } from "./classes/DmdImage.js";
import { mergePlanes, placeInFullFrame } from "./classes/Compose.js";
export { DmdImage } from "./classes/DmdImage.js";
export { Rom } from "./classes/Rom.js";
const frameSize = WPC.DmdPageBytes;
const composed = (planes) => new DmdImage({ width: WPC.DmdCols, height: WPC.DmdRows, planes, encoding: 255, address: -1 });
export class WPCEdit {
    constructor() {
        Settings.init();
    }
    static init() {
        if (WPCEdit.instance) {
            return this.instance;
        }
        this.instance = new WPCEdit();
        return this.instance;
    }
    static load(data) {
        return Rom.load(data);
    }
    static placeInFrame(glyph, x, y, background) {
        const planes = glyph.planes.map((plane, i) => {
            var _a, _b, _c;
            const frame = (_c = (_b = ((_a = background === null || background === void 0 ? void 0 : background.planes[i]) !== null && _a !== void 0 ? _a : background === null || background === void 0 ? void 0 : background.planes[0])) === null || _b === void 0 ? void 0 : _b.slice()) !== null && _c !== void 0 ? _c : new Uint8Array(frameSize);
            return placeInFullFrame(plane, glyph.width, glyph.height, x, y, frame);
        });
        return composed(planes);
    }
    static mergePlanes(frame, other) {
        var _a, _b, _c;
        const empty = new Uint8Array(frameSize);
        return composed([
            mergePlanes(frame.planes[0], other.planes[0], (_a = other.mask) !== null && _a !== void 0 ? _a : empty, (_b = other.xor) !== null && _b !== void 0 ? _b : empty, (_c = other.xorFlags) !== null && _c !== void 0 ? _c : empty),
        ]);
    }
    static reloadData() {
        let status = { error: false, msg: '' };
        legacy.ctx.vsData.currentImageIndex = 0;
        legacy.ctx.vsData.currentTableIndex = 0;
        legacy.ctx.vsData.maxImageIndex = 0;
        legacy.ctx.vsData.maxTableIndex = 0;
        legacy.ctx.vsData.minImageIndex = 0;
        legacy.ctx.vsData.minTableIndex = 0;
        if (legacy.ctx.parser.initTableAddrs(DataTypes.FontData) != 0) {
            const msg = "Could not determine data table location in ROM image.";
            console.warn(msg);
            status.error = true;
            status.msg = msg;
        }
        legacy.ctx.ffData.currentImageIndex = 0;
        if (legacy.ctx.parser.preAnalyzeVariableSizedImageTable() == -1) {
            const msg = "Error from legacy.ctx.parser.preAnalyzeVariableSizedImageTable()";
            console.warn(msg);
            status.error = true;
            status.msg = msg;
            return status;
        }
        legacy.ctx.vsData.currentTableIndex = legacy.ctx.vsData.minTableIndex;
        legacy.ctx.vsData.currentImageIndex = legacy.ctx.parser.getFirstImageIndex(legacy.ctx.vsData.currentTableIndex);
        if (legacy.ctx.vsData.currentImageIndex == -1) {
            const msg = "Error setting up first image index.";
            status.error = true;
            status.msg = msg;
            return status;
        }
        return status;
    }
    static setRom(data) {
        const result = legacy.ctx.rom.setRom(data);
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
