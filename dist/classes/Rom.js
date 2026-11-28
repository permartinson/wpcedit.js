import { RomContext } from "./RomContext.js";
import { ChecksumCalc } from "./Checksum.js";
import { DmdImage } from "./DmdImage.js";
import { DataTypes, PlaneStatuses } from "../resources/Constants.js";
export class FullFrames {
    constructor(ctx) {
        this.ctx = ctx;
        this._count = -1;
    }
    get count() {
        if (this._count < 0) {
            let index = 200;
            let invalid = 0;
            while (invalid < 3 && index < 2000) {
                this.ctx.decoder.decodeFullFrameGraphic(index);
                const type = this.ctx.ffData.planes.plane0.encoding;
                if (type > 11 && type != 255) {
                    invalid++;
                }
                index++;
            }
            this._count = index;
        }
        return this._count;
    }
    get(index) {
        this.ctx.decoder.decodeFullFrameGraphic(index);
        const plane = this.ctx.ffData.planes.plane0;
        if (plane.status != PlaneStatuses.Valid) {
            return null;
        }
        return new DmdImage({
            width: 128,
            height: 32,
            planes: [plane.data.slice()],
            mask: plane.skipped.slice(),
            xor: plane.xorBits.slice(),
            xorFlags: plane.xorFlags.slice(),
            encoding: plane.encoding,
            address: plane.address,
        });
    }
    reset() {
        this._count = -1;
    }
    *[Symbol.iterator]() {
        for (let i = 0; i < this.count; i++) {
            yield this.get(i);
        }
    }
}
export class Font {
    constructor(ctx, index, indices, address) {
        this.ctx = ctx;
        this.index = index;
        this.indices = indices;
        this.address = address;
    }
    glyph(index) {
        if (!this.indices.includes(index)) {
            return null;
        }
        const vs = this.ctx.vsData;
        vs.currentTableIndex = this.index;
        vs.currentImageIndex = index;
        vs.currentImageXShift = 0;
        vs.currentImageYShift = 0;
        this.ctx.decoder.decodeVariableSizedImageData();
        const { plane0, plane1 } = vs.planes;
        if (plane0.status != PlaneStatuses.Valid) {
            return null;
        }
        const planes = [plane0.data.slice()];
        if (plane1.status == PlaneStatuses.Valid) {
            planes.push(plane1.data.slice());
        }
        return new DmdImage({
            width: vs.currentImageXSize,
            height: vs.currentImageYSize,
            planes,
            mask: plane0.skipped.slice(),
            xor: plane0.xorBits.slice(),
            xorFlags: plane0.xorFlags.slice(),
            encoding: plane0.encoding,
            address: vs.address,
        });
    }
    *[Symbol.iterator]() {
        for (const index of this.indices) {
            yield [index, this.glyph(index)];
        }
    }
}
export class RomChecksum {
    constructor(owner, sum) {
        this.owner = owner;
        this.sum = sum;
    }
    get stored() {
        return this.sum.stored;
    }
    get calculated() {
        return this.sum.calculated;
    }
    get delta() {
        return this.sum.delta;
    }
    get isValid() {
        return this.sum.isValid;
    }
    update(version, force = false) {
        return this.owner.changed(this.sum.update(version, force));
    }
    disable() {
        return this.owner.changed(this.sum.disable());
    }
}
export class Rom {
    constructor(data) {
        this.ctx = new RomContext();
        this._isModified = false;
        this.fullFrames = new FullFrames(this.ctx);
        this.checksum = new RomChecksum(this, new ChecksumCalc(this.ctx.rom));
        this._fonts = [];
        this.original = data.slice();
        this.reload(data.slice());
    }
    static load(data) {
        return new Rom(data);
    }
    get size() {
        return this.ctx.rom.size;
    }
    get fonts() {
        return this._fonts;
    }
    get isModified() {
        return this._isModified;
    }
    toBytes() {
        return this.ctx.rom.data.slice();
    }
    revert() {
        this.reload(this.original.slice());
        this._isModified = false;
    }
    changed(status) {
        if (status == 1) {
            this._isModified = true;
            this.reload(this.ctx.rom.data);
        }
        return status;
    }
    reload(data) {
        const { rom, parser, vsData } = this.ctx;
        const result = rom.setRom(data);
        if (result.error) {
            throw new Error(result.msg);
        }
        vsData.maxTableIndex = 0;
        vsData.maxImageIndex = 0;
        if (parser.initTableAddrs(DataTypes.FontData) != 0) {
            throw new Error("Could not determine data table location in ROM image.");
        }
        if (parser.preAnalyzeVariableSizedImageTable() == -1) {
            throw new Error("Could not read the font tables in the ROM image.");
        }
        this._fonts = rom.vSImageTableMap.map((indices, index) => { var _a; return new Font(this.ctx, index, [...indices], (_a = parser.getROMAddressOfVariableSizedImageTable(index)) !== null && _a !== void 0 ? _a : -1); });
        this.fullFrames.reset();
    }
}
