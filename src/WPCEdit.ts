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
export type { BmpOptions, DmdImageData } from "./classes/DmdImage.js";
export { Rom } from "./classes/Rom.js";
export type { Font, FullFrames, RomChecksum } from "./classes/Rom.js";

const frameSize = WPC.DmdPageBytes;
const composed = (planes: Uint8Array[]) =>
    new DmdImage({ width: WPC.DmdCols, height: WPC.DmdRows, planes, encoding: 255, address: -1 });

export class WPCEdit {
    private static instance: WPCEdit;

    public static fullFrameImage = FullFrameImage.init();
    public static variableSizedImage = VariableSizedImage.init();
    public static checksum = Checksum;

    private constructor() {
        Settings.init();
    }

    public static init() {
        if(WPCEdit.instance) {
            return this.instance;
        }
        this.instance = new WPCEdit();
        return this.instance;
    }

    /** Reads a ROM file. Copies the data, and throws an Error if it isn't a WPC ROM. */
    public static load(data: Uint8Array): Rom {
        return Rom.load(data);
    }

    /**
     * Draws a font glyph or sprite into a 128 x 32 full frame at (x, y), on
     * top of the background frame if one is given. Parts outside the frame
     * are cut off. Returns a new image.
     */
    public static placeInFrame(glyph: DmdImage, x: number, y: number, background?: DmdImage): DmdImage {
        const planes = glyph.planes.map((plane, i) => {
            const frame = (background?.planes[i] ?? background?.planes[0])?.slice() ?? new Uint8Array(frameSize);
            return placeInFullFrame(plane, glyph.width, glyph.height, x, y, frame);
        });
        return composed(planes);
    }

    /**
     * Shows the full frame other on top of frame, the way the game does:
     * pixels masked in other come from frame, and other's xor bits flip
     * pixels of frame. Returns a new image.
     */
    public static mergePlanes(frame: DmdImage, other: DmdImage): DmdImage {
        const empty = new Uint8Array(frameSize);
        return composed([
            mergePlanes(frame.planes[0], other.planes[0], other.mask ?? empty, other.xor ?? empty, other.xorFlags ?? empty),
        ]);
    }

    private static reloadData() {
        let status = {error:false, msg:''}
        // resetting the values to start from scratch:
        legacy.ctx.vsData.currentImageIndex = 0;
        legacy.ctx.vsData.currentTableIndex = 0;
        legacy.ctx.vsData.maxImageIndex = 0;
        legacy.ctx.vsData.maxTableIndex = 0;
        legacy.ctx.vsData.minImageIndex = 0;
        legacy.ctx.vsData.minTableIndex = 0;

        if (legacy.ctx.parser.initTableAddrs(DataTypes.FontData) != 0) {
            const msg = "Could not determine data table location in ROM image."
            console.warn(msg);
            status.error = true;
            status.msg = msg;
          }
          legacy.ctx.ffData.currentImageIndex = 0;
      
                  if (legacy.ctx.parser.preAnalyzeVariableSizedImageTable() == -1) {
                      // PreAnalyzeVariableSizedImageTable() should have printed whatever error caused it to return == -1 value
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

    public static setRom(data: Uint8Array) {
        const result = legacy.ctx.rom.setRom(data);
        let status = {error:false,msg:''}

        if(!result.error) {
            const reload = this.reloadData();
            if(reload.error) {
                status.error = true;
                status.msg = reload.msg;
                console.warn(status.msg)
            }
        } else {
            status.error = true;
            status.msg = result.msg;
            console.warn(status.msg)
        }
        return status;
    }

    public static get verbose():boolean {
        return Settings.verboseMode;
    }

    public static set verbose(state:boolean) {
        Settings.verboseMode = state;
    }
};