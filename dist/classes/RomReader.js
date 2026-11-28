export class RomReader {
    constructor(rom, pos) {
        this.rom = rom;
        this.pos = pos;
    }
    peek(offset = 0) {
        return this.rom.byteAtAddr(this.pos + offset);
    }
    u8() {
        const value = this.rom.byteAtAddr(this.pos);
        this.pos++;
        return value;
    }
    skip(count = 1) {
        this.pos += count;
    }
    get atEnd() {
        return this.pos >= this.rom.endPtr;
    }
}
