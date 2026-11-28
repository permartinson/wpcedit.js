import { RomContext } from "./RomContext.js";
import { ChecksumCalc } from "./Checksum.js";
import { DmdImage } from "./DmdImage.js";
export declare class FullFrames {
    private readonly ctx;
    private _count;
    constructor(ctx: RomContext);
    get count(): number;
    get(index: number): DmdImage | null;
    reset(): void;
    [Symbol.iterator](): IterableIterator<DmdImage | null>;
}
export declare class Font {
    private readonly ctx;
    readonly index: number;
    readonly indices: readonly number[];
    readonly address: number;
    constructor(ctx: RomContext, index: number, indices: readonly number[], address: number);
    glyph(index: number): DmdImage | null;
    [Symbol.iterator](): IterableIterator<[number, DmdImage | null]>;
}
export declare class RomChecksum {
    private readonly owner;
    private readonly sum;
    constructor(owner: Rom, sum: ChecksumCalc);
    get stored(): number;
    get calculated(): number;
    get delta(): number;
    get isValid(): boolean;
    update(version: number, force?: boolean): number;
    disable(): number;
}
export declare class Rom {
    private readonly ctx;
    private readonly original;
    private _isModified;
    readonly fullFrames: FullFrames;
    readonly checksum: RomChecksum;
    private _fonts;
    private constructor();
    static load(data: Uint8Array): Rom;
    get context(): RomContext;
    get size(): number;
    get fonts(): readonly Font[];
    get isModified(): boolean;
    toBytes(): Uint8Array;
    revert(): void;
    changed(status: number): number;
    private reload;
}
