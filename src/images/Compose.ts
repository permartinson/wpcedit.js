import { DMD_HEIGHT, DMD_WIDTH } from "../decoding/display.js";

/**
 * Draws a font or sprite image (width x height, rows of Math.ceil(width / 8)
 * bytes) into a 128 x 32 full frame image at (xOffset, yOffset). The parts
 * outside the full frame are cut off. Changes and returns fullFrameImage.
 */
export function placeInFullFrame(
  image: Uint8Array,
  width: number,
  height: number,
  xOffset: number,
  yOffset: number,
  fullFrameImage: Uint8Array,
): Uint8Array {
  const vsByteWidth = Math.ceil(width / 8); // The size of the VS image, rounded up to full bytes
  // The bits will be moved this amount within the destination bytes (0-7, also when xOffset is negative):
  const bitOffset = ((xOffset % 8) + 8) % 8;
  const rowBytes = DMD_WIDTH / 8;

  // Calculate how many bytes the VS image will need when the offset has been applied:
  const bytesPerRow = Math.ceil((bitOffset + width + 1) / 8);
  const vsImageLength = bytesPerRow * height;

  // Masks values for merging the fullframe image with the VS image
  const startMask = 0xff >> (8 - bitOffset);
  const endBits = (bitOffset + width) % 8; // The number of bits used in the last byte of a row (0 = all 8)
  const endMask = (0xff << endBits) & 0xff;

  for (let i = 0; i < vsImageLength; i++) {
    const col = i % bytesPerRow;
    const row = Math.floor(i / bytesPerRow);

    // References to the original bytes in the VS image:
    const prevByteIndex = vsByteWidth * row + (col - 1);
    const thisByteIndex = vsByteWidth * row + col;

    // Calculate the byte position in the fullframe image that will be written over by the new bytes:
    const destXPos = Math.floor(xOffset / 8) + col;
    const destYPos = yOffset + row;
    const destPos = destYPos * rowBytes + destXPos;

    // Cut off the parts that are outside the full frame image. Without this, a byte past the
    // right edge would be written at the start of the next row.
    if (destXPos < 0 || destXPos >= rowBytes || destYPos < 0 || destYPos >= DMD_HEIGHT) {
      continue;
    }

    // Store the original value of that byte so that we can merge them:
    const sourceByte = fullFrameImage[destPos];
    let mergeByte = sourceByte & startMask; // removing the bits that should contain the VS image

    // Figuring out the new byte values, after the offset has been applied:
    let prevByte = 0x00;
    let thisByte = 0x00;

    // Move the bits to their new position:
    if (col > 0) {
      prevByte = (image[prevByteIndex] >> (8 - bitOffset)) & 0xff;
      mergeByte = 0x00; // Only merge with the fullframe image if it is the first byte in the line
    }
    if (col < bytesPerRow) {
      thisByte = (image[thisByteIndex] << bitOffset) & 0xff;
      thisByte = (mergeByte + thisByte) & 0xff;
    }
    let destByte = prevByte + thisByte; // Combine the bytes

    // Remove the last bits and merge with the fullframe image:
    if (col == bytesPerRow - 1) {
      destByte = destByte & (0xff >> (8 - endBits));
      destByte = destByte + (sourceByte & endMask);
    }
    // Store the byte back into the fullframe image:
    fullFrameImage[destPos] = destByte;
  }
  return fullFrameImage;
}

/**
 * Puts img2 on top of img1: pixels where mask is 0xFF come from img1, the
 * rest from img2. Where flags are set, the xor bits invert or keep the
 * pixels of img1. Returns a new image.
 */
export function mergePlanes(
  img1: Uint8Array,
  img2: Uint8Array,
  mask: Uint8Array,
  xor: Uint8Array,
  flags: Uint8Array,
): Uint8Array {
  // make sure the data stays within bounds if the planes would have different sizes (though they SHOULD always be the same):
  const imageSize = Math.min(img1.length, img2.length);

  const mergedImage = new Uint8Array(imageSize);
  for (let i = 0; i < imageSize; i++) {
    const img1Byte = img1[i];
    let img2Byte = img2[i];
    if (flags[i] > 0) {
      // if it got an xor flag, loop the byte and apply it
      for (let j = 0; j < 8; j++) {
        const xorBit = (xor[i] >> j) & 0x01;
        const flagBit = (flags[i] >> j) & 0x01;
        const img1Bit = (img1Byte >> j) & 0x01;
        if (flagBit) {
          if (xorBit) {
            // XOR flag <and> XOR bit then flip bit from previous display
            img2Byte |= (~img1Bit & 0x01) << j;
          } else {
            // XOR flag <and NOT> XOR bit, then treat it as a skip
            img2Byte |= img1Bit << j;
          }
        }
      }
    }
    if (mask[i] == 0xff) {
      mergedImage[i] = img1Byte;
    } else {
      mergedImage[i] = img2Byte;
    }
  }
  return mergedImage;
}
