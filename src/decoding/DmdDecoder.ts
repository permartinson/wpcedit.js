import { GlyphHeader } from "./GlyphHeader.js";
import { PlaneStatus } from "./PlaneStatus.js";
import { hex } from "../rom/hex.js";
import { log } from "../rom/log.js";
import { DMD_HEIGHT, DMD_WIDTH, FULL_FRAME_BYTES } from "./display.js";
import * as Defines from "./Defines.js";
import type { DataParser } from "../tables/DataParser.js";
import type { RomContext } from "../rom/RomContext.js";
import type { VariableSizedImageData } from "./VariableSizedImageData.js";
import type { FullFrameImageData } from "./FullFrameImageData.js";
import type { RomData } from "../rom/RomData.js";
import { RomReader } from "../rom/RomReader.js";
import { PlaneWriter } from "./PlaneWriter.js";
import { decode00 } from "./encodings/Encoding00.js";
import { decode01, decode02 } from "./encodings/Encoding01or02.js";
import { decode03 } from "./encodings/Encoding03.js";
import { decode04, decode05 } from "./encodings/Encoding04or05.js";
import { decode06, decode07 } from "./encodings/Encoding06or07.js";
import { decode08, decode09 } from "./encodings/Encoding08or09.js";
import { decode0A, decode0B } from "./encodings/Encoding0Aor0B.js";

export class DmdDecoder {
  private readonly rom: RomData;
  private readonly vsData: VariableSizedImageData;
  private readonly ffData: FullFrameImageData;

  constructor(private readonly ctx: RomContext) {
    this.rom = ctx.rom;
    this.vsData = ctx.vsData;
    this.ffData = ctx.ffData;
  }

  private get parser(): DataParser {
    return this.ctx.parser;
  }

  /**
   * The number of full frame images: the index of the first entry in the
   * graphics table that isn't a valid image. In all tested ROMs every entry
   * before it is valid, and the entries after it are other data or 0xFF
   * padding (erased EPROM), not images.
   */
  public countFullFrameImages(): number {
    let index = 0;
    while (this.decodeImageToPlane(index).status == PlaneStatus.valid) {
      index++;
    }
    return index;
  }

  public decodeFullFrameGraphic(graphicIndex: number) {
    this.ffData.planes.plane0 = this.decodeImageToPlane(graphicIndex);
    this.ffData.planes.plane1 = this.decodeImageToPlane(graphicIndex + 1);
  }

  public decodeVariableSizedImageData() {
    this.vsData.planes = this.decodeVariableSizedImageIndexToPlane(
      this.vsData.currentTableIndex,
      this.vsData.currentImageIndex,
    );

    // If error then force any stale offset values to 0

    if (this.vsData.planes.plane0.status != PlaneStatus.valid) {
      this.vsData.currentImageXSize = 0;
      this.vsData.currentImageYSize = 0;
      this.vsData.currentImageXShift = 0;
      this.vsData.currentImageYShift = 0;
    }
  }

  public decodeVariableSizedImageIndexToPlane(
    tableIndex: number,
    imageIndex: number,
  ): Defines.DmdPlanes {
    const planes: Defines.DmdPlanes = {
      plane0: this.decodePlaneInit(),
      plane1: this.decodePlaneInit(),
    };

    //
    this.vsData.currentImageXSize = 0;
    this.vsData.currentImageYSize = 0;

    const addr = this.parser.getROMAddressOfVariableSizedImageIndex(tableIndex, imageIndex);
    this.vsData.address = addr ?? -1;

    if (addr === null) {
      planes.plane0.status = PlaneStatus.badDimension;
      planes.plane1.status = PlaneStatus.badDimension;
      return planes;
    }

    return this.decodeVariableSizedImage(addr, planes, tableIndex);
  }

  private decodeVariableSizedImage(
    source: number,
    planes: Defines.DmdPlanes,
    tableIndex: number,
  ): Defines.DmdPlanes {
    this.vsData.address = source;
    const src = new RomReader(this.rom, source);

    const ch = src.peek();

    const metadata = this.parser.getVariableSizedImageTableMetadata(tableIndex);
    if (metadata === null) {
      log(`Unexpected problem looking up TableIndex ${tableIndex} height & spacing`);
      return planes;
    }
    if (ch > 0 && ch <= DMD_WIDTH) {
      planes = this.decodeVariableSizedImageNoHeader(src, planes, metadata.height);
    } else {
      switch (ch) {
        case GlyphHeader.monochrome: // 0x00, Typical header
        case GlyphHeader.bicolorIndirect: // Special header, bi-color image with pointer to other plane (IJ)
        case GlyphHeader.bicolorDirect: // Special header, bi-color image with other plane included
        case GlyphHeader.fd: // Unusre, but draws fine with 0x00 header processing (possibly inversed paint?)
          break;
        default:
          log(`Unrecognized Header Byte ${ch}`);
          break;
      }
      planes = this.decodeVariableSizedImageHeader(src, planes, tableIndex);
    }
    return planes;
  }

  // Unlike DecodeVariableSizedImage_Centered() in DMD.cpp, this does not
  // center the image in a 128 x 32 plane. The plane gets the size of the image.
  private decodeVariableSizedImageToBits(
    src: RomReader,
    imageHeight: number,
    imageWidth: number,
  ): [number, Uint8Array] {
    const out = new PlaneWriter(
      new Uint8Array(Math.ceil(Math.ceil(imageWidth / 8) * 8 * imageHeight) / 8),
      "rows",
      imageWidth,
      imageHeight,
    );

    if (src.atEnd) {
      return [PlaneStatus.imageOutOfRange, out.data];
    }

    //

    if (this.vsData.currentImageYShift == -1) {
      this.vsData.currentImageYShift = 0;
      while (DMD_HEIGHT + this.vsData.currentImageYShift < imageHeight) {
        this.vsData.currentImageYShift += 8;
      }
    }
    //
    if (this.vsData.currentImageXShift == -1) {
      this.vsData.currentImageXShift = 0;
      while (DMD_WIDTH + this.vsData.currentImageXShift < imageWidth) {
        this.vsData.currentImageXShift += 8;
      }
    }
    // Soak up source bytes to account for Y shift
    for (let i = 0; i < this.vsData.currentImageYShift; i++) {
      for (let j = 0; j < Math.floor((imageWidth + 7) / 8); j++) {
        if (src.atEnd) {
          return [PlaneStatus.imageOutOfRange, out.data];
        }
        src.skip();
      }
    }

    //
    for (let i = 0; i < imageHeight && !out.full; i++) {
      // Now write actual image pixel bytes
      for (let j = 0; j < Math.floor((imageWidth + 7) / 8); j++) {
        if (src.atEnd) {
          return [PlaneStatus.imageOutOfRange, out.data];
        }
        const ch = src.u8();
        if (
          j >= Math.floor((this.vsData.currentImageXShift + 7) / 8) &&
          j < Math.floor(imageWidth + this.vsData.currentImageXShift + 7) / 8
        ) {
          out.write(ch);
        }
      }
    }

    // Soak up source bytes to finish reading entire bitmap for oversized images that use 0xFF encoding, src will be sitting at next plane
    for (let i = 0; i < imageHeight - (DMD_HEIGHT + this.vsData.currentImageYShift); i++) {
      for (let j = 0; j < Math.floor((imageWidth + 7) / 8); j++) {
        if (src.atEnd) {
          return [PlaneStatus.imageOutOfRange, out.data];
        }
        src.skip();
      }
    }

    //
    this.vsData.currentImageXSize = imageWidth;
    this.vsData.currentImageYSize = imageHeight;

    return [PlaneStatus.valid, out.data];
  }

  private decodeVariableSizedImageNoHeader(
    src: RomReader,
    planes: Defines.DmdPlanes,
    tableHeight: number,
  ) {
    //
    planes.plane0.status = PlaneStatus.invalid;
    planes.plane1.status = PlaneStatus.invalid;

    // Note, ->size not shown for VariableSizedImageData display.
    planes.plane0.size = 0;
    planes.plane1.size = 0;

    //
    if (src.atEnd) {
      log(`Address is out of bounds in decodeVariableSizedImageNoHeader()`);
      return planes;
    }
    const imageWidth = src.u8();

    //
    const result = this.decodeVariableSizedImageToBits(src, tableHeight, imageWidth);
    planes.plane0.status = result[0];
    planes.plane0.data = result[1];
    return planes;
  }

  private decodeVariableSizedImageHeader(
    src: RomReader,
    planes: Defines.DmdPlanes,
    tableIndex: number,
  ) {
    //
    planes.plane0.status = PlaneStatus.invalid;
    planes.plane1.status = PlaneStatus.invalid;

    // Note, ->size not shown for VariableSizedImageData display.
    planes.plane0.size = 0;
    planes.plane0.size = 0;

    planes.plane0.address = src.pos;
    planes.plane1.address = src.pos;

    //
    const headerByte = src.u8();
    if (src.atEnd) {
      return planes;
    }
    src.u8(); // vertical offset, not used
    if (src.atEnd) {
      return planes;
    }
    src.u8(); // horizontal offset, not used
    if (src.atEnd) {
      return planes;
    }
    const imageHeight = src.u8();
    if (src.atEnd) {
      return planes;
    }
    const imageWidth = src.u8();
    if (src.atEnd) {
      return planes;
    }

    //
    switch (headerByte) {
      case GlyphHeader.bicolorDirect: {
        // Plane 1 comes first, and plane 0 right after it, like in DMD.cpp.
        const result1 = this.decodeVariableSizedImageToBits(src, imageHeight, imageWidth);
        planes.plane1.status = result1[0];
        planes.plane1.data = result1[1];
        const result0 = this.decodeVariableSizedImageToBits(src, imageHeight, imageWidth);
        planes.plane0.status = result0[0];
        planes.plane0.data = result0[1];
        break;
      }

      case GlyphHeader.bicolorIndirect: {
        const pointer = this.parser.extractWPCAddrAndPageOfImageTable(tableIndex);
        if (pointer === null) {
          log(
            `decodeVariableSizedImageHeader(), Unexpected problem looking up TableIndex ${tableIndex} WPC Page`,
          );
          return planes;
        }

        const tmpBuf = [0, 0, 0];
        tmpBuf[0] = src.u8() & 0xff;
        if (src.atEnd) {
          return planes;
        }
        tmpBuf[1] = src.u8() & 0xff;
        if (src.atEnd) {
          return planes;
        }
        tmpBuf[2] = pointer.page & 0xff;

        const addr = this.parser.getROMAddressFrom3ByteWPCAddrPage(tmpBuf[0], tmpBuf[1], tmpBuf[2]);
        if (addr === null) {
          log(
            `decodeVariableSizedImageHeader(), Unexpected problem looking up ROM address of bi-color plane from 3-byte WPC Addr ${
              tmpBuf[0] & 0xff
            } ${tmpBuf[1] & 0xff} ${tmpBuf[2] & 0xff}`,
          );
          return planes;
        }

        //
        const result1 = this.decodeVariableSizedImageToBits(
          new RomReader(this.rom, addr),
          imageHeight,
          imageWidth,
        );
        planes.plane1.status = result1[0];
        planes.plane1.data = result1[1];

        const result0 = this.decodeVariableSizedImageToBits(src, imageHeight, imageWidth);
        planes.plane0.status = result0[0];
        planes.plane0.data = result0[1];
        break;
      }

      case GlyphHeader.fd:
      default: {
        const result = this.decodeVariableSizedImageToBits(src, imageHeight, imageWidth);
        planes.plane0.status = result[0];
        planes.plane0.data = result[1];
        break;
      }
    }
    return planes;
  }

  public getImageEncoding(index: number) {
    const plane = this.decodeImageToPlane(index);
    return plane.encoding;
  }

  private decodeImageToPlane(index: number, skipDecoding = false) {
    const plane = this.decodePlaneInit();

    //
    plane.tableAddress = this.ffData.tableAddress;

    // Each graphic table entry is 3 bytes long
    const addr = this.ffData.tableAddress + index * 3;

    if (addr >= this.rom.size) {
      plane.status = PlaneStatus.tableEntryOutOfRange;
      return plane;
    }
    const romAddr = this.parser.getROMAddressFromAddrOf3ByteWPCAddrPage(addr);
    if (romAddr === null) {
      log(`decodeImageToPlane() got error from GetROMAddressFromAddrOf3ByteWPCAddrPage()`);
      plane.status = PlaneStatus.tableEntryOutOfRange;
      return plane;
    }

    if (romAddr >= this.rom.size) {
      plane.status = PlaneStatus.tableEntryOutOfRange;
      return plane;
    }

    const src = new RomReader(this.rom, romAddr);
    this.decodeFullFrameGraphicImage(src, plane, skipDecoding);
    plane.size = src.pos - romAddr;

    return plane;
  }

  private decodePlaneInit() {
    //
    // We'll clear out the page of data bytes here..
    // Each field gets its own buffer, like memset() on the C struct.
    //
    const plane: Defines.DmdPlane = {
      size: 0,
      data: new Uint8Array(FULL_FRAME_BYTES),
      skipped: new Uint8Array(FULL_FRAME_BYTES),
      xorFlags: new Uint8Array(FULL_FRAME_BYTES),
      xorBits: new Uint8Array(FULL_FRAME_BYTES),
      status: PlaneStatus.valid, // Assume the image will be valid unless otherwise determined
      encoding: 255,
      address: 0,
      tableAddress: 0,
    };

    return plane;
  }

  private decodeFullFrameGraphicImage(
    src: RomReader,
    plane: Defines.DmdPlane,
    skipDecoding: boolean,
  ) {
    const ch = src.peek();
    plane.encoding = ch & 0x0f;
    plane.address = src.pos;

    if (skipDecoding) {
      // If we just want to get the type, let's skip all the decoding.
      return;
    }

    src.skip();
    if (src.atEnd) {
      plane.status = PlaneStatus.imageOutOfRange;
      return;
    }

    //
    log(`Type ${hex(ch)}`);

    switch (ch & 0x0f) {
      case 0x00: //  Raw 32 bytes by 16 byes copy, no encodings.
        plane.data = decode00(src);
        return;
      case 0x01: //  Simple Repeats, Columns
        plane.data = decode01(src);
        return;
      case 0x02: //  Simple Repeats, Rows
        plane.data = decode02(src);
        return;
      case 0x03: //  <unsure>
        decode03(src);
        plane.status = PlaneStatus.unimplemented;
        return; // this is a cheat but we know that type 03 is not being decoded
      case 0x04: //  Complex Repeats, 9-byte header, Columns
        plane.data = decode04(src);
        return;
      case 0x05: //  Complex Repeats, 9-byte header, Rows
        plane.data = decode05(src);
        return;
      case 0x06: {
        //  XOR-Repeat, Columns
        const [data, xorFlags, xorBits] = decode06(src);
        plane.data = data;
        plane.xorFlags = xorFlags;
        plane.xorBits = xorBits;
        return;
      }
      case 0x07: {
        //  XOR-Repeat, Rows
        const [data, xorFlags, xorBits] = decode07(src);
        plane.data = data;
        plane.xorFlags = xorFlags;
        plane.xorBits = xorBits;
        return;
      }
      case 0x08: {
        //  Bulk Skips and Bulk Repeats, Columns
        const [data, skipped] = decode08(src);
        plane.data = data;
        plane.skipped = skipped;
        return;
      }
      case 0x09: {
        //  Bulk Skips and Bulk Repeats, Rows
        const [data, skipped] = decode09(src);
        plane.data = data;
        plane.skipped = skipped;
        return;
      }
      case 0x0a: {
        //  Write Data Bytes or Multiple Skips, Columns
        const [data, skipped] = decode0A(src);
        plane.data = data;
        plane.skipped = skipped;
        return;
      }
      case 0x0b: {
        //  Write Data Bytes or Multiple Skips, Rows
        const [data, skipped] = decode0B(src);
        plane.data = data;
        plane.skipped = skipped;
        return;
      }
      default:
        log(`Unknown Image Type ${ch}`);
        plane.status = PlaneStatus.unknown;
        return;
    }
  }
}
