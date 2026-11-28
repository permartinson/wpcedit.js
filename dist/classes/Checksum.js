import { legacy } from "../stores/Legacy.js";
import { toHex, logStr } from "../resources/Helpers.js";
import { WPC } from "../resources/Constants.js";
export class ChecksumCalc {
    constructor(rom) {
        this.rom = rom;
    }
    word(offset) {
        const addr = this.rom.nonPagedBankAddr + offset;
        return this.rom.byteAtAddr(addr) * 256 + this.rom.byteAtAddr(addr + 1);
    }
    get stored() {
        return this.word(WPC.ChecksumOffset);
    }
    get delta() {
        return this.word(WPC.DeltaOffset);
    }
    get calculated() {
        const data = this.rom.data;
        let checksum = 0;
        for (let i = 0; i < this.rom.size; i++) {
            checksum += data[i];
        }
        return checksum % 65536;
    }
    get isValid() {
        return this.calculated == this.stored;
    }
    static byteSumOf16bitVal(value) {
        value &= 0xffff;
        return ((value >> 8) & 0xff) + (value & 0xff);
    }
    disable() {
        if (this.delta == 0x00ff) {
            return 0;
        }
        this.rom.data.set([0x00, 0xff], this.rom.nonPagedBankAddr + WPC.DeltaOffset);
        logStr("ROM modified to disable checksum.");
        return 1;
    }
    update(version, force = false) {
        version = parseInt(version.toString(), 16);
        const romData = this.rom.data;
        const stored = this.stored;
        const calculated = this.calculated;
        const clearedChecksum = calculated -
            ChecksumCalc.byteSumOf16bitVal(this.delta) -
            ChecksumCalc.byteSumOf16bitVal(stored);
        if (stored == calculated && version == (stored & 0xff) && !force) {
            logStr("The checksum of the ROM is correct, no need to update");
            return 0;
        }
        logStr("Trying to figure out a new checksum and delta");
        for (let delta = this.delta; delta < 0xffff; delta++) {
            if (delta == 0x00ff) {
                delta = 0x2345;
            }
            for (let highByte = 0; highByte < 0xff; highByte++) {
                const checksum = (highByte << 8) + version;
                if (clearedChecksum + ChecksumCalc.byteSumOf16bitVal(delta) + highByte + version == checksum) {
                    romData.set([(delta >> 8) & 0xff, delta & 0xff], this.rom.nonPagedBankAddr + WPC.DeltaOffset);
                    romData.set([(checksum >> 8) & 0xff, checksum & 0xff], this.rom.nonPagedBankAddr + WPC.ChecksumOffset);
                    logStr(`New checksum is ${toHex(checksum)} and delta is ${toHex(delta)}`);
                    return 1;
                }
            }
        }
        logStr(`Error: Could not figure out a new checksum`);
        return -1;
    }
}
export class Checksum {
    static get current() {
        return new ChecksumCalc(legacy.ctx.rom);
    }
    static get stored() {
        return this.current.stored;
    }
    static get calculated() {
        return this.current.calculated;
    }
    static get delta() {
        return this.current.delta;
    }
    static get isValid() {
        return this.current.isValid;
    }
    static disable() {
        const status = this.current.disable();
        return { data: legacy.ctx.rom.data, status };
    }
    static update(version, force = false) {
        const status = this.current.update(version, force);
        return { data: legacy.ctx.rom.data, status };
    }
}
