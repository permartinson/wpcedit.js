export declare class RomData {
    private currentData;
    size: number;
    startPtr: number;
    endPtr: number;
    totalPages: number;
    basePageIndex: number;
    vSImageTableMap: number[][];
    byteAtAddr(addr: number): number;
    setRom(data: Uint8Array): {
        error: boolean;
        msg: string;
    };
    get data(): Uint8Array;
    set data(data: Uint8Array);
    get nonPagedBankAddr(): number;
}
