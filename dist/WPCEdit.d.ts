import { Rom } from "./classes/Rom.js";
import { DmdImage } from "./classes/DmdImage.js";
export { DmdImage } from "./classes/DmdImage.js";
export type { BmpOptions, DmdImageData } from "./classes/DmdImage.js";
export { Rom } from "./classes/Rom.js";
export type { Font, FullFrames, RomChecksum } from "./classes/Rom.js";
export declare class WPCEdit {
    private constructor();
    static load(data: Uint8Array): Rom;
    static placeInFrame(glyph: DmdImage, x: number, y: number, background?: DmdImage): DmdImage;
    static mergePlanes(frame: DmdImage, other: DmdImage): DmdImage;
    static get verbose(): boolean;
    static set verbose(state: boolean);
}
