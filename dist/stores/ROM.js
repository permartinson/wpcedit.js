import { WPC } from "../resources/Constants.js";
import { logStr } from "../resources/Helpers.js";
export class RomData {
    constructor() {
        this.currentData = new Uint8Array(0);
        this.size = 0;
        this.startPtr = 0;
        this.endPtr = 0;
        this.totalPages = 0;
        this.basePageIndex = 0;
        this.vSImageTableMap = [[0]];
    }
    byteAtAddr(addr) {
        if (addr > this.size) {
            logStr("ERROR: Address is out of range!");
        }
        return this.currentData[addr] & 0xFF;
    }
    setRom(data) {
        const length = data.length;
        const status = { error: false, msg: '' };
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
        this.totalPages = Math.floor((length + (WPC.PageLength - 1)) / WPC.PageLength);
        this.startPtr = 0;
        this.endPtr = this.size - 1;
        this.basePageIndex = this.byteAtAddr(this.startPtr) & 0xff;
        this.vSImageTableMap = [[0]];
        return status;
    }
    get data() {
        return this.currentData;
    }
    set data(data) {
        this.setRom(data);
    }
    get nonPagedBankAddr() {
        return this.size - WPC.BaseCodeAddrNonpagedRom;
    }
}
;
