# WPCEdit.js

WPCEdit.js is a JavaScript library that reads ROM files of Williams WPC pinball games. It decodes the DMD graphics (full frame images, fonts and sprites) and calculates and writes checksums. It is a port of the Windows app WPC Edit, released by Garrett Lee in 2004. The idea is to provide a foundation for new apps, or for scripts that extract the contents of a ROM.

The original code for WPC Edit was published at https://github.com/lucky01/wpcedit.

The web app [WPC Edit](https://permartinson.github.io/wpcedit) is built on this library ([source](https://github.com/permartinson/wpcedit)).

## Disclaimer

This software provides mechanisms for viewing and editing the contents of certain pinball machine ROM images. It is up to you to determine if this software can be used without violating any agreements that prohibits you from using this software. For example there may have been an agreement you agreed to when you obtained the ROM image. Additionally, you may be bound to an implicit agreement if your pinball machine came with a manual. The back cover of the manual may contain verbage that may make the use of this software a violation of the agreement.

## Installation

```
npm install wpcedit
```

```javascript
import { WPCEdit } from "wpcedit";
```

The library runs in browsers and in Node.js. It has no dependencies.

## Quick start

```javascript
import { readFileSync, writeFileSync } from "node:fs";
import { WPCEdit } from "wpcedit";

const rom = WPCEdit.load(new Uint8Array(readFileSync("mm_g11.1_0.rom")));

// Every full frame image as a BMP file
for (let i = 0; i < rom.fullFrames.count; i++) {
  writeFileSync(`frame-${i}.bmp`, rom.fullFrames.get(i).toBmp());
}

// Every glyph in font 2
for (const [index, glyph] of rom.fonts[2]) {
  if (glyph) writeFileSync(`font2-${index}.bmp`, glyph.toBmp());
}
```

## API

### `WPCEdit`

- `WPCEdit.load(data)`: reads a ROM file (a `Uint8Array` of 256 KB, 512 KB or 1 MB) and returns a `Rom`. The data is copied, so the array you pass in is never changed. Throws an `Error` if the data isn't a WPC ROM. Several ROMs can be open at the same time.
- `WPCEdit.placeInFrame(glyph, x, y, background?)`: draws a glyph or sprite into a 128 x 32 full frame at (x, y) and returns a new `DmdImage`. Without a background the frame is empty. Parts outside the frame are cut off.
- `WPCEdit.mergePlanes(frame, other)`: shows the full frame `other` on top of `frame`, the way the game does, using the mask and XOR data of `other` (see below). Returns a new `DmdImage`.
- `WPCEdit.verbose`: set to `true` to log what the library does to the console. Slow; for debugging.

### `Rom`

- `rom.fullFrames.count`: the number of full frame images. The graphics table has no length in the ROM, so it ends at the first entry that isn't a valid image.
- `rom.fullFrames.get(index)`: the full frame image at the index as a `DmdImage`, or `null` if it can't be decoded. `rom.fullFrames` can also be used in a `for...of` loop.
- `rom.fonts`: an array with one `Font` per font or sprite table.
- `rom.checksum`: the checksum, see below.
- `rom.size`: the size of the ROM in bytes.
- `rom.isModified`: `true` if the ROM has changed since it was loaded.
- `rom.revert()`: goes back to the ROM as it was loaded.
- `rom.toBytes()`: a copy of the ROM data, for example to save it to a file.

### `Font`

A table of font glyphs or sprites. Each glyph has an index (usually its character code), and a table only holds some indices.

- `font.index`: the index of the table in `rom.fonts`.
- `font.address`: the ROM address of the table, or -1.
- `font.indices`: the glyph indices the table holds.
- `font.glyph(index)`: the glyph as a `DmdImage`, or `null` if the table doesn't hold it or it can't be decoded.
- `for (const [index, glyph] of font)`: goes through all glyphs in the table.

### `rom.checksum`

- `stored`: the checksum stored in the ROM.
- `calculated`: the checksum calculated from the ROM data.
- `isValid`: `true` if they match.
- `delta`: the fixup bytes that make the checksum come out right.
- `update(version, force = false)`: finds a new checksum and delta and writes them to the ROM. The low byte of the checksum is the game's version number, written as decimal digits in hex: pass `12` for version 1.2. Returns 1 if the ROM changed, 0 if the checksum was already correct for that version (unless `force` is true), and -1 if no checksum was found.
- `disable()`: sets the delta to 0x00FF, which turns off the checksum test (and some other startup tests) in the game. Returns 1 if the ROM changed, otherwise 0. When the modified ROM is ready, write a correct checksum with `update()`, so that the game warns you about errors.

`update()` and `disable()` change the ROM: `rom.isModified` becomes `true`, and `rom.toBytes()` gives the new data.

## Images

Every image is a `DmdImage`:

- `width`, `height`: the size in pixels. Full frames are 128 x 32.
- `planes`: the pixels as an array of planes, see below. Most images have one plane. Bi-color sprites have two.
- `mask`, `xor`, `xorFlags`: how the image is drawn on top of another, see below. `null` for fonts and sprites, which have no such data.
- `encoding`: the encoding (or header) byte of the image in the ROM.
- `address`: the ROM address of the image.
- `pixel(x, y, plane = 0)`: 1 if the pixel is lit, otherwise 0.
- `toPixels(plane = 0)`: one byte (0 or 1) per pixel, row by row from the top left. Pixel (x, y) is at `y * width + x`.
- `toBmp({ inverted, plane })`: a complete 1-bit BMP file in the image's own size. Lit pixels are white, unlit black, or the other way around with `inverted: true`.

### Planes

A plane is a `Uint8Array` with one bit per pixel, like the DMD hardware. Each row takes `Math.ceil(width / 8)` bytes (`image.bytesPerRow`), and pixel x of a row is bit `x % 8` of byte `x >> 3`: the lowest bit is the leftmost pixel.

The DMD shows four shades by showing two planes in turn, and the games often use two full frame images after each other for that. A bi-color sprite holds both of its planes: `planes[0]` and `planes[1]`.

### Mask and XOR

Some full frame images are only meant to be drawn on top of the image already on the display. They use two kinds of data, both laid out like a plane:

- `mask`: a byte of 0xFF means the 8 pixels come from the image below.
- `xorFlags` and `xor`: where a bit in `xorFlags` is set, the pixel depends on the image below. If the same bit in `xor` is set, the pixel below is inverted; otherwise it is kept.

`WPCEdit.mergePlanes(below, image)` does this for you. For an image without mask or XOR data these are all zeros, and the result is the image itself.

### Rendering

A minimal example that draws an image on a canvas, two pixels per DMD dot:

```javascript
function draw(canvas, image, scale = 2) {
  canvas.width = image.width * scale;
  canvas.height = image.height * scale;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "orange";
  const pixels = image.toPixels();
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (pixels[y * image.width + x]) ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
}
```

## Upgrading from 0.x

1.0 replaces the old static API. Instead of `WPCEdit.setRom(data)` and moving around with `next()` and `prev()`, load the ROM and ask for the image you want:

| 0.x | 1.0 |
|---|---|
| `WPCEdit.setRom(data)` | `const rom = WPCEdit.load(data)` |
| `fullFrameImage.getPlaneAt(i)` | `rom.fullFrames.get(i)` |
| `fullFrameImage.maxImageIndex` | `rom.fullFrames.count` |
| `variableSizedImage.getImageAt(table, i)` | `rom.fonts[table].glyph(i)` |
| `variableSizedImage.indexMap` | `rom.fonts.map((font) => font.indices)` |
| `variableSizedImage.placeInFullFrame(plane, x, y, frame)` | `WPCEdit.placeInFrame(glyph, x, y, background)` |
| `fullFrameImage.mergePlanes(img1, plane2)` | `WPCEdit.mergePlanes(below, image)` |
| `WPCEdit.checksum` | `rom.checksum` |
| `plane.image`, `plane.flags`, `plane.type` | `image.planes[0]`, `image.xorFlags`, `image.encoding` |

`xOffset`, `yOffset` and `tableAddress` of the old planes are gone. The offsets were never a position: they came from how WPC Edit scrolls images larger than the display, and they were always 0 in practice. The table address is `font.address`.

## Development

```
npm install
npm run build       # build dist/ from scratch (also run by npm pack / npm publish)
npm run typecheck
npm run lint
npm test            # facit tests, see below
npm run test:update # regenerate the facit after an intended change
npm run test:coverage  # which parts of src/ the tests run (report in coverage/)
npm run check       # typecheck, lint, tests and build; exit code 0 = OK
```

`npm run check` also runs on GitHub for every push and pull request (`.github/workflows/check.yml`). The facit tests are skipped there, because the ROM files are not on GitHub.

To run `npm run check` with your ROM files before every push, turn on the git hook in `.githooks/` once with `npm run hooks:on`. Turn it off again with `npm run hooks:off`.

### Facit tests

The tests decode every font glyph and full frame image in a set of ROM files and compare fingerprints of the results with the saved files in `tests/facit/`. This makes it safe to refactor: any change in the decoded output shows up as a failing test.

ROM files are copyrighted and are not part of the repository. Put your ROM files in a `roms/` folder in the project root (it is ignored by git), or set `WPCEDIT_ROMS` to another folder. ROMs that are not present are simply skipped. See `tests/facit/README.md` for the ROMs the facit was made from.

## License

WPCEdit.js is released as public domain, just like the original WPC Edit by Garrett Lee.