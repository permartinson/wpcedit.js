import { WPC } from "../resources/Constants.js";
import { logStr } from "../resources/Helpers.js";

/** The ROM image and its layout, like CommonData in the original WPC Edit. */
export class RomData {
    private currentData: Uint8Array = new Uint8Array(0);
    public size: number = 0;
    public startPtr: number = 0;
    public endPtr: number = 0;
    public totalPages: number = 0; // includes non-banked, conceptual pages (2 pages nonbanked)
    public basePageIndex: number = 0;
    public vSImageTableMap: number[][] = [[0]]; // a map of all variable sized image tables, and images

    public byteAtAddr(addr:number) {
        if (addr > this.size) {
          logStr("ERROR: Address is out of range!");
        }
        return this.currentData[addr] & 0xFF;
    }

    public setRom(data: Uint8Array) {
        const length = data.length;
        const status = {error:false,msg:''}
        if (length != 0x40000 && length != 0x80000 && length != 0x100000) {
            const msg = "The file doesn't appear to be a WPC rom image.";
            logStr(msg);
            status.error = true;
            status.msg = msg;
            return status;
        }
        this.size = length;
        this.endPtr = length;
        this.currentData = data;
        this.totalPages = Math.floor( (length + (WPC.PageLength - 1)) / WPC.PageLength );
        this.startPtr = 0;
        this.endPtr = this.size - 1;
        this.basePageIndex = this.byteAtAddr(this.startPtr) & 0xff;
        this.vSImageTableMap = [[0]];
        return status;
    }

    public get data():Uint8Array {
        return this.currentData;
    }

    public set data(data: Uint8Array) {
        this.setRom(data);
    }

    public get nonPagedBankAddr() {
        return this.size -  WPC.BaseCodeAddrNonpagedRom;
    }
};
