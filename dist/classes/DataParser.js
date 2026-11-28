import { HitTypes, DataTypes, WPC } from "../resources/Constants.js";
import { toHex, logStr } from "../resources/Helpers.js";
function isNonpagedAddr(addr) {
    return (addr >= WPC.BaseCodeAddrNonpagedRom &&
        addr < WPC.BaseCodeAddrNonpagedRom + WPC.NonpagedLength);
}
function isPagedAddr(addr) {
    return (addr >= WPC.BaseCodeAddrPagedRom &&
        addr < WPC.BaseCodeAddrPagedRom + WPC.PageLength);
}
export class DataParser {
    constructor(ctx) {
        this.rom = ctx.rom;
        this.vsData = ctx.vsData;
        this.ffData = ctx.ffData;
    }
    wordAt(pos) {
        return (((this.rom.byteAtAddr(pos) & 0xff) << 8) | (this.rom.byteAtAddr(pos + 1) & 0xff)) & 0xffff;
    }
    initTableAddrs(dataType) {
        let ptr = 0;
        logStr(`Searching ROM for Master Animation Table Address`);
        for (let page = 0; page < this.rom.totalPages; page++) {
            for (let pageByteIdx = 0; pageByteIdx < WPC.PageLength; pageByteIdx++) {
                if ((this.rom.byteAtAddr(ptr++) & 0xff) != 0xbe) {
                    continue;
                }
                if (pageByteIdx >= WPC.PageLength - 16) {
                    continue;
                }
                if (!((this.rom.byteAtAddr(ptr + 2) & 0xff) == 0x3a &&
                    (this.rom.byteAtAddr(ptr + 3) & 0xff) == 0x58 &&
                    (this.rom.byteAtAddr(ptr + 4) & 0xff) == 0x3a &&
                    (this.rom.byteAtAddr(ptr + 5) & 0xff) == 0xd6 &&
                    (this.rom.byteAtAddr(ptr + 7) & 0xff) == 0x34 &&
                    (this.rom.byteAtAddr(ptr + 8) & 0xff) == 0x04 &&
                    ((this.rom.byteAtAddr(ptr + 9) & 0xff) == 0xf6 ||
                        (this.rom.byteAtAddr(ptr + 9) & 0xff) == 0xbd) &&
                    ((this.rom.byteAtAddr(ptr + 12) & 0xff) == 0xbd ||
                        (this.rom.byteAtAddr(ptr + 12) & 0xff) == 0xf6))) {
                    continue;
                }
                let hitTablePtr = ptr;
                let hitPagePtr = ptr + 2;
                let romAddr = this.getROMAddressFromAddrOf3ByteWPCAddrPage(hitTablePtr);
                if (romAddr === null) {
                    logStr(`Error from getROMAddressFromAddrOf3ByteWPCAddrPage(), Passed it WPC Font Table Pointer opcode: ${toHex(this.rom.byteAtAddr(hitTablePtr))} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`);
                    return -1;
                }
                logStr(`Address in ROM of Font Table Pointer ${toHex(romAddr)}`);
                if (dataType == DataTypes.FontData) {
                    const fontTable = this.processHitType(HitTypes.AddrAddr, hitTablePtr, hitPagePtr, ptr);
                    this.vsData.tableAddress = fontTable !== null && fontTable !== void 0 ? fontTable : -1;
                    if (fontTable === null) {
                        logStr(`Error from ProcessHitType while trying to process Font Table Pointer opcode: ${toHex(this.rom.byteAtAddr(hitTablePtr))} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`);
                        continue;
                    }
                    logStr(`Found Address in ROM of Font Table ${toHex(this.vsData.tableAddress)}`);
                }
                romAddr = this.skipPointer(romAddr);
                logStr(`Address in ROM of Graphics Table Pointer ${toHex(romAddr)}`);
                hitTablePtr = romAddr;
                hitPagePtr = romAddr + 2;
                const graphicsTable = this.processHitType(HitTypes.Addr, hitTablePtr, hitPagePtr, ptr);
                this.ffData.tableAddress = graphicsTable !== null && graphicsTable !== void 0 ? graphicsTable : -1;
                if (graphicsTable === null) {
                    logStr(`Error from processHitType while trying to process Graphic Table Pointer: ${toHex(this.rom.byteAtAddr(hitTablePtr))} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`);
                    if (dataType == DataTypes.FontData) {
                        return 0;
                    }
                    return -1;
                }
                logStr(`Found Address in ROM of Graphics Table ${toHex(this.ffData.tableAddress)}`);
                if (dataType != DataTypes.AniData) {
                    return 0;
                }
                romAddr = this.skipPointer(romAddr);
                logStr(`Address in ROM of Animation Table Pointer ${toHex(romAddr)}`);
                hitTablePtr = romAddr;
                hitPagePtr = romAddr + 2;
                const animationTable = this.processHitType(HitTypes.Addr, hitTablePtr, hitPagePtr, ptr);
                this.vsData.tableAddress = animationTable !== null && animationTable !== void 0 ? animationTable : -1;
                if (animationTable === null) {
                    logStr(`Error from processHitType while trying to process Animation Table Pointer: ${toHex(this.rom.byteAtAddr(hitTablePtr))} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`);
                    return -1;
                }
                logStr(`Found Address in ROM of Animation Table ${toHex(this.vsData.tableAddress)}`);
                this.rom.startPtr = ptr;
                return 0;
            }
        }
    }
    skipPointer(pos) {
        const wpcAddr = this.wordAt(pos);
        if (isNonpagedAddr(wpcAddr) &&
            (this.rom.byteAtAddr(pos + 2) & 0xff) != WPC.NonpagedBankIndicator) {
            return pos + 2;
        }
        return pos + 3;
    }
    getFirstImageIndex(tableIndex) {
        const imageIndex = this.getNextImageIndex(0, tableIndex);
        if (imageIndex == -1) {
            return -1;
        }
        this.vsData.currentImageIndex = imageIndex;
        return imageIndex;
    }
    getNextImageIndex(imageIndex, tableIndex) {
        if (!this.isValidTableIndex(tableIndex)) {
            return -1;
        }
        const addr = this.getROMAddressOfVariableSizedImageTable(tableIndex);
        if (addr === null) {
            return -1;
        }
        let ptr = addr;
        while ((this.rom.byteAtAddr(ptr) & 0xff) != 0x00) {
            const imageIndexMin = this.rom.byteAtAddr(ptr++) & 0xff;
            const imageIndexMax = this.rom.byteAtAddr(ptr++) & 0xff;
            if (imageIndexMin > imageIndexMax) {
                return -1;
            }
            if ((imageIndex & 0xff) < (imageIndexMin & 0xff)) {
                return imageIndexMin;
            }
            if ((imageIndex & 0xff) < (imageIndexMax & 0xff)) {
                return imageIndex + 1;
            }
        }
        return -1;
    }
    getLastImageIndex(imageIndex, tableIndex) {
        const indices = [];
        let next = this.getNextImageIndex(0, tableIndex);
        while (next != -1) {
            imageIndex = next;
            indices.push(next);
            next = this.getNextImageIndex(next, tableIndex);
        }
        return { last: imageIndex, indices };
    }
    getPrevImageIndex(imageIndex, tableIndex) {
        if (!this.isValidTableIndex(tableIndex)) {
            return -1;
        }
        if (imageIndex == null) {
            return -1;
        }
        const addr = this.getROMAddressOfVariableSizedImageTable(tableIndex);
        if (addr === null) {
            return -1;
        }
        let ptr = addr;
        let windUp = 0;
        while ((this.rom.byteAtAddr(ptr) & 0xff) != 0x00) {
            ptr += 2;
            windUp++;
        }
        while (windUp != 0) {
            ptr -= 2;
            windUp--;
            const imageIndexMin = this.rom.byteAtAddr(ptr) & 0xff;
            const imageIndexMax = this.rom.byteAtAddr(ptr + 1) & 0xff;
            if (imageIndexMin > imageIndexMax) {
                return -1;
            }
            if ((imageIndex & 0xff) > (imageIndexMax & 0xff)) {
                return imageIndexMax;
            }
            if ((imageIndex & 0xff) > (imageIndexMin & 0xff)) {
                return imageIndex - 1;
            }
        }
        return -1;
    }
    isValidTableIndex(tableIndex) {
        if (!this.vsData.tableAddress) {
            return false;
        }
        if (this.vsData.tableAddress >= this.rom.size) {
            return false;
        }
        if (tableIndex < this.vsData.minTableIndex ||
            tableIndex > this.vsData.maxTableIndex) {
            return false;
        }
        return true;
    }
    getROMAddressOfVariableSizedImageTable(tableIndex) {
        const pointer = this.extractWPCAddrAndPageOfImageTable(tableIndex);
        if (pointer === null) {
            return null;
        }
        return this.getROMAddressFromWPCAddrAndPage(pointer.addr, pointer.page);
    }
    extractWPCAddrAndPageOfImageTable(tableIndex) {
        if (!this.isValidTableIndex(tableIndex)) {
            return null;
        }
        let romAddr = this.getAddrToWPCAddressOfVariableSizedImageTable(tableIndex);
        if (romAddr === null) {
            return null;
        }
        let addr = this.wordAt(romAddr);
        const page = this.rom.byteAtAddr(romAddr + 2) & 0xff;
        {
            romAddr = this.getROMAddressFromWPCAddrAndPage(addr, page);
            if (romAddr === null) {
                return null;
            }
            const tempAddr = this.wordAt(romAddr);
            const tempPage = this.rom.byteAtAddr(romAddr + 2) & 0xff;
            logStr(`Testing Tempaddr ${toHex(tempAddr)} and Page ${toHex(tempPage)}`);
            if (isPagedAddr(tempAddr)) {
                addr = tempAddr;
            }
            logStr(`extractWPCAddrAndPageOfImageTable() FIXUP, Addr fixed to ${toHex(addr)},${toHex(page)}`);
        }
        return { addr, page };
    }
    getROMAddressFromWPCAddrAndPage(addr, page) {
        let romAddr;
        if (isNonpagedAddr(addr)) {
            if (page != WPC.NonpagedBankIndicator) {
                logStr(`getROMAddressFromWPCAddrAndPage() Non-banked WPC addr ${addr} followed by page byte ${page}, normal when reading from opcode or some ROMs with 2-byte table addr entries. Forcing page to ${WPC.NonpagedBankIndicator}`);
                page = WPC.NonpagedBankIndicator;
            }
        }
        if (page == WPC.NonpagedBankIndicator && isNonpagedAddr(addr)) {
            romAddr =
                (this.rom.totalPages - 2) * WPC.PageLength +
                    (addr - WPC.BaseCodeAddrNonpagedRom);
        }
        else if (page >= this.rom.basePageIndex &&
            page < this.rom.basePageIndex + this.rom.totalPages - 2 &&
            addr >= WPC.BaseCodeAddrPagedRom &&
            addr < WPC.BaseCodeAddrNonpagedRom) {
            romAddr =
                (page - this.rom.basePageIndex) * WPC.PageLength +
                    (addr - WPC.BaseCodeAddrPagedRom);
        }
        else {
            logStr(`Invalid WPC Addr and Page, ${toHex(addr)},${toHex(page)}, BasePage ${toHex(this.rom.basePageIndex)}, TotalPages ${this.rom.totalPages}`);
            return null;
        }
        if (romAddr >= this.rom.size) {
            logStr(`Unexpected: Calculated addr in ROM ${romAddr} is greater than determined ROM size ${this.rom.size}`);
            return null;
        }
        return romAddr;
    }
    getAddrToWPCAddressOfVariableSizedImageTable(tableIndex) {
        if (!this.isValidTableIndex(tableIndex)) {
            return null;
        }
        const romAddr = this.vsData.tableAddress + 3 * tableIndex;
        if (romAddr >= this.rom.size) {
            return null;
        }
        return romAddr;
    }
    getROMAddressFromAddrOf3ByteWPCAddrPage(src) {
        const pointer = this.extractWPCAddrAndPageFromBuffer(src);
        if (pointer === null) {
            logStr(`Error from ExtractWPCAddrAndPageFromBuffer(), Passed it ptr to: ${this.rom.byteAtAddr(src) & 0xff} ${this.rom.byteAtAddr(src + 1) & 0xff} ${this.rom.byteAtAddr(src + 2) & 0xff}`);
            return null;
        }
        return this.getROMAddressFromWPCPointer(pointer);
    }
    getROMAddressFrom3ByteWPCAddrPage(addrHigh, addrLow, page) {
        const pointer = this.validateWPCPointer((((addrHigh & 0xff) << 8) | (addrLow & 0xff)) & 0xffff, page & 0xff);
        if (pointer === null) {
            logStr(`Error from validateWPCPointer(), 3-byte WPC Addr ${toHex(addrHigh & 0xff)} ${toHex(addrLow & 0xff)} ${toHex(page & 0xff)}`);
            return null;
        }
        return this.getROMAddressFromWPCPointer(pointer);
    }
    getROMAddressFromWPCPointer(pointer) {
        logStr(`getROMAddressFromAddrOf3ByteWPCAddrPage() WPC TableAddress ${toHex(pointer.addr)},${toHex(pointer.page)}`);
        const romAddr = this.getROMAddressFromWPCAddrAndPage(pointer.addr, pointer.page);
        if (romAddr === null) {
            logStr(`Error from getROMAddressFromWPCAddrAndPage(), Passed it WPC Addr ${pointer.addr},${pointer.page}`);
            return null;
        }
        logStr(`getROMAddressFromAddrOf3ByteWPCAddrPage() ROM TableAddress ${toHex(romAddr)}`);
        return romAddr;
    }
    getROMAddressOfVariableSizedImageIndex(tableIndex, imageIndex) {
        let addr = this.getROMAddressOfVariableSizedImageTable(tableIndex);
        if (addr === null) {
            return null;
        }
        if (addr >= this.rom.size) {
            return null;
        }
        let ptr = addr;
        let imageNum = 0;
        let imageFound = false;
        while ((this.rom.byteAtAddr(ptr) & 0xff) != 0x00) {
            let imageIndexMin = this.rom.byteAtAddr(ptr++) & 0xff;
            const imageIndexMax = this.rom.byteAtAddr(ptr++) & 0xff;
            if (imageIndexMin > imageIndexMax) {
                return null;
            }
            if (!imageFound) {
                while (imageIndexMin <= imageIndexMax) {
                    if (imageIndex <= imageIndexMin) {
                        logStr(`getROMAddressOfVariableSizedImageIndex() ImageFound, ImageNum ${imageNum}, ImageIndexMin ${imageIndexMin}, ImageIndexMax ${imageIndexMax}`);
                        imageFound = true;
                        break;
                    }
                    imageNum++;
                    imageIndexMin++;
                }
            }
        }
        ptr++;
        const tableHeight = this.rom.byteAtAddr(ptr++);
        const tableSpacing = this.rom.byteAtAddr(ptr++);
        ptr += imageNum * 2;
        addr = this.wordAt(ptr);
        const pointer = this.extractWPCAddrAndPageOfImageTable(tableIndex);
        if (pointer === null) {
            return null;
        }
        const romAddr = this.getROMAddressFromWPCAddrAndPage(addr, pointer.page);
        if (romAddr === null) {
            return null;
        }
        logStr(`getROMAddressOfVariableSizedImageIndex() TableHeight ${tableHeight}, TableSpacing ${tableSpacing} ImageIndex ${imageIndex} at ${romAddr}`);
        return romAddr;
    }
    extractWPCAddrAndPageFromBuffer(src) {
        return this.validateWPCPointer(this.wordAt(src), this.rom.byteAtAddr(src + 2) & 0xff);
    }
    validateWPCPointer(addr, page) {
        if (isNonpagedAddr(addr)) {
            if (page != WPC.NonpagedBankIndicator) {
                logStr(`extractWPCAddrAndPageFromBuffer() Non-banked WPC addr ${toHex(addr)} followed by page byte ${toHex(page)}, normal when reading from opcode or some ROMs with 2-byte table addr entries. Forcing page to ${WPC.NonpagedBankIndicator}`);
                page = WPC.NonpagedBankIndicator;
            }
        }
        if (!isPagedAddr(addr) && !isNonpagedAddr(addr)) {
            logStr(`Expected a WPC Addr, but read ${toHex(addr)}`);
            return null;
        }
        if (!((page >= this.rom.basePageIndex &&
            page < this.rom.basePageIndex + this.rom.totalPages) ||
            page == WPC.NonpagedBankIndicator)) {
            logStr(`Expected a WPC Page Number, but read ${page}, Base is ${this.rom.basePageIndex}, Total Pages ${this.rom.totalPages}`);
            return null;
        }
        return { addr, page };
    }
    processHitType(hitType, hitTablePtr, hitPagePtr, ptr) {
        switch (hitType) {
            case HitTypes.AddrAddrAddr: {
                logStr(`Potential Match. HitType ${toHex(this.rom.byteAtAddr(ptr - 1) & 0xff)}, HitBytes ${toHex(this.rom.byteAtAddr(hitTablePtr) & 0xff)} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1) & 0xff)}`);
                const addr = this.getROMAddressFromAddrOf3ByteWPCAddrPage(hitTablePtr);
                if (addr === null) {
                    logStr(`Error from getROMAddressFromAddrOf3ByteWPCAddrPage(), Passed it WPC Ptr to ${toHex(this.rom.byteAtAddr(hitTablePtr))} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`);
                    return null;
                }
                logStr(`HitTypes.AddrAddrAddr derived ROM TableAddressAddress ${addr}, going to HitTypes.AddrAddr`);
                hitTablePtr = addr;
            }
            case HitTypes.AddrAddr: {
                logStr(`Potential Match. HitType ${toHex(this.rom.byteAtAddr(ptr - 1) & 0xff)}, HitBytes ${toHex(this.rom.byteAtAddr(hitTablePtr) & 0xff)} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1) & 0xff)}`);
                const addr = this.getROMAddressFromAddrOf3ByteWPCAddrPage(hitTablePtr);
                if (addr === null) {
                    logStr(`Error from GetROMAddressFromAddrOf3ByteWPCAddrPage(), Passed it WPC Ptr to ${toHex(this.rom.byteAtAddr(hitTablePtr))} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`);
                    return null;
                }
                logStr(`HitTypes.AddrAddr derived TableAddress of ${toHex(addr)} going to HitTypes.Addr`);
                hitTablePtr = addr;
                hitPagePtr = addr + 2;
            }
            case HitTypes.Addr: {
                const hitAddr = this.wordAt(hitTablePtr);
                let hitPage;
                if (hitPagePtr === null) {
                    if (!isNonpagedAddr(hitAddr)) {
                        logStr(`HitTypes.Addr, but HitPagePtr is NULL, and Addr is in paged ROM`);
                        return null;
                    }
                    hitPage = WPC.NonpagedBankIndicator;
                }
                else {
                    hitPage = this.rom.byteAtAddr(hitPagePtr) & 0xff;
                }
                logStr(`Potential Match. HitType ${toHex(this.rom.byteAtAddr(ptr - 1) & 0xff)}, HitBytes ${toHex(hitAddr >> 8)} ${toHex(hitAddr & 0xff)} ${toHex(hitPage)}`);
                const pointer = this.validateWPCPointer(hitAddr, hitPage);
                const table = pointer === null ? null : this.getROMAddressFromWPCPointer(pointer);
                if (table !== null) {
                    logStr("Table Found!");
                    return table;
                }
                logStr(`Error deriving table addr from hit, HitType ${toHex(this.rom.byteAtAddr(ptr - 1) & 0xff)}, HitBytes ${toHex(hitAddr >> 8)} ${toHex(hitAddr & 0xff)} ${toHex(hitPage)}. Will keep looking. May need to debug by opening window while pressing <shift>`);
                return null;
            }
            case HitTypes.None:
                return 0;
            default:
                logStr("Unexpected HitType");
                return null;
        }
    }
    preAnalyzeVariableSizedImageTable() {
        let tableCount = 0;
        this.rom.vSImageTableMap.length = 0;
        if (!this.vsData.tableAddress) {
            logStr(`Unexpected NULL ${this.vsData.tableAddress}`);
        }
        if (this.vsData.tableAddress >= this.rom.size) {
            logStr(`Unexpected table address ${this.vsData.tableAddress} is >= ${this.rom.size}`);
        }
        let ptr = this.vsData.tableAddress;
        while (this.getROMAddressFromAddrOf3ByteWPCAddrPage(ptr) !== null) {
            this.vsData.maxTableIndex++;
            const result = this.getLastImageIndex(-1, this.vsData.maxTableIndex - 1);
            this.rom.vSImageTableMap.push(result.indices);
            ptr += 3;
            tableCount++;
            if (result.last == -1) {
                this.vsData.maxTableIndex--;
                logStr(`Stopped looking for image tables due to getLastImageIndex() error on TableIndex ${this.vsData.maxTableIndex}`);
                break;
            }
        }
        logStr(`Determined TableCount: ${tableCount}`);
        if (tableCount == 0) {
            logStr("Found 0 table entries");
            return -1;
        }
        this.vsData.minTableIndex = 0;
        this.vsData.maxTableIndex = tableCount - 1;
        this.vsData.maxImageIndex = this.getLastImageIndex(this.vsData.maxImageIndex, this.vsData.maxTableIndex).last;
        if (this.vsData.maxImageIndex == -1) {
            logStr(`Error looking up max image index for last table index ${this.vsData.maxTableIndex}`);
            return -1;
        }
        this.vsData.minImageIndex = this.getFirstImageIndex(this.vsData.minTableIndex);
        if (this.vsData.minImageIndex == -1) {
            logStr(`Error looking up min image index for first table index ${this.vsData.maxTableIndex})`);
            return -1;
        }
        logStr(`Determined maxTableIndex ${this.vsData.maxTableIndex}, maxImageIndex ${this.vsData.maxImageIndex}`);
        return 0;
    }
    getVariableSizedImageTableMetadata(tableIndex) {
        const addr = this.getROMAddressOfVariableSizedImageTable(tableIndex);
        if (addr === null) {
            return null;
        }
        if (addr >= this.rom.size) {
            return null;
        }
        let ptr = addr;
        while ((this.rom.byteAtAddr(ptr++) & 0xff) != 0x00)
            ;
        const height = this.rom.byteAtAddr(ptr++);
        const spacing = this.rom.byteAtAddr(ptr++);
        return { height, spacing };
    }
}
