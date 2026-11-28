export type BmpOptions = {
    inverted?: boolean;
    plane?: number;
};
export type DmdImageData = {
    width: number;
    height: number;
    planes: Uint8Array[];
    mask?: Uint8Array | null;
    xor?: Uint8Array | null;
    xorFlags?: Uint8Array | null;
    encoding: number;
    address: number;
};
export declare class DmdImage {
    readonly width: number;
    readonly height: number;
    readonly planes: Uint8Array[];
    readonly mask: Uint8Array | null;
    readonly xor: Uint8Array | null;
    readonly xorFlags: Uint8Array | null;
    readonly encoding: number;
    readonly address: number;
    constructor(data: DmdImageData);
    get bytesPerRow(): number;
    pixel(x: number, y: number, plane?: number): number;
    toPixels(plane?: number): Uint8Array;
    toBmp(options?: BmpOptions): Uint8Array;
}
