/**
 * WpcEditError: every error has a code, so that a program can tell them apart.
 * Tests that need ROM files are skipped when they are missing.
 */
import { describe, expect, test } from "vitest";
import { DmdImage, unescapeText, WPCEdit, WpcEditError } from "../src/WPCEdit.js";
import { hasRom, loadRom } from "./helpers/roms.js";

/** The code of the error that `action` throws. */
function codeOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    if (error instanceof WpcEditError) {
      return error.code;
    }
    throw error;
  }
  return "no error";
}

const pixels = (width: number, height: number) => new Uint8Array(width * height).fill(1);

describe("WpcEditError", () => {
  test("is an Error with a name, a code and a message", () => {
    const error = new WpcEditError("not-found", "There is no image 7.");
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toBe("WpcEditError: There is no image 7.");
    expect(error.code).toBe("not-found");
  });

  test("tells what is wrong with a file, a text and an image", () => {
    expect(codeOf(() => WPCEdit.load(new Uint8Array(10)))).toBe("not-a-wpc-rom");
    expect(codeOf(() => WPCEdit.load(new Uint8Array(0x40000)))).toBe("not-a-wpc-rom");
    expect(codeOf(() => unescapeText("\\q"))).toBe("invalid-text");
    expect(codeOf(() => DmdImage.fromBmp(new Uint8Array(100)))).toBe("invalid-bmp");
    const small = DmdImage.fromPixels(8, 8, pixels(8, 8));
    expect(codeOf(() => WPCEdit.encodeFullFrame(small))).toBe("invalid-image");
  });
});

const file = "mm_g11.1_0.rom";

describe.skipIf(!hasRom(file))("the codes of refused changes", () => {
  test("strings", () => {
    const rom = loadRom(file)!;
    const [entry] = rom.strings.table("game", 0)!.entries;
    const tooLong = "A".repeat(entry.maxLength + 1);
    expect(codeOf(() => rom.strings.edit(entry, tooLong))).toBe("does-not-fit");
    expect(codeOf(() => rom.strings.edit(entry, new Uint8Array(1)))).toBe("invalid-text");
    expect(codeOf(() => rom.strings.move(entry, rom.size))).toBe("invalid-address");
    expect(codeOf(() => rom.strings.add("A", 9999))).toBe("no-free-space");
    expect(rom.isModified).toBe(false);
  });

  test("images", () => {
    const rom = loadRom(file)!;
    const image = DmdImage.fromPixels(128, 32, pixels(128, 32));
    expect(codeOf(() => rom.fullFrames.edit(99999, image))).toBe("not-found");
    expect(codeOf(() => rom.fullFrames.move(0, 1))).toBe("invalid-address");
    expect(codeOf(() => rom.fonts[0].add(DmdImage.fromPixels(8, 40, pixels(8, 40))))).toBe(
      "invalid-image",
    );
    expect(rom.isModified).toBe(false);
  });
});
