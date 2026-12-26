import type { DmdImage, PixelOptions } from "./DmdImage.js";
import { WpcEditError } from "../WpcEditError.js";

/** The size of an image in pixels. */
interface Size {
  readonly width: number;
  readonly height: number;
}

/** True if two images have the same size and the same pixels in every plane. */
export function samePlanes(a: DmdImage | null, b: DmdImage | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.planes.length === b.planes.length &&
    a.planes.every((plane, i) => plane.every((byte, j) => byte === b.planes[i][j]))
  );
}

/** Packs pixels (one value each) into planes and a mask. Throws if they don't fit the size. */
export function packPixels(size: Size, pixels: ArrayLike<number>, options: PixelOptions) {
  const { width, height } = size;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new WpcEditError("invalid-image", `${width} x ${height} is not an image size.`);
  }
  checkLength(size, pixels, "The image");
  const planes = [packPlane(size, pixels)];
  if (options.plane1 !== undefined) {
    checkLength(size, options.plane1, "Plane 1");
    planes.push(packPlane(size, options.plane1));
  }
  if (options.mask === undefined) {
    return { planes, mask: null };
  }
  checkLength(size, options.mask, "The mask");
  const mask = packMask(size, options.mask);
  if (!mask.some((byte) => byte !== 0)) {
    return { planes, mask: null };
  }
  // The game writes nothing where the image is transparent.
  const visible = planes.map((plane) => plane.map((byte, i) => (mask[i] ? 0 : byte)));
  return { planes: visible, mask };
}

function checkLength({ width, height }: Size, values: ArrayLike<number>, what: string) {
  const count = width * height;
  if (values.length !== count) {
    throw new WpcEditError(
      "invalid-image",
      `${what} has ${values.length} values, but a ${width} x ${height} image has ${count} pixels.`,
    );
  }
}

function packPlane({ width, height }: Size, values: ArrayLike<number>): Uint8Array {
  const bytesPerRow = Math.ceil(width / 8);
  const plane = new Uint8Array(bytesPerRow * height);
  for (let i = 0; i < values.length; i++) {
    const x = i % width;
    if (values[i]) {
      plane[Math.floor(i / width) * bytesPerRow + (x >> 3)] |= 1 << (x & 7);
    }
  }
  return plane;
}

/** Packs a mask: 0xFF for 8 transparent pixels. Throws if only some of the 8 are. */
function packMask(size: Size, values: ArrayLike<number>): Uint8Array {
  const { width } = size;
  const bytesPerRow = Math.ceil(width / 8);
  return packPlane(size, values).map((transparent, i) => {
    const first = (i % bytesPerRow) * 8;
    const pixelCount = Math.min(8, width - first);
    if (transparent !== 0 && transparent !== 0xff >> (8 - pixelCount)) {
      const row = Math.floor(i / bytesPerRow);
      throw new WpcEditError(
        "invalid-image",
        `The mask covers 8 pixels at a time, but pixels ${first}-${first + pixelCount - 1} in row ${row} are partly transparent.`,
      );
    }
    return transparent === 0 ? 0x00 : 0xff;
  });
}
