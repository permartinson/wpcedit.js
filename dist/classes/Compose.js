import { WPC } from "../resources/Constants.js";
export function placeInFullFrame(image, width, height, xOffset, yOffset, fullFrameImage) {
    const vsByteWidth = Math.ceil(width / 8);
    const bitOffset = ((xOffset % 8) + 8) % 8;
    const rowBytes = WPC.DmdCols / 8;
    const bytesPerRow = Math.ceil((bitOffset + width + 1) / 8);
    const vsImageLength = bytesPerRow * height;
    const startMask = 0xff >> (8 - bitOffset);
    const endBits = (bitOffset + width) % 8;
    const endMask = (0xff << endBits) & 0xff;
    for (let i = 0; i < vsImageLength; i++) {
        const col = i % bytesPerRow;
        const row = Math.floor(i / bytesPerRow);
        const prevByteIndex = vsByteWidth * row + (col - 1);
        const thisByteIndex = vsByteWidth * row + col;
        const destXPos = Math.floor(xOffset / 8) + col;
        const destYPos = yOffset + row;
        const destPos = destYPos * rowBytes + destXPos;
        if (destXPos < 0 || destXPos >= rowBytes || destYPos < 0 || destYPos >= WPC.DmdRows) {
            continue;
        }
        const sourceByte = fullFrameImage[destPos];
        let mergeByte = sourceByte & startMask;
        let prevByte = 0x00;
        let thisByte = 0x00;
        if (col > 0) {
            prevByte = (image[prevByteIndex] >> (8 - bitOffset)) & 0xff;
            mergeByte = 0x00;
        }
        if (col < bytesPerRow) {
            thisByte = (image[thisByteIndex] << bitOffset) & 0xff;
            thisByte = (mergeByte + thisByte) & 0xff;
        }
        let destByte = prevByte + thisByte;
        if (col == bytesPerRow - 1) {
            destByte = destByte & (0xff >> (8 - endBits));
            destByte = destByte + (sourceByte & endMask);
        }
        fullFrameImage[destPos] = destByte;
    }
    return fullFrameImage;
}
export function mergePlanes(img1, img2, mask, xor, flags) {
    const imageSize = Math.min(img1.length, img2.length);
    const mergedImage = new Uint8Array(imageSize);
    for (let i = 0; i < imageSize; i++) {
        const img1Byte = img1[i];
        let img2Byte = img2[i];
        if (flags[i] > 0) {
            for (let j = 0; j < 8; j++) {
                const xorBit = (xor[i] >> j) & 0x01;
                const flagBit = (flags[i] >> j) & 0x01;
                const img1Bit = (img1Byte >> j) & 0x01;
                if (flagBit) {
                    if (xorBit) {
                        img2Byte |= (~img1Bit & 0x01) << j;
                    }
                    else {
                        img2Byte |= img1Bit << j;
                    }
                }
            }
        }
        if (mask[i] == 0xff) {
            mergedImage[i] = img1Byte;
        }
        else {
            mergedImage[i] = img2Byte;
        }
    }
    return mergedImage;
}
