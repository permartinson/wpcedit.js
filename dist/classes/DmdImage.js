export class DmdImage {
    constructor(data) {
        var _a, _b, _c;
        this.width = data.width;
        this.height = data.height;
        this.planes = data.planes;
        this.mask = (_a = data.mask) !== null && _a !== void 0 ? _a : null;
        this.xor = (_b = data.xor) !== null && _b !== void 0 ? _b : null;
        this.xorFlags = (_c = data.xorFlags) !== null && _c !== void 0 ? _c : null;
        this.encoding = data.encoding;
        this.address = data.address;
    }
    get bytesPerRow() {
        return Math.ceil(this.width / 8);
    }
    pixel(x, y, plane = 0) {
        const data = this.planes[plane];
        return (data[y * this.bytesPerRow + (x >> 3)] >> (x & 7)) & 1;
    }
    toPixels(plane = 0) {
        const pixels = new Uint8Array(this.width * this.height);
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                pixels[y * this.width + x] = this.pixel(x, y, plane);
            }
        }
        return pixels;
    }
    toBmp(options = {}) {
        var _a;
        const plane = (_a = options.plane) !== null && _a !== void 0 ? _a : 0;
        const lit = options.inverted ? 0 : 1;
        const rowBytes = Math.ceil(this.width / 32) * 4;
        const headerSize = 14 + 40 + 2 * 4;
        const pixelBytes = rowBytes * this.height;
        const file = new Uint8Array(headerSize + pixelBytes);
        const view = new DataView(file.buffer);
        file[0] = 0x42;
        file[1] = 0x4d;
        view.setUint32(2, file.length, true);
        view.setUint32(10, headerSize, true);
        view.setUint32(14, 40, true);
        view.setInt32(18, this.width, true);
        view.setInt32(22, this.height, true);
        view.setUint16(26, 1, true);
        view.setUint16(28, 1, true);
        view.setUint32(30, 0, true);
        view.setUint32(34, pixelBytes, true);
        view.setUint32(38, 2835, true);
        view.setUint32(42, 2835, true);
        view.setUint32(54, 0x000000, true);
        view.setUint32(58, 0xffffff, true);
        for (let y = 0; y < this.height; y++) {
            const rowStart = headerSize + (this.height - 1 - y) * rowBytes;
            for (let x = 0; x < this.width; x++) {
                if (this.pixel(x, y, plane) == lit) {
                    file[rowStart + (x >> 3)] |= 0x80 >> (x & 7);
                }
            }
        }
        return file;
    }
}
