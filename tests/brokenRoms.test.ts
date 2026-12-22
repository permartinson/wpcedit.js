/**
 * Files that aren't WPC ROMs, and ROMs with errors in them. The library may
 * find less in them, or refuse them with a WpcEditError, but it must never
 * throw another error or go on forever.
 */
import { describe, expect, test } from "vitest";
import { WPCEdit, WpcEditError } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { makeRandom } from "./helpers/random.js";
import { romFiles, readRom } from "./helpers/roms.js";

const { below, bytes } = makeRandom(1);
const ROUNDS = 8;

/** Ways to break a ROM. */
const damage: [kind: string, breakRom: (rom: Uint8Array) => void][] = [
  [
    "random bytes",
    (rom) => {
      for (let i = 0; i < 2000; i++) {
        rom[below(rom.length)] = below(256);
      }
    },
  ],
  [
    "random bytes in the fixed area, where the code is",
    (rom) => {
      for (let i = 0; i < 1000; i++) {
        rom[rom.length - 1 - below(0x8000)] = below(256);
      }
    },
  ],
  [
    "random bytes in the tables",
    (rom) => {
      const { fontTable, graphicsTable, fonts, strings } = WPCEdit.load(rom);
      const stringTables = strings.tables();
      const tables = [
        ...(fonts.length > 0 ? [fontTable, graphicsTable, fonts[below(fonts.length)]] : []),
        stringTables[below(stringTables.length)],
      ].filter(({ address }) => address >= 0);
      for (const { address } of tables) {
        rom.set(bytes(20), address + below(300));
      }
    },
  ],
  [
    "an empty part",
    (rom) => {
      const start = below(rom.length);
      rom.fill(below(2) * 0xff, start, start + below(0x20000));
    },
  ],
  [
    "pages that have changed places",
    (rom) => {
      const page = rom.slice(0x4000, 0x8000);
      const other = 0x4000 * below(rom.length / 0x4000);
      rom.copyWithin(0x4000, other, other + 0x4000);
      rom.set(page, other);
    },
  ],
];

/** Loads the ROM, or gives undefined if the library refuses it in the right way. */
function loadOrRefuse(data: Uint8Array): Rom | undefined {
  try {
    return WPCEdit.load(data);
  } catch (error) {
    expect(error).toBeInstanceOf(WpcEditError);
    expect(error).toHaveProperty("code", "not-a-wpc-rom");
    return undefined;
  }
}

function useEverything(rom: Rom) {
  for (const font of rom.fonts) {
    for (const [index] of font) {
      font.info(index);
    }
  }
  [...rom.fullFrames].forEach((_, index) => rom.fullFrames.info(index));
  rom.strings.toJSON();
  rom.space.summary();
}

/** Changes that may be refused, but only with a WpcEditError. */
function changeThings(rom: Rom) {
  const [font] = rom.fonts;
  const string = rom.strings.tables()[0]?.entries[0];
  const image = rom.fullFrames.get(0);
  const changes = [
    () => image && rom.fullFrames.edit(0, image),
    () => image && rom.fullFrames.add(image),
    () => font && font.edit(font.indices[0], font.glyph(font.indices[0])!),
    () => string && rom.strings.edit(string, "A"),
    () => rom.strings.add("HELLO", 1),
    () => rom.checksum.update(10),
  ];
  for (const change of changes) {
    try {
      change();
    } catch (error) {
      expect(error).toBeInstanceOf(WpcEditError);
    }
  }
}

describe("a file that isn't a WPC ROM", () => {
  test.each([0, 1, 1000, 0x3ffff, 0x40001, 0x200000])("of %i bytes is refused", (length) => {
    expect(loadOrRefuse(new Uint8Array(length))).toBeUndefined();
  });

  test.each([0x20000, 0x40000, 0x80000, 0x100000])("with %i random bytes is refused", (length) => {
    expect(loadOrRefuse(bytes(length))).toBeUndefined();
    expect(loadOrRefuse(new Uint8Array(length).fill(0xff))).toBeUndefined();
  });

  test.each([undefined, null, "text", [1, 2], new ArrayBuffer(0x40000), new Uint16Array(0x40000)])(
    "is refused if it isn't bytes",
    (data) => {
      expect(loadOrRefuse(data as Uint8Array)).toBeUndefined();
    },
  );
});

describe.skipIf(romFiles.length === 0)("a ROM", () => {
  const [name] = romFiles;

  test("that is cut off is refused, or read as far as it goes", () => {
    const data = readRom(name);
    for (const length of [0x10000, 0x20000, 0x40000, data.length / 2, data.length - 1]) {
      for (const part of [data.slice(0, length), data.slice(data.length - length)]) {
        const rom = loadOrRefuse(part);
        if (rom !== undefined) {
          useEverything(rom);
        }
      }
    }
  });

  test.each(damage)(
    "with %s never gives an unexpected error",
    (_, breakRom) => {
      for (let round = 0; round < ROUNDS; round++) {
        const data = readRom(romFiles[round % romFiles.length]);
        breakRom(data);
        const rom = loadOrRefuse(data);
        if (rom !== undefined) {
          useEverything(rom);
          changeThings(rom);
        }
      }
    },
    60_000,
  );
});
