import { legacy } from "./stores/Legacy.js";
import { Settings } from "./stores/Settings.js";
import { VariableSizedImage } from "./classes/VariableSizedImage.js";
import { FullFrameImage } from "./classes/FullFrameImage.js";
import { DataTypes } from "./resources/Constants.js";
import { Checksum } from "./classes/Checksum.js";

export { DmdImage } from "./classes/DmdImage.js";
export type { BmpOptions, DmdImageData } from "./classes/DmdImage.js";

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