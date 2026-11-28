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
