import { HitTypes, DataTypes, WPC } from "../resources/Constants.js";
import { toHex, logStr } from "../resources/Helpers.js";
import type { VariableSizedImageData } from "../stores/VariableSizedImageData.js";
import type { FullFrameImageData } from "../stores/FullFrameImageData.js";
import type { RomData } from "../stores/ROM.js";
import type { RomContext } from "./RomContext.js";

//
// WPC Games
// -----------------------------------------------------------------------
// Addams Family L5, H4
// Addams Family Gold H3
// Attack From Mars 1.13
// Black Rose L3
// Cactus Canyon 1.3              **8 MEG**
// Champion Pub 1.6
// Cirqus Voltaire 1.4            **8 MEG**
// Congo 2.1
// Corvette 2.1
// Creature from the black lagoon L4
// Demolition Man LX4
// Dirty Harry LX2
// Dracula L1
// Dr. Who L2
// Fish Tales L5
// Flintstones LX5
// Gilligans Island L9
// Getaway High Speed II L5
// Hurricane L2
// Indiana Jones L7
// Indianopolis 500 1.1R
// Jackbot 1.0R
// Johnny Mnemonic 1.2R
// Judge Dredd L7
// Junkyard 1.2
// Medievil Madness 1.09H         **8 MEG**
// Monster Bash 1.06
// NBA Fastbreak 3.1
// No Fear 2.3X
// No Good Gofers 1.3
// Popeye LX5
// Roadshow L6
// Safe Cracker 1.8G
// Scared Stiff 1.5
// Shadow LX6
// Slugfest L1
// Star Trek Next Generation L7
// Tales of the Arabian Nights 1.4
// Terminator 2 L8
// Theater of Magic 1.3
// Ticket Tac Toe 1.0
// Twilight Zone 9.4H
// White Water L5
// Who Dunnit 1.2
// World Cup Soccer LX2
//
//
// WPC, but no DMD!
// ----------------
// Dr. Dude
// Funhouse
// Harley Davidson
// League Champ
// Party Zone
// Strike Master
// The Machine Bride of Pinbot
//
//
//
//
/////////////////////////////////////////////////////////////////////////////


/** A WPC address (0x4000-0xFFFF) and the ROM page it is in (0xFF for non-banked ROM). */
export type WpcPointer = {
  addr: number;
  page: number;
};


function isNonpagedAddr(addr: number) {
  return (
    addr >= WPC.BaseCodeAddrNonpagedRom &&
    addr < WPC.BaseCodeAddrNonpagedRom + WPC.NonpagedLength
  );
}

function isPagedAddr(addr: number) {
  return (
    addr >= WPC.BaseCodeAddrPagedRom &&
    addr < WPC.BaseCodeAddrPagedRom + WPC.PageLength
  );
}

export class DataParser {
  private readonly rom: RomData;
  private readonly vsData: VariableSizedImageData;
  private readonly ffData: FullFrameImageData;

  constructor(ctx: RomContext) {
    this.rom = ctx.rom;
    this.vsData = ctx.vsData;
    this.ffData = ctx.ffData;
  }

  /** Reads a 16-bit big-endian WPC address at a ROM position. */
  private wordAt(pos: number) {
  return (((this.rom.byteAtAddr(pos) & 0xff) << 8) | (this.rom.byteAtAddr(pos + 1) & 0xff)) & 0xffff;
  }

  public initTableAddrs(dataType: number) {
    // Example assembly for loading font table (IJ_L7):
    //-------------------------------------------------------------------------------------------------------------------------
    // D891: BE 82 A9    LDX   $82A9            ; X gets bytes from $82A9 Font Table pointer address
    // D894: 3A          ABX                    ;
    // D895: 58          ASLB                   ;
    // D896: 3A          ABX                    ; B was index of the font to use, so X pointed to font byte and 2 bytes that were put at $04EE
    // D897: D6 11       LDB   $11              ; B gets current ROM bank
    // D899: 34 04       PSHS  B                ; Save it
    // D89B: F6 82 AB    LDB   $82AB            ; B gets ROM bank of the font table
    // D89E: BD 8F FB    JSR   $8FFB            ; Set ROM bank to font table
    //-------------------------------------------------------------------------------------------------------------------------
    //
    // Some variations found among different ROMS:
    //
    // Search for: BE xx xx 3A 58 3A D6 yy 34 04 F6 zz zz BD ww ww, WPC Table address address is xxxx in non-banked ROM
    // Search for: BE xx xx 3A 58 3A D6 yy 34 04 BD zz zz BD ww ww, WPC Table address address is xxxx in non-banked ROM
    // Search for: BE xx xx 3A 58 3A D6 yy 34 04 BD zz zz F6 ww ww, WPC Table address address is xxxx in non-banked ROM
    // Search for: BE xx xx 3A 58 3A D6 yy 34 04 F6 zz zz F6 ww ww, WPC Table address address is xxxx in non-banked ROM
    //
    //
    // The above appears to successfully find the Font table pointer on all ROMs.
    // Following that appears to always be the Graphics table.
    // Following that appears to be the Animation table on some ROMs.
    //
    let ptr = 0;

    logStr(`Searching ROM for Master Animation Table Address`);

    for (let page = 0; page < this.rom.totalPages; page++) {
      for (let pageByteIdx = 0; pageByteIdx < WPC.PageLength; pageByteIdx++) {
        if ((this.rom.byteAtAddr(ptr++) & 0xff) != 0xbe) {
          continue;
        }
        //
        //             -1 +0 +1  2  3  4  5  6  7  8  9 10 11 12 13 14
        // Search for: BE xx xx 3A 58 3A D6 yy 34 04 F6 zz zz BD ww ww, WPC Table address address is xxxx in non-banked ROM
        // Search for: BE xx xx 3A 58 3A D6 yy 34 04 BD zz zz BD ww ww, WPC Table address address is xxxx in non-banked ROM
        // Search for: BE xx xx 3A 58 3A D6 yy 34 04 BD zz zz F6 ww ww, WPC Table address address is xxxx in non-banked ROM
        // Search for: BE xx xx 3A 58 3A D6 yy 34 04 F6 zz zz F6 ww ww, WPC Table address address is xxxx in non-banked ROM
        if (pageByteIdx >= WPC.PageLength - 16) {
          // don't try to read out of bounds, going to read up to 16 bytes after ptr
          continue;
        }
        if (
          !(
            (this.rom.byteAtAddr(ptr + 2) & 0xff) == 0x3a &&
            (this.rom.byteAtAddr(ptr + 3) & 0xff) == 0x58 &&
            (this.rom.byteAtAddr(ptr + 4) & 0xff) == 0x3a &&
            (this.rom.byteAtAddr(ptr + 5) & 0xff) == 0xd6 &&
            (this.rom.byteAtAddr(ptr + 7) & 0xff) == 0x34 &&
            (this.rom.byteAtAddr(ptr + 8) & 0xff) == 0x04 &&
            ((this.rom.byteAtAddr(ptr + 9) & 0xff) == 0xf6 ||
              (this.rom.byteAtAddr(ptr + 9) & 0xff) == 0xbd) &&
            ((this.rom.byteAtAddr(ptr + 12) & 0xff) == 0xbd ||
              (this.rom.byteAtAddr(ptr + 12) & 0xff) == 0xf6)
          )
        ) {
          continue;
        }

        //
        let hitTablePtr = ptr;
        let hitPagePtr = ptr + 2; // not used by HitTypes.AddrAddr, but setting to a known value here
        let romAddr = this.getROMAddressFromAddrOf3ByteWPCAddrPage(hitTablePtr);
        if (romAddr === null) {
          logStr(
            `Error from getROMAddressFromAddrOf3ByteWPCAddrPage(), Passed it WPC Font Table Pointer opcode: ${toHex(
              this.rom.byteAtAddr(hitTablePtr)
            )} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`
          );
          return -1;
        }

        //
        logStr(`Address in ROM of Font Table Pointer ${toHex(romAddr)}`);

        if (dataType == DataTypes.FontData) {
          const fontTable = this.processHitType(
            HitTypes.AddrAddr,
            hitTablePtr,
            hitPagePtr,
            ptr
          );
          this.vsData.tableAddress = fontTable ?? -1;
          if (fontTable === null) {
            logStr(
              `Error from ProcessHitType while trying to process Font Table Pointer opcode: ${toHex(
                this.rom.byteAtAddr(hitTablePtr)
              )} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`
            );
            continue;
          }
          //
          logStr(
            `Found Address in ROM of Font Table ${toHex(
              this.vsData.tableAddress
            )}`
          );
        }

        // Now re-load Font table Addr Pointer and advance to Graphic Table....
        romAddr = this.skipPointer(romAddr);

        //
        logStr(`Address in ROM of Graphics Table Pointer ${toHex(romAddr)}`);

        //
        hitTablePtr = romAddr;
        hitPagePtr = romAddr + 2; // in some cases when addr is in non-banked ROM this byte will get ignored

        //
        const graphicsTable = this.processHitType(
          HitTypes.Addr,
          hitTablePtr,
          hitPagePtr,
          ptr
        );
        this.ffData.tableAddress = graphicsTable ?? -1;
        if (graphicsTable === null) {
          logStr(
            `Error from processHitType while trying to process Graphic Table Pointer: ${toHex(
              this.rom.byteAtAddr(hitTablePtr)
            )} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`
          );
          if (dataType == DataTypes.FontData) {
            return 0; // just return, we found font addr but couldn't find graphic table, no big deal
          }
          return -1; // looking for graphics or animation table, some problem happened, return error
        }

        //
        logStr(
          `Found Address in ROM of Graphics Table ${toHex(
            this.ffData.tableAddress
          )}`
        );

        if (dataType != DataTypes.AniData) {
          return 0; // found graphics table addr, no need to loop up animation table addr
        }

        // Now re-load Graphics table Addr Pointer and advance to Animation Table....
        romAddr = this.skipPointer(romAddr);

        logStr(`Address in ROM of Animation Table Pointer ${toHex(romAddr)}`);

        //
        hitTablePtr = romAddr;
        hitPagePtr = romAddr + 2; // in some cases when addr is in non-banked ROM this byte will get ignored

        //
        const animationTable = this.processHitType(
          HitTypes.Addr,
          hitTablePtr,
          hitPagePtr,
          ptr
        );
        this.vsData.tableAddress = animationTable ?? -1;
        if (animationTable === null) {
          logStr(
            `Error from processHitType while trying to process Animation Table Pointer: ${toHex(
              this.rom.byteAtAddr(hitTablePtr)
            )} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`
          );
          return -1; // looking for animation table, some problem happened, return error
        }
        //
        logStr(
          `Found Address in ROM of Animation Table ${toHex(
            this.vsData.tableAddress
          )}`
        );

        this.rom.startPtr = ptr;

        return 0;
      }
    }
  }

  /**
   * Returns the ROM position after the table pointer at `pos`. The pointer
   * takes 2 bytes when it points into non-banked ROM and is not followed by
   * the 0xFF page byte, otherwise 3 bytes.
   */
  private skipPointer(pos: number) {
    const wpcAddr = this.wordAt(pos);
    if (
      isNonpagedAddr(wpcAddr) &&
      (this.rom.byteAtAddr(pos + 2) & 0xff) != WPC.NonpagedBankIndicator
    ) {
      return pos + 2; // PagePtr will end up pointing to invalid page but it will get fixed up to 0xff
    }
    return pos + 3;
  }

  public getFirstImageIndex(tableIndex: number) {
    const imageIndex = this.getNextImageIndex(0, tableIndex);
    if (imageIndex == -1) {
      return -1;
    }
    this.vsData.currentImageIndex = imageIndex;
    return imageIndex;
  }

  public getNextImageIndex(imageIndex: number, tableIndex: number) {
    // Standard validations and sanity checks
    if (!this.isValidTableIndex(tableIndex)) {
      return -1;
    }

    const addr = this.getROMAddressOfVariableSizedImageTable(tableIndex);
    if (addr === null) {
      return -1;
    }

    // Get pointer to area in ROM of actual table
    let ptr = addr;
    while ((this.rom.byteAtAddr(ptr) & 0xff) != 0x00) {
      const imageIndexMin = this.rom.byteAtAddr(ptr++) & 0xff;
      const imageIndexMax = this.rom.byteAtAddr(ptr++) & 0xff;
      //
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

  /**
   * Returns the last image index of a table, and a list of all its image
   * indexes. If the table has no images, `last` is the `imageIndex` passed in.
   */
  public getLastImageIndex(
    imageIndex: number,
    tableIndex: number
  ): { last: number; indices: number[] } {
    const indices: number[] = [];
    let next = this.getNextImageIndex(0, tableIndex);
    while (next != -1) {
      imageIndex = next;
      indices.push(next);
      next = this.getNextImageIndex(next, tableIndex);
    }
    return { last: imageIndex, indices };
  }

  public getPrevImageIndex(imageIndex: number, tableIndex: number) {
    // Standard validations and sanity checks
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

    // Get pointer to area in ROM of actual table
    let ptr = addr;
    // Need to start at last min/max pair and work down
    let windUp = 0;
    while ((this.rom.byteAtAddr(ptr) & 0xff) != 0x00) {
      ptr += 2; // walk past the min/max pair
      windUp++;
    }

    // Now reverse back through the min/max pairs...
    while (windUp != 0) {
      ptr -= 2;
      windUp--;

      const imageIndexMin = this.rom.byteAtAddr(ptr) & 0xff;
      const imageIndexMax = this.rom.byteAtAddr(ptr + 1) & 0xff;

      //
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

  /** The standard validations and sanity checks on the font table address and a table index. */
  private isValidTableIndex(tableIndex: number) {
    if (!this.vsData.tableAddress) {
      return false;
    }
    if (this.vsData.tableAddress >= this.rom.size) {
      return false;
    }
    if (
      tableIndex < this.vsData.minTableIndex ||
      tableIndex > this.vsData.maxTableIndex
    ) {
      return false;
    }
    return true;
  }

  public getROMAddressOfVariableSizedImageTable(tableIndex: number) {
    const pointer = this.extractWPCAddrAndPageOfImageTable(tableIndex);
    if (pointer === null) {
      return null;
    }
    return this.getROMAddressFromWPCAddrAndPage(pointer.addr, pointer.page);
  }

  public extractWPCAddrAndPageOfImageTable(
    tableIndex: number
  ): WpcPointer | null {
    // Standard validations and sanity checks
    if (!this.isValidTableIndex(tableIndex)) {
      return null;
    }

    let romAddr =
      this.getAddrToWPCAddressOfVariableSizedImageTable(tableIndex);
    if (romAddr === null) {
      return null;
    }

    let addr = this.wordAt(romAddr);
    const page = this.rom.byteAtAddr(romAddr + 2) & 0xff;

    {
      // Some ROMs have another pointer that needs de-referenced.  Instead of pointing to
      // the image table, its an address to the table within the same bank.  It appears
      // 0x00 follows the 2-byte address.
      romAddr = this.getROMAddressFromWPCAddrAndPage(addr, page);
      if (romAddr === null) {
        return null;
      }

      const tempAddr = this.wordAt(romAddr);
      const tempPage = this.rom.byteAtAddr(romAddr + 2) & 0xff;

      logStr(`Testing Tempaddr ${toHex(tempAddr)} and Page ${toHex(tempPage)}`);

      if (isPagedAddr(tempAddr) /*&& (TempPage == 0x00)*/) {
        addr = tempAddr;
      }
      logStr(
        `extractWPCAddrAndPageOfImageTable() FIXUP, Addr fixed to ${toHex(
          addr
        )},${toHex(page)}`
      );
    }

    return { addr, page };
  }

  private getROMAddressFromWPCAddrAndPage(addr: number, page: number) {
    // In  : The raw 16-bit address and 8-bit page from the WPC 3-byte address
    // Out : The 32-bit address in the ROM image corresponding to the WPC Addr and Page

    let romAddr: number;

    if (isNonpagedAddr(addr)) {
      if (page != WPC.NonpagedBankIndicator) {
        logStr(
          `getROMAddressFromWPCAddrAndPage() Non-banked WPC addr ${addr} followed by page byte ${page}, normal when reading from opcode or some ROMs with 2-byte table addr entries. Forcing page to ${WPC.NonpagedBankIndicator}`
        );
        page = WPC.NonpagedBankIndicator;
      }
    }

    if (page == WPC.NonpagedBankIndicator && isNonpagedAddr(addr)) {
      romAddr =
        (this.rom.totalPages - 2) * WPC.PageLength +
        (addr - WPC.BaseCodeAddrNonpagedRom);
    } else if (
      page >= this.rom.basePageIndex &&
      page < this.rom.basePageIndex + this.rom.totalPages - 2 &&
      addr >= WPC.BaseCodeAddrPagedRom &&
      addr < WPC.BaseCodeAddrNonpagedRom
    ) {
      romAddr =
        (page - this.rom.basePageIndex) * WPC.PageLength +
        (addr - WPC.BaseCodeAddrPagedRom);
    } else {
      logStr(
        `Invalid WPC Addr and Page, ${toHex(addr)},${toHex(
          page
        )}, BasePage ${toHex(this.rom.basePageIndex)}, TotalPages ${this.rom.totalPages}`
      );
      return null;
    }
    if (romAddr >= this.rom.size) {
      logStr(
        `Unexpected: Calculated addr in ROM ${romAddr} is greater than determined ROM size ${this.rom.size}`
      );
      return null;
    }

    return romAddr;
  }

  private getAddrToWPCAddressOfVariableSizedImageTable(
    tableIndex: number
  ) {
    // Standard validations and sanity checks
    if (!this.isValidTableIndex(tableIndex)) {
      return null;
    }

    const romAddr = this.vsData.tableAddress + 3 * tableIndex;

    if (romAddr >= this.rom.size) {
      return null;
    }

    return romAddr;
  }

  public getROMAddressFromAddrOf3ByteWPCAddrPage(src: number) {
    // In  : Address of memory containg a 3-byte WPC Address notation
    // Out : Address in ROM image to which the WPC 3-byte address refers
    const pointer = this.extractWPCAddrAndPageFromBuffer(src);
    if (pointer === null) {
      logStr(
        `Error from ExtractWPCAddrAndPageFromBuffer(), Passed it ptr to: ${
          this.rom.byteAtAddr(src) & 0xff
        } ${this.rom.byteAtAddr(src + 1) & 0xff} ${this.rom.byteAtAddr(src + 2) & 0xff}`
      );
      return null;
    }
    return this.getROMAddressFromWPCPointer(pointer);
  }

  /**
   * Like getROMAddressFromAddrOf3ByteWPCAddrPage(), for a 3-byte WPC address
   * that is not read straight from the ROM (like TmpBuf in DMD.cpp).
   */
  public getROMAddressFrom3ByteWPCAddrPage(
    addrHigh: number,
    addrLow: number,
    page: number
  ) {
    const pointer = this.validateWPCPointer(
      (((addrHigh & 0xff) << 8) | (addrLow & 0xff)) & 0xffff,
      page & 0xff
    );
    if (pointer === null) {
      logStr(
        `Error from validateWPCPointer(), 3-byte WPC Addr ${toHex(
          addrHigh & 0xff
        )} ${toHex(addrLow & 0xff)} ${toHex(page & 0xff)}`
      );
      return null;
    }
    return this.getROMAddressFromWPCPointer(pointer);
  }

  /** Like getROMAddressFromAddrOf3ByteWPCAddrPage(), for a pointer that has already been read. */
  private getROMAddressFromWPCPointer(pointer: WpcPointer) {
    logStr(
      `getROMAddressFromAddrOf3ByteWPCAddrPage() WPC TableAddress ${toHex(
        pointer.addr
      )},${toHex(pointer.page)}`
    );

    const romAddr = this.getROMAddressFromWPCAddrAndPage(
      pointer.addr,
      pointer.page
    );
    if (romAddr === null) {
      logStr(
        `Error from getROMAddressFromWPCAddrAndPage(), Passed it WPC Addr ${pointer.addr},${pointer.page}`
      );
      return null;
    }

    logStr(
      `getROMAddressFromAddrOf3ByteWPCAddrPage() ROM TableAddress ${toHex(
        romAddr
      )}`
    );

    return romAddr;
  }

  public getROMAddressOfVariableSizedImageIndex(
    tableIndex: number,
    imageIndex: number
  ) {
    let addr = this.getROMAddressOfVariableSizedImageTable(tableIndex);
    if (addr === null) {
      return null;
    }

    // sanity check (maybe a bit redundant at this point)
    if (addr >= this.rom.size) {
      return null;
    }

    // Get pointer to area in ROM of actual table
    let ptr = addr;
    let imageNum = 0;
    let imageFound = false;

    // Figure out which Nth image number this is in the table, there are min/max groups which cause gaps which we account for here
    while ((this.rom.byteAtAddr(ptr) & 0xff) != 0x00) {
      let imageIndexMin = this.rom.byteAtAddr(ptr++) & 0xff;
      const imageIndexMax = this.rom.byteAtAddr(ptr++) & 0xff;

      //
      if (imageIndexMin > imageIndexMax) {
        return null;
      }
      if (!imageFound) {
        while (imageIndexMin <= imageIndexMax) {
          if (imageIndex <= imageIndexMin) {
            logStr(
              `getROMAddressOfVariableSizedImageIndex() ImageFound, ImageNum ${imageNum}, ImageIndexMin ${imageIndexMin}, ImageIndexMax ${imageIndexMax}`
            );
            imageFound = true;
            break;
          }
          imageNum++;
          imageIndexMin++;
        }
      }
    }

    //
    ptr++; // get past the 0x00 byte
    const tableHeight = this.rom.byteAtAddr(ptr++);
    const tableSpacing = this.rom.byteAtAddr(ptr++); // not sure at this point, 0x01 follows TableHeight

    // advance to desired image
    ptr += imageNum * 2;

    // Addr comes from pointer in table
    addr = this.wordAt(ptr);

    // Page is looked up from the current table index
    const pointer = this.extractWPCAddrAndPageOfImageTable(tableIndex);
    if (pointer === null) {
      return null;
    }

    const romAddr = this.getROMAddressFromWPCAddrAndPage(
      addr,
      pointer.page
    );
    if (romAddr === null) {
      return null;
    }

    //
    logStr(
      `getROMAddressOfVariableSizedImageIndex() TableHeight ${tableHeight}, TableSpacing ${tableSpacing} ImageIndex ${imageIndex} at ${romAddr}`
    );

    return romAddr;
  }

  private extractWPCAddrAndPageFromBuffer(src: number) {
    // In  : Address of memory containg a 3-byte WPC Address notation
    // Out : The raw 16-bit address and 8-bit page from the WPC 3-byte address
    return this.validateWPCPointer(
      this.wordAt(src),
      this.rom.byteAtAddr(src + 2) & 0xff
    );
  }

  /** Checks that a WPC address and page make sense. Returns null if not. */
  private validateWPCPointer(
    addr: number,
    page: number
  ): WpcPointer | null {
    if (isNonpagedAddr(addr)) {
      if (page != WPC.NonpagedBankIndicator) {
        logStr(
          `extractWPCAddrAndPageFromBuffer() Non-banked WPC addr ${toHex(
            addr
          )} followed by page byte ${toHex(
            page
          )}, normal when reading from opcode or some ROMs with 2-byte table addr entries. Forcing page to ${
            WPC.NonpagedBankIndicator
          }`
        );
        page = WPC.NonpagedBankIndicator;
      }
    }

    // Validate that the addr makes sense
    if (!isPagedAddr(addr) && !isNonpagedAddr(addr)) {
      logStr(`Expected a WPC Addr, but read ${toHex(addr)}`);
      return null;
    }
    // Validate that the page makes sense
    if (
      !(
        (page >= this.rom.basePageIndex &&
          page < this.rom.basePageIndex + this.rom.totalPages) ||
        page == WPC.NonpagedBankIndicator
      )
    ) {
      logStr(
        `Expected a WPC Page Number, but read ${page}, Base is ${this.rom.basePageIndex}, Total Pages ${this.rom.totalPages}`
      );
      return null;
    }
    return { addr, page };
  }

  private processHitType(
    hitType: number,
    hitTablePtr: number,
    hitPagePtr: number | null,
    ptr: number
  ): number | null {
    switch (hitType) {
      // this not used at this time...
      case HitTypes.AddrAddrAddr: {
        //
        logStr(
          `Potential Match. HitType ${toHex(
            this.rom.byteAtAddr(ptr - 1) & 0xff
          )}, HitBytes ${toHex(this.rom.byteAtAddr(hitTablePtr) & 0xff)} ${toHex(
            this.rom.byteAtAddr(hitTablePtr + 1) & 0xff
          )}`
        );

        //
        const addr = this.getROMAddressFromAddrOf3ByteWPCAddrPage(hitTablePtr);
        if (addr === null) {
          logStr(
            `Error from getROMAddressFromAddrOf3ByteWPCAddrPage(), Passed it WPC Ptr to ${toHex(
              this.rom.byteAtAddr(hitTablePtr)
            )} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`
          );
          return null;
        }

        //
        logStr(
          `HitTypes.AddrAddrAddr derived ROM TableAddressAddress ${addr}, going to HitTypes.AddrAddr`
        );

        hitTablePtr = addr;
      }
      // falls through: now that we have the table address address, go to the following to get WPC address of the table, and then ROM address of the table

      case HitTypes.AddrAddr: {
        //
        logStr(
          `Potential Match. HitType ${toHex(
            this.rom.byteAtAddr(ptr - 1) & 0xff
          )}, HitBytes ${toHex(this.rom.byteAtAddr(hitTablePtr) & 0xff)} ${toHex(
            this.rom.byteAtAddr(hitTablePtr + 1) & 0xff
          )}`
        );
        //
        const addr = this.getROMAddressFromAddrOf3ByteWPCAddrPage(hitTablePtr);
        if (addr === null) {
          logStr(
            `Error from GetROMAddressFromAddrOf3ByteWPCAddrPage(), Passed it WPC Ptr to ${toHex(
              this.rom.byteAtAddr(hitTablePtr)
            )} ${toHex(this.rom.byteAtAddr(hitTablePtr + 1))}`
          );
          return null;
        }

        //
        logStr(
          `HitTypes.AddrAddr derived TableAddress of ${toHex(
            addr
          )} going to HitTypes.Addr`
        );

        hitTablePtr = addr;
        hitPagePtr = addr + 2; // in some cases when addr is in non-banked ROM this byte will get ignored
      }
      // falls through: now that we have the WPC table address, go to the following to get ROM address from WPC address

      case HitTypes.Addr: {
        //
        const hitAddr = this.wordAt(hitTablePtr);
        let hitPage: number;
        if (hitPagePtr === null) {
          // Null HitPagePtr is okay if the address is in non-paged ROM
          if (!isNonpagedAddr(hitAddr)) {
            logStr(
              `HitTypes.Addr, but HitPagePtr is NULL, and Addr is in paged ROM`
            );
            return null;
          }
          hitPage = WPC.NonpagedBankIndicator;
        } else {
          hitPage = this.rom.byteAtAddr(hitPagePtr) & 0xff;
        }
        //
        logStr(
          `Potential Match. HitType ${toHex(
            this.rom.byteAtAddr(ptr - 1) & 0xff
          )}, HitBytes ${toHex(hitAddr >> 8)} ${toHex(hitAddr & 0xff)} ${toHex(
            hitPage
          )}`
        );
        //
        const pointer = this.validateWPCPointer(hitAddr, hitPage);
        const table =
          pointer === null ? null : this.getROMAddressFromWPCPointer(pointer);
        if (table !== null) {
          logStr("Table Found!");
          return table;
        }
        //
        logStr(
          `Error deriving table addr from hit, HitType ${toHex(
            this.rom.byteAtAddr(ptr - 1) & 0xff
          )}, HitBytes ${toHex(hitAddr >> 8)} ${toHex(hitAddr & 0xff)} ${toHex(
            hitPage
          )}. Will keep looking. May need to debug by opening window while pressing <shift>`
        );
        return null;
      }

      case HitTypes.None:
        return 0;

      default:
        logStr("Unexpected HitType");
        return null;
    }
  }

  public preAnalyzeVariableSizedImageTable() {
    let tableCount = 0;
    this.rom.vSImageTableMap.length = 0; // Reset the index map

    // Standard validations and sanity checks
    if (!this.vsData.tableAddress) {
      logStr(`Unexpected NULL ${this.vsData.tableAddress}`);
    }
    if (this.vsData.tableAddress >= this.rom.size) {
      logStr(
        `Unexpected table address ${this.vsData.tableAddress} is >= ${this.rom.size}`
      );
    }

    let ptr = this.vsData.tableAddress;

    // We're now at the start of the table, lets count up the number table entries
    while (this.getROMAddressFromAddrOf3ByteWPCAddrPage(ptr) !== null) {
      this.vsData.maxTableIndex++;
      const result = this.getLastImageIndex(
        -1,
        this.vsData.maxTableIndex - 1
      );
      // Add the index to a table so we can fetch the data later without having to parse the entire rom again
      this.rom.vSImageTableMap.push(result.indices);
      ptr += 3;
      tableCount++;
      if (result.last == -1) {
        this.vsData.maxTableIndex--;
        logStr(
          `Stopped looking for image tables due to getLastImageIndex() error on TableIndex ${this.vsData.maxTableIndex}`
        );
        break;
      }
    }

    logStr(`Determined TableCount: ${tableCount}`);

    if (tableCount == 0) {
      logStr("Found 0 table entries");
      return -1;
    }

    // Last 0-based, valid, image table index
    this.vsData.minTableIndex = 0;
    this.vsData.maxTableIndex = tableCount - 1;

    //
    this.vsData.maxImageIndex = this.getLastImageIndex(
      this.vsData.maxImageIndex,
      this.vsData.maxTableIndex
    ).last;
    if (this.vsData.maxImageIndex == -1) {
      logStr(
        `Error looking up max image index for last table index ${this.vsData.maxTableIndex}`
      );
      return -1;
    }

    //
    this.vsData.minImageIndex = this.getFirstImageIndex(
      this.vsData.minTableIndex
    );
    if (this.vsData.minImageIndex == -1) {
      logStr(
        `Error looking up min image index for first table index ${this.vsData.maxTableIndex})`
      );
      return -1;
    }

    //
    logStr(
      `Determined maxTableIndex ${this.vsData.maxTableIndex}, maxImageIndex ${this.vsData.maxImageIndex}`
    );

    return 0;
  }

  public getVariableSizedImageTableMetadata(tableIndex: number) {
    const addr = this.getROMAddressOfVariableSizedImageTable(tableIndex);
    if (addr === null) {
      return null;
    }

    // sanity check (maybe a bit redundant at this point)
    if (addr >= this.rom.size) {
      return null;
    }

    // Get pointer to area in ROM of actual table
    let ptr = addr;

    // Past the 0x00
    while ((this.rom.byteAtAddr(ptr++) & 0xff) != 0x00);
    const height = this.rom.byteAtAddr(ptr++);
    const spacing = this.rom.byteAtAddr(ptr++); // not sure at this point, 0x01 follows TableHeight
    return { height, spacing };
  }
}
