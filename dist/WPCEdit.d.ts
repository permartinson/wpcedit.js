import { VariableSizedImage } from "./classes/VariableSizedImage.js";
import { FullFrameImage } from "./classes/FullFrameImage.js";
import { Checksum } from "./classes/Checksum.js";
import { Rom } from "./classes/Rom.js";
import { DmdImage } from "./classes/DmdImage.js";
export { DmdImage } from "./classes/DmdImage.js";
export type { BmpOptions, DmdImageData } from "./classes/DmdImage.js";
export { Rom } from "./classes/Rom.js";
export type { Font, FullFrames, RomChecksum } from "./classes/Rom.js";
export declare class WPCEdit {
    private static instance;
    static fullFrameImage: FullFrameImage;
    static variableSizedImage: VariableSizedImage;
    static checksum: typeof Checksum;
    private constructor();
    static init(): WPCEdit;
    static load(data: Uint8Array): Rom;
    static placeInFrame(glyph: DmdImage, x: number, y: number, background?: DmdImage): DmdImage;
    static mergePlanes(frame: DmdImage, other: DmdImage): DmdImage;
    private static reloadData;
    static setRom(data: Uint8Array): {
        error: boolean;
        msg: string;
    };
    static get verbose(): boolean;
    static set verbose(state: boolean);
}
