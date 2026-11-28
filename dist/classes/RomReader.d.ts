import type { RomData } from "../stores/ROM.js";
export declare class RomReader {
    private readonly rom;
    pos: number;
    constructor(rom: RomData, pos: number);
    peek(offset?: number): number;
    u8(): number;
    skip(count?: number): void;
    get atEnd(): boolean;
}
