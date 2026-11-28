import { Settings } from "./stores/Settings.js";
import { Rom } from "./classes/Rom.js";
import { DmdImage } from "./classes/DmdImage.js";
import { mergePlanes, placeInFullFrame } from "./classes/Compose.js";
import { WPC } from "./resources/Constants.js";
export { DmdImage } from "./classes/DmdImage.js";
export { Rom } from "./classes/Rom.js";
const frameSize = WPC.DmdPageBytes;
const composed = (planes) => new DmdImage({ width: WPC.DmdCols, height: WPC.DmdRows, planes, encoding: 255, address: -1 });
export class WPCEdit {
    constructor() { }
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
    static get verbose() {
        return Settings.verboseMode;
    }
    static set verbose(state) {
        Settings.verboseMode = state;
    }
}
