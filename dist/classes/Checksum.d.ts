import type { RomData } from "../stores/ROM.js";
export declare class ChecksumCalc {
    private readonly rom;
    constructor(rom: RomData);
    private word;
    get stored(): number;
    get delta(): number;
    get calculated(): number;
    get isValid(): boolean;
    private static byteSumOf16bitVal;
    disable(): number;
    update(version: number, force?: boolean): number;
}
export declare class Checksum {
    private static get current();
    static get stored(): number;
    static get calculated(): number;
    static get delta(): number;
    static get isValid(): boolean;
    static disable(): {
        data: Uint8Array;
        status: number;
    };
    static update(version: number, force?: boolean): {
        data: Uint8Array;
        status: number;
    };
}
