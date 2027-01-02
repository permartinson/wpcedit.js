# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.16.0] - 2027-01-02

### Added
- `rom.imageLists`: finds lists of images that were added to a ROM outside the game's own table, such as those from WPCLab, and changes the images in them. `imageListHeader()` makes the header that they are found by.
- `rom.fullFrames.append()`: adds full frame images after the last one, with numbers of their own, by moving the graphics table to free space and making it longer. The old table stays where it was. Every other change that gives the ROM another number of full frame images is still refused. It works in the games whose code checks the number of an image, most of them from the middle of 1993 and later, if a page has room for the longer table.
- `rom.space.release()`: counts an area as free, such as the place of a table that was moved. Nothing does it by itself: the library can't know that no code uses the place, so it is for when there is no other room.

## [1.15.0] - 2027-01-02

### Added
- `rom.adjustments.add()`: adds an adjustment to the service menu, with a name and words or numbers to choose from, in all languages. `rom.adjustments.free` is how many more the game has room for in its memory, and `rom.adjustments.memoryAddress(number)` where it keeps the value of one of its own. String tables can only grow in this way: every other change that gives a table another number of strings is still refused.
- `rom.adjustments.extend()`: gives an adjustment that the game has another name, more choices, or both. It also works in games that have no room for more adjustments.
- The error codes `invalid-adjustment` and `too-many-adjustments`.

## [1.14.0] - 2026-12-29

### Added
- `otherPointerAddresses` in `RomString`: for a `code` string that the game's code loads in more than one place, where the other addresses are.

### Changed
- `rom.checksum.update(version)` throws `invalid-version` if the version isn't a whole number from 0 to 99. It wrote another version before: 00 for 100, and ff for -1.

### Fixed
- `rom.strings.move()` can move a string that the game's code loads in more than one place, and changes all of them. It threw `would-lose-data` for "GREG MCKAY" in Dirty Harry, so that name couldn't be longer.
- Addams Family Values has its name, number, version, high scores, scores, adjustments, sound calls, lamps, switches and solenoids. They were missing, since the game has no adjustments of its own and no flashers.
- Hot Shot Basketball has its high scores, and its adjustments show scores as the game does. The code that shows a score is in the ROM twice, which the library didn't expect.
- `rom.fullFrames.info(index).room` is right also when the first change of the ROM is an `edit()` with the option `encodings`. It was the size of the new image, so the old one didn't fit there any more.
- An image with a mirrored upper half that starts at the very end of the ROM, which only a damaged ROM can have, gives no image instead of an internal error.

## [1.13.0] - 2026-12-28

### Added
- `rom.lamps`, `rom.switches`, `rom.solenoids` and `rom.illumination`: what is connected to the machine, with the names and numbers of the service menu. A switch also has `isNormallyClosed`, for those that open when a ball is there, the position of the game's code for it, and the number that the code gets.
- `rom.scores.addressOf(number)`: the position of a score in the ROM.
- `rom.space` knows these tables, as `hardwareTable`. They were `unknown` before. The free space is the same.
- The snapshot files have a new section, "Hardware". In the rest of them only the number of used and unknown bytes changes, by the size of the tables.

## [1.12.0] - 2026-12-27

### Added
- `rom.buttonCodes`: the codes that the player can enter with the buttons, for example to show a hidden greeting. Each has its numbers, how it is stored, and where the game's code goes on when it has recognized the code. The ROM doesn't tell which buttons, or what the code does.
- `rom.space` knows the tables with codes, as `codeTable`. They were `unknown` before. The free space is the same.
- The snapshot files have a new section, "Button codes". In the rest of them only the number of used and unknown bytes changes, by the size of the tables.

## [1.11.0] - 2026-12-27

### Added
- `rom.expand(size)`: makes the ROM larger, up to 1 MB, with new pages of free space for images, fonts and code. The game finds everything at the same addresses as before, but the positions in the file get higher. A machine needs a larger chip for the ROM, and PinMAME can't run it.
- `rom.expandableTo`: the sizes that the ROM can get.
- The error code `invalid-size`, from `rom.expand()`.

### Changed
- `rom.revert()` also goes back to the size that the ROM had when it was loaded.
- `rom.checksum.calculated` leaves out the new pages of an expanded Harley-Davidson or SlugFest, since these two games do. No change for other ROMs.

### Fixed
- Medieval Madness 1.09b and 1.09c can be loaded. The page numbers that the game uses are worked out from the size of the ROM, and not read from its first byte, which is something else in these two. No change for the other ROMs.

## [1.10.0] - 2026-12-27

### Added
- `rom.soundCalls`: the table of sound calls, which tells which tracks in the sound ROMs the game plays, by number. `edit()` makes a call play another track.
- `rom.space` knows the table and its lists, as `soundTable`. They were `unknown` before. The free space is the same.
- The error code `invalid-track`, from `rom.soundCalls.edit()`.
- The snapshot files have a new section, "Sound calls". In the rest of them only the number of used and unknown bytes changes, by the size of the table and its lists.

## [1.9.0] - 2026-12-26

### Added
- `font.addGlyphs(glyphs)`: gives a font glyphs with new numbers, for example Å, Ä and Ö or the letters of another language. The font is moved, with all its glyphs, to another page if its own has no room.
- `font.planGlyphs(glyphs)`: tells if the glyphs can be added, where the font would be then and how many bytes it takes, without changing anything.
- The error codes `invalid-index` and `too-many-glyphs`, from these two methods.

## [1.8.0] - 2026-12-24

### Added
- `rom.addresses`: translates between positions in the ROM file and the addresses that the game's code uses, `toGame()` and `toFile()`. `format()` writes an address as `22:640d`, page and address, always in the same way.
- `rom.readTable(address)`: reads a table in the format that the system code of all games uses, with where it starts and ends, and its entries.
- `rom.scores`: the table of scores that the game gives for hits and events, by number. `edit()` changes one. The ROM doesn't tell what each is for.
- `rom.patch(address, { expected, bytes })`: writes bytes over others, but only if the ones there now are the expected ones, so that a change for one version of a game is never written to another. Otherwise it throws the new code `unexpected-bytes`.
- `rom.space.add(bytes, page)`: writes code or other bytes in free space, known as `added` also when the saved ROM is loaded again.
- `rom.space` knows the table of scores, as `scoreTable`. It was `unknown` before. The free space is the same.
- The snapshot files have a new section, "Scores". In the rest of them only the number of used and unknown bytes changes, by the size of the table of scores.

### Changed
- The library has a `LICENSE` file, with the ISC license that `package.json` already named. The README said public domain, which is true for the original WPC Edit. Versions that are already published aren't affected.
- The disclaimer in the README tells what the license doesn't cover: the contents of the ROM images.

## [1.7.0] - 2026-12-23

### Added
- `rom.adjustments`: the adjustments in the service menu, and the values they have after a factory reset. `game` has the game's own and `standard` the ones that all games have. Each has its name, default value, lowest and highest value, step and the names of its choices, and `format()` shows a value as the menu does, for example `MEDIUM`, `15 MINUTES`, `OFF` or `50,000,000`. `defaultDependsOn` and `defaultVariants` tell when the default value is different in some countries. The adjustments can't be changed yet.
- The snapshot files have a new section, "Adjustments". The rest of them is unchanged.

### Fixed
- All string tables of League Champ are found: 45 instead of 21, with 3,777 strings instead of 2,715. The list of tables ended at a group that no code loads directly. Now such a group is one of the tables when the code loads a later one, and its `codeAddress` is -1. In the snapshot files only League Champ changes, and more of it is `used`.

## [1.6.0] - 2026-12-23

### Added
- `rom.game`: the name, number and version of the game, as in its service menu. `editName()` and `editVersion()` change the name and the version. The version is the one that the game shows, which in 27 of the 59 tested ROMs isn't the one in the checksum.
- `rom.highScores`: the champion and high scores 1-4 that the game starts with after a factory reset, with initials, whole scores and the highest score that each place can have. `edit()` and `editAll()` change them, in every list that the game has for different countries. `variants` has the scores that some games use in some countries.
- The codes `invalid-score` and `invalid-version` of `WpcEditError`.
- The snapshot files have a new section, "Game". The rest of them is unchanged.

### Changed
- `rom.checksum.update()` can be called without a version, and then keeps the one that the checksum has.

### Fixed
- The documentation of `rom.checksum.update()` said that the game always shows the version in the checksum. Games with a version such as 1.0 or 1.09 don't: use `rom.game.editVersion()`.

## [1.5.0] - 2026-12-22

### Added
- Games with a segment display instead of a dot matrix display can be loaded: Funhouse, Harley-Davidson and The Machine: Bride of Pin-Bot were tried. They have no fonts and no full frame images, so `rom.fonts` is empty, `rom.fullFrames.count` is 0, and `rom.fontTable` and `rom.graphicsTable` have -1. Strings, free space and the checksum work as in other games. A ROM without code that looks up fonts is taken for such a game only if it has the function that looks up strings. Three snapshot files are new.
- ROMs of 128 KB can be loaded (Harley-Davidson).

### Fixed
- Full frame images in encoding 0x03, the lengths of runs of pixels, are decoded. The list of images ended at the first one, so Black Rose had 164 full frame images and now has 336.
- Full frame images are read the way the game stores them, which the library finds in the game's own drawing code. It took for granted that every image starts with a plain type byte. Tales of the Arabian Nights scrambles that byte (12 images were found, now 1,408). Slugfest (20, now 211), Terminator 2 (9, now 182) and Gilligan's Island (0, now 294) have no type byte. The Party Zone (62, now 241) and Junk Yard `jy_cpu.03` (images 12-18 were noise) have images of both kinds. `edit()` and `add()` write the images the same way. In games with both kinds, `move()` refuses to point an image to one of the other kind, since the game would draw noise. In the snapshot files only Junk Yard `jy_cpu.03` changes.
- 22 full frame images in Doctor Who, where the game mirrors the upper half to the lower half (type 0x04), were wrong.
- Up to 5 images at the end of the list that were other data are gone in Indianapolis 500 (1,219, now 1,214), The Getaway (387, now 386) and The Addams Family Gold (438, now 437).
- `rom.fullFrames.edit()` and `add()` don't write encodings that the game has no code for, even if some of the ROM's own images have them, and `rom.fullFrames.encodings` doesn't list them. In Road Show, two images that the game can't draw are in 0x04, so many changed images came out in 0x04 and didn't show.
- The list of font tables ends where another table begins. Tables that were other data are gone in Black Rose (122 font tables, now 22), Star Trek: The Next Generation (115, now 63), Hurricane (66, now 29) and Slugfest (73, now 71).
- Font tables are read the way the game reads them, so that every character in all games can be decoded. Tables that were empty now have their sprites (for example tables 28 and 38 in Medieval Madness), characters that were other data are gone (one in table 41 in Cirqus Voltaire), and a table that can't be read no longer ends the list: White Water has 32 tables (18 before), Corvette 46 (24), No Good Gofers 44 (30) and Twilight Zone 9.4H 30 (29). In the snapshot files those fonts change, and `used` for them and Dirty Harry.
- `WPCEdit.load()` throws a `WpcEditError` (`not-a-wpc-rom`) for something that isn't a `Uint8Array`, such as null, an array or an `ArrayBuffer`. It threw a `TypeError`, or went on with a text.
- `WPCEdit.encodeFullFrame()`, and with it `edit()` and `add()`, could write a full frame image in 0x0A or 0x0B that the game drew wrong: some games take a count of 0 for 256 when its bits start at the last bit of a byte. It showed in about 1 of 20 images with more than 255 bytes in a row to write or skip, in the games that have these encodings (Corvette and Dirty Harry were tried). Now 0 is always one of the common values when it is used.
- `DmdImage.fromBmp()` throws a `WpcEditError` (`invalid-bmp`) for a file that ends in the middle of its colours, or says that it has more than there can be. It threw a `RangeError`.
- `WPCEdit.load()` copies a Node.js `Buffer` as well. The ROM used to share its bytes with the buffer, so changes were made in the buffer too, and `revert()` and `space` did not know the original. `new Uint8Array(buffer)`, as in the README, always worked.

## [1.4.0] - 2026-12-22

### Added
- `WpcEditError`, the class of every error the library throws on purpose, with a `code` such as `does-not-fit` or `no-free-space`, so that a program doesn't have to look at the message. It extends `Error`, and the messages are the same as before except one (see Changed), so existing code works as it did. The codes are listed in the README.
- The types `GlyphInfo`, `GlyphUsage`, `FullFrameInfo`, `FullFrameEditOptions` and `WpcEditErrorCode` are exported.

### Changed
- The code is reorganised by what it does (`rom/`, `tables/`, `decoding/`, `encoding/`, `images/`, `strings/`, `space/`) and cleaned up: shorter functions and files, clearer names, no unused code. The output is unchanged. Only `dist/WPCEdit.js` is a documented entry point; other paths in `dist/` have moved.
- `WPCEdit.verbose` logs less: which tables are found and where, and why something is skipped.
- `rom.strings.edit()` and `add()` refuse text that is a WPCEdit marker with the same message as images do.

### Fixed
- Bi-color sprites with header 0xFF that are taller than the display (33 to 64 rows) had a wrong plane 0: it was read from (height - 32) rows too far down, so the picture was moved up and ended with bytes of the next sprite. Now plane 0 is read right after plane 1, like in lower sprites. In 41 ROMs 115 sprites in 12 games change (for example 37 in Terminator 2 and 12 in Fish Tales). Some font table entries in Black Rose and Star Trek: The Next Generation that point to other data than images change too.
- `rom.checksum.update()` returned -1 (no checksum found) for some changed ROMs: when the sum of all other bytes was above 64,770, since it forgot that the sum starts over at 0 after 0xFFFF, and often when the old delta was close to 0xFFFF, since it only tried higher ones. It now finds a checksum for every ROM and version.
- The published type definitions now have the documentation of every class, method and field, so that editors show it. It was removed when the package was built.

## [1.3.2] - 2026-12-07

### Security
- Development dependencies updated within their ranges (`cross-spawn` 7.1.2 and `minimatch` 11.0.10, used by ESLint), for advisories that `npm audit` reports since 1.3.1. Nothing in the published package changes.

### Fixed
- `font.edit()` refused many glyphs, saying the new bytes would change a `fontTable`: about a quarter of the glyphs in Cactus Canyon and every glyph tried in table 0 of Medieval Madness. `rom.space` counted a font table as 3 bytes per character, but the table has a 2-byte pointer per character (after the ranges, the 0x00, the height and the spacing), so the area covered the data of the first glyphs after it. Now it ends where the table ends, the same layout `DataParser` reads. In the snapshot files only the `# Space` section changes: a few bytes less `used` in every ROM, and up to 51 more `free` bytes in some pages of the two Junk Yard ROMs.

## [1.3.1] - 2026-12-02

### Fixed
- `rom.fullFrames.edit()` and `add()` only write an image in an encoding that the ROM's own full frame images have, since the game's code may not draw the others. Before, they took the smallest of all encodings the library can write, and a changed image in Junk Yard L-2 came out in 0x04, which no image of that ROM has: in WPC-EMU the game skipped it and kept the display as it was. Written in 0x01, as the original, it shows. Of the 11 test ROMs only Fish Tales, Dirty Harry and Junk Yard `jy_cpu.03` have 0x04 images. `options.encodings` still chooses others, and `add()` takes it too: `add(image, page?, { encodings })`. `rom.fullFrames.encodings` tells which encodings the ROM's own images have, as it was loaded (or after `rom.revert()`).

## [1.3.0] - 2026-11-30

### Added
- `WPCEdit.encodeFullFrame(image, options)`: encodes a full frame image the way the ROM holds it. It tries every encoding that can show the image (0x00, 0x01/0x02, 0x04/0x05, 0x08/0x09 and 0x0A/0x0B), checks each by decoding it with the library's own decoder, and returns the smallest, with the size of each in `candidates`. Bytes masked in `image.mask` (and XOR with the value 0, which leaves the display as it is) are skipped, which only 0x08-0x0B can do. XOR that flips pixels (0x06/0x07) and 0x03 are never written. Tested on every full frame image in 40 ROMs: drawn on an empty and a random display, each encoded image shows exactly the same as the original. Of the 41,008 images without pixel-flipping XOR, 79 % get smaller than in the ROM, 20 % the same size and 0.5 % larger (at most 42 bytes); 10 % fewer bytes in all.
- `DmdImage.fromPixels(width, height, pixels, { mask, plane1 })`: an image from one value per pixel, the layout `toPixels()` gives. The mask has one value per pixel too and must cover whole bytes (8 pixels from x = 0, 8, 16 …), since that is what the ROM can hold.
- `DmdImage.fromBmp(file, { inverted })`: an image from a BMP file with 1, 4, 8, 24 or 32 bits per pixel and at most two colours (the darker one is unlit). It reads what `toBmp()` writes: tested with every full frame image and glyph in 40 ROMs. A BMP has no transparency, so the image has no mask.
- `font.info(index)`: where a glyph is and how it is stored: `address`, `pointerAddress` (its 2-byte pointer in the table), `header` (0x00, 0xFD, 0xFE, 0xFF, another byte, or null for none), `width`, `height`, `size` in bytes, `plane1Address` (for 0xFE) and the two header `offsets`.
- `rom.fullFrames.info(index)`, `usages(index)`, `edit(index, image)`, `add(image, page?)` and `move(index, address)`: change full frame images like the strings. `edit()` encodes the image with `encodeFullFrame()` (keeping the current encoding when it is as small) and writes it where the image is, if it fits in the room the old image had; every image that shares the data changes too. `add()` writes an image in free space in any banked page (pages WPCEdit has written in come first) and `move()` points an image to it by changing its 3-byte pointer in the graphics table.
- `font.usages(index)`, `edit(index, image)`, `add(image)` and `move(index, address)` for glyphs and sprites. A glyph is written without a header when it has one plane and the table's height, otherwise with a 0x00 header, or 0xFF for two planes; the width and height may change (at most 128 x 32). `add()` writes in the page of the table, since glyph pointers are 2 bytes. Glyphs with an unknown header byte can't be changed.
- `add()` for images and glyphs uses the same marker as `rom.strings.add()`, and writes a 0x00 after the image unless it ends with one, so that a saved ROM is loaded with the area known as `added` (the marked area ends with 0x00, as for strings). ROMs changed with 1.2.0 load as before.
- The image changes throw, and change nothing, when the new bytes would change anything else the library knows (strings, tables, other images or glyphs; bytes that stay the same are fine, since some glyphs share their last bytes with the next one), when the result doesn't decode to the image, or when the library would find other images or glyphs than before. The last happens in a few ROMs where a font table the library finds overlaps the graphics table (Star Trek, Black Rose).

### Changed
- `rom.space` counts the exact size of each glyph (from `font.info()`), and plane 1 of 0xFE sprites, instead of four times the bitmap plus 8 bytes. In the snapshot files only the `# Space` section changes: less `used`, more `unknown` and in some pages up to 2.3 KB more `free` (Monster Bash). Running all 40 ROMs in WPC-EMU, the game's code still reads nothing in the free space.

### Fixed
- The `size` of a full frame image in encoding 0x04/0x05 or 0x0A/0x0B (a bit stream) was one byte too small: the byte that holds the last bits wasn't counted. In the 40 tested ROMs, the next image starts right after that byte. In the snapshot files only the `# Space` line changes for 3 of the 11 test ROMs (Fish Tales, Dirty Harry and Junk Yard `jy_cpu.03`: 597, 1,072 and 1 more bytes `used` and as many fewer `unknown`; `free` is unchanged).

## [1.2.0] - 2026-11-30

### Added
- Each string in `rom.strings` has `pointerAddress`: where the 2-byte WPC address that points to it is, in its table or right after the `LDX` of a `code` string. The JSON export has it too (format version unchanged, since the field is only added).
- `rom.strings.usages(entry)`: every string, in all tables, languages and sources, that points to the same place in the ROM. Texts that aren't translated point to the English string, so in the 40 tested ROMs 700-1,900 places are shared, many more than `sameAs` shows within one table.
- `rom.strings.edit(entry, text)`: writes new text where a string is, followed by 0x00, and fills the rest of its room (`maxLength`) with 0x00. It can't be longer than `maxLength`. Every string that shares the place changes too, and is returned.
- `rom.strings.move(entry, address)`: points one string to another place in the same page by changing its pointer, without changing any string bytes.
- `rom.strings.add(text, page)`: writes a new string in free space in a page and returns where, for `move()` to point a string to.
- `rom.strings.add()` writes an 8-byte marker the first time it writes in a page (`WPCE`, a version byte, the page number and the marker's own address), so that the area written by WPCEdit is known again when a changed ROM is loaded. `rom.space` shows the marker and the strings after it as `added`, free space in such a page starts right after the last added string, and `rom.space.marker(page)` tells where the marker is. `edit()` and `add()` refuse text that would be a valid marker. No change for unchanged ROMs: none of the 41 tested ROMs has `WPCE`.
- `rom.space`: a map of the ROM with every area `used` (strings, tables, images, fonts and more), `free` or `unknown`, with `areas()`, `free(page)` and `summary()`. Free space is the 0xFF bytes at the end of banked pages, from 16 bytes after the last byte in use. The rule was checked on 41 ROMs, also by running games with all of this space filled in the WPC-EMU emulator.
- The string operations change the `Rom`'s copy of the data and read the strings again, so `rom.strings` always shows the ROM as it is. They throw, and change nothing, if the change isn't possible or would make the library stop finding a string. They don't update the checksum: use `rom.checksum.update()`.
- `scripts/emulate.cjs`: runs one or two ROMs in the WPC-EMU emulator (new development dependency `wpc-emu`) and shows the display, or where two ROMs show different things, with button presses, coins and simulated play. With `--reads` it saves which ROM bytes the game's code read. Not part of the package.

### Changed
- The snapshot files have a new section `# Space` with the used, free and unknown bytes and the free bytes per page. The other sections are unchanged for all test ROMs.
- The facit tests are now called snapshot tests, the usual English name: `tests/snapshot.test.ts` and `tests/snapshots/`. The snapshot files are unchanged.

## [1.1.0] - 2026-11-29

### Added
- `rom.strings`: the string tables that the game's own string lookup function uses (Garrett Lee's notes on Indiana Jones L-7, `$A3F0`). The library finds the function, reads the number of languages from the game's code and goes through the game, menu and diagnostics lists, one table per language. A group in the game list is only taken if the game's code loads it (`LDX #group`). `rom.strings.get(id, language)` returns a string by the game's own number (0x0000-0x7FFF game, 0x8000-0xBFFF menu, 0xC000-0xFFFF diagnostics), `tables()` and `table(source, group, language)` the tables. Each table has `source`, `group`, `language`, `address`, `pointerAddress` and `codeAddress`, and each string `index`, `address`, `bytes`, `text`, `length`, `maxLength` and `sameAs`. `escapeText()` and `unescapeText()` convert between string bytes and text with `\xNN` escapes. Found in all 40 tested ROMs with DMD graphics, from Gilligan's Island (1991) to Cactus Canyon (1998).
- `rom.strings` also has string lists of their own (`source: "list"`): the code loads the list and calls the game's language function, which picks the table for the current language, the same way the lookup function does. Found in Cactus Canyon, Attack from Mars, Monster Bash, Medieval Madness, Tales of the Arabian Nights and Safecracker (award and instruction texts such as "+5 BONUS X", one table per language).
- `rom.strings` also has the quiz in NBA Fastbreak (21 questions), as `list` tables that the code loads directly (`LDX #table; JSR`, no pointer): one table of questions per language and one table of the 4 answers per question (`language: null`). The number of the right answer is left out, since it isn't text.
- `rom.strings` also has the text that the code loads directly, without a table (`source: "code"`, one table with `language: null`, each string with the `codeAddress` of its `LDX` instruction): texts copied to the game's text buffer (`LDX #text; LDY #$0326`) and at least 4 calls in a row of `LDX #text; JSR`, mostly credits (Twilight Zone, Demolition Man, Road Show, Corvette, Dirty Harry and others). Only display text (capitals, digits, punctuation) is taken, so the developers' debug texts in some ROMs are left out. No false hits in the 40 tested ROMs.
- `rom.findReferences(address)`: the places in the ROM that may refer to a ROM position, as a 2-byte WPC address in the same page (anywhere for the fixed area) and as a 3-byte address with the page number. Possible references only: any bytes with the same value are found too. A test checks that it finds the pointer to every string table and the instruction of every code string.
- `rom.graphicsTable` and `rom.fontTable` tell where the graphics table and the list of font tables are (`address`), where the 3-byte pointer to each is (`pointerAddress`) and the instruction through which the library found the pointer (`codeAddress`). `font.pointerAddress` is the place of each font's pointer in the list. The library already found these when loading a ROM but did not keep them. The facit is unchanged.
- `rom.strings.toJSON()` (also used by `JSON.stringify(rom.strings)`): all string tables as plain data, described in the README. It has a format name and version, the SHA-1 and size of the ROM, and a stable `key` per string (`source/group/language/index`, or `code/0x<address>` for text the code loads directly), so that a changed file can be read in again later. The text is escaped so that it turns back into the same bytes. `rom.strings.key(table, entry)` gives the key.

### Changed
- The facit files have a new section `# Strings` with one line per string table (source, group, language, addresses, number of strings and a fingerprint of the strings), and the summary shows the number of languages and the address of the lookup function. The image and font lines are unchanged for all 11 test ROMs. A test compares Indiana Jones L-7 with Garrett Lee's notes when that ROM is in the ROM folder.

## [1.0.0] - 2026-11-28

### Removed
- **BREAKING CHANGE:** the old static API: `WPCEdit.init()`, `WPCEdit.setRom()`, `WPCEdit.fullFrameImage`, `WPCEdit.variableSizedImage` and `WPCEdit.checksum`, with their navigation (`next()`, `prev()`, `index`, `table`) and the `Plane` type. Use `WPCEdit.load()` and the `Rom` it returns instead. `WPCEdit.verbose` stays.

### Changed
- The README describes the new API, with a quick start, what planes, mask and XOR data are, a rendering example and a table for upgrading from 0.x. It fixes the old README's errors: `checksum.isValid` is a property, not a method, and `disable()` sets the delta to 0x00FF, not 0xFF00.
- `dist/` is no longer in git. `npm run build` empties `dist/` and builds it from scratch (with `tsc`, without the `.tsbuildinfo` cache), and `npm pack` / `npm publish` run the build first (`prepack`). The built files are the same as before.
- The facit test decodes through the new API (`WPCEdit.load()`) instead of the old static API. The facit is unchanged for all 11 test ROMs.

## [0.7.0] - 2026-11-28

### Added
- `DmdImage`, the image class of the new API, with `toPixels()` (one byte per pixel, row by row from the top) and `toBmp()` (a complete 1-bit BMP file in the image's own size, optionally inverted). The BMP rows are padded to a multiple of 4 bytes, so images of any width can be exported; for 128 x 32 the file is the same as the app's export today.
- A new API, next to the old one: `WPCEdit.load(data)` returns a `Rom` with its own copy of the data, so several ROMs can be open at once. `rom.fullFrames` (`count`, `get(i)`), `rom.fonts` (each with `index`, `address`, `indices`, `glyph(i)`, and iterable) and `rom.checksum` (`stored`, `calculated`, `delta`, `isValid`, `update()`, `disable()`) give `DmdImage`s and checksum data. Font glyphs and sprites have `mask`, `xor` and `xorFlags` set to `null`, since the ROM has no such data for them (checked for all glyphs in the 11 test ROMs). `rom.isModified`, `rom.revert()` and `rom.toBytes()` handle changes. `WPCEdit.placeInFrame(glyph, x, y, background?)` and `WPCEdit.mergePlanes(frame, other)` compose images. A test checks that the new API decodes every full frame and glyph exactly like the old one.

### Changed
- TypeScript 5.9 instead of 4.9 as the dev dependency for building. `moduleResolution` is now `bundler`, because `node` is removed in TypeScript 7. The public methods get explicit `Uint8Array` return types, so the type declarations stay readable for TypeScript versions before 5.7. The JavaScript and type declarations in `dist/` are byte-for-byte the same as before. The code also builds with TypeScript 7.0 without errors.
- The internal state (the ROM data in `RomData`, `FullFrameImageData`, `VariableSizedImageData`) and `DataParser` and `DmdDecoder` are now instances instead of static classes, collected in a `RomContext` per ROM, like the members of the `DMD` class in the original WPC Edit. This makes it possible to have more than one ROM open in the coming 1.0 API. The old static API (`WPCEdit.setRom`, `fullFrameImage`, `variableSizedImage`, `checksum`) works as before on one shared context. Output unchanged.
- The lint rule for names (`@typescript-eslint/naming-convention`) is now an error instead of a warning. All code already follows it.

### Fixed
- Bi-color sprites with both planes included (header byte 0xFF) got plane 0 from the same place as plane 1, so both planes were the same. Plane 0 is now read right after plane 1, like in the original WPC Edit, and the new API gives both planes in `planes`. The facit changes for 73 font and sprite tables in all 11 test ROMs.
- The number of full frame images (`fullFrameImage.maxImageIndex`, `rom.fullFrames.count`) is now the index of the first entry in the graphics table that isn't a valid image. Before, the library counted from image 200 until it had seen 3 images with an unknown encoding, which stopped at the limit of 2000 for Cactus Canyon and Monster Bash and included garbage entries in all ROMs. In all 11 test ROMs every entry before the new end is valid, and the entries after it are other data or 0xFF padding. The facit loses the trailing garbage entries in all 11 ROMs (for example Cactus Canyon 2000 → 1453, Fish Tales 1482 → 806); no image before the end changes.

## [0.6.0] - 2026-11-28

### Fixed
- Full frame images with encoding 0x00 (raw, uncompressed) decoded to an empty image, because the buffer was created with length 0. They now hold their 512 bytes, like in the original WPC Edit. The facit changes for 109 full frame images in 9 of the 11 test ROMs, all with encoding 0x00.
- Bi-color sprites that point to their other plane (header byte 0xFE) decoded to an empty 0 x 0 image, because the first address byte was used as a ROM position. The 3-byte WPC address is now read like in the original WPC Edit, so both planes are decoded. The facit changes for 56 font and sprite tables in all 11 test ROMs; for example sprite 2 in table 34 of Attack from Mars is now 42 x 31 pixels.
- Sprites taller than 32 rows skipped one byte too many per row when the width was not 1 more than a multiple of 8 (`(width + 7) / 8` was not rounded down). No change in the facit; none of the 11 test ROMs has such a sprite.
- Image encoding 0x0A/0x0B read one more skip count after the image was full, and could write 0x00 over the last byte. It now stops when the image is full, like the original WPC Edit. The facit changes for 25 full frame images: 24 in Dirty Harry and 1 in Fish Tales.
- A repeat count of 0 in image encodings 0x01/0x02, 0x04/0x05 and 0x06/0x07 repeated the value until the image was full. In the original WPC Edit it means 256 repeats (the count is an unsigned char), and that is what it does now. The facit changes for 1 full frame image (image 14 in Junk Yard, jy_cpu.03).
- `variableSizedImage.prev()` from the first image of a font or sprite table gave table and image index -1. It now goes to the last image of the table before, like the original WPC Edit. No change in the facit.
- The `tableAddress` of a font or sprite (`variableSizedImage.plane.tableAddress`) was the same for every table: the address of the list of tables. It is now the ROM address of the font or sprite table itself. `DataParser.getROMAddressOfVariableSizedImageTable()` is now public. No change in the facit (the table address is not part of it).

## [0.5.2] - 2026-11-28

### Added
- `npm run test:coverage`: a report of which parts of `src/` the tests run (with `@vitest/coverage-v8`).
- GitHub Actions runs `npm run check` on every push and pull request. The facit tests are skipped there, because the ROM files are not on GitHub.
- A git hook (`.githooks/pre-push`) that runs `npm run check` with the ROM files before a push. Turn it on with `npm run hooks:on` and off with `npm run hooks:off`.

### Fixed
- `placeInFullFrame` cuts a sprite off at the edges of the full frame image. Before, the part past the right edge was drawn at the start of the next row, and a negative x position gave wrong pixels. No change in the facit for the 11 test ROMs.

## [0.5.1] - 2026-11-26

### Changed
- New internal helpers `RomReader`, `PlaneWriter` and `BitReader` that keep their own read and write positions, like the pointers in the original C++ code. Not used yet.
- Image encoding 0x00 reads through `RomReader`. Output unchanged.
- Image encoding 0x01/0x02 reads through `RomReader` and writes through `PlaneWriter` instead of tuple returns. Output unchanged.
- Image encoding 0x04/0x05 reads its bit stream through `BitReader` and writes through `PlaneWriter`. Output unchanged.
- Image encoding 0x06/0x07 writes the image, XOR flags and XOR bits through three `PlaneWriter`s. Output unchanged.
- Image encoding 0x08/0x09 uses `RomReader` and `PlaneWriter`, and follows the loop in the original C++ code instead of a nested helper function. Output unchanged.
- Image encoding 0x0A/0x0B reads its bit stream through `BitReader`. The old `readNextBit()`, `readNext8BitValue()` and `writeNext8BitValue()` helpers and the `ImageHeader` type are removed. Output unchanged.
- Font and sprite decoding (`decodeVariableSizedImage…`) reads through `RomReader` and writes through `PlaneWriter`. The last tuple-returning write helper is removed. Output unchanged.
- Full frame decoding passes one `RomReader` from the graphics table entry through to the encoding, like the `**Source` pointer in the original C++ code. Output unchanged.
- `DataParser` returns `{ addr, page }` objects and `null` instead of `[-1, -1]` tuples and `-1` for addresses, and uses camelCase names. Output unchanged.
- The internal `DMDPlane` type is renamed `DmdPlane` with camelCase fields (`data`, `skipped`, `xorFlags` …), the image navigation in `DmdDecoder` returns objects instead of tuples, and the unused `typedef` enum is removed. The public `Plane` type is unchanged. Output unchanged.
- The internal stores (`VariableSizedImageData`, `FullFrameImageData`, `Settings`, `ROM`) use camelCase names (`tableAddress`, `currentImageIndex`, `planes` …). Output unchanged.
- Each image encoding now lives in its own file under `src/classes/encodings/`, and the duplicated list of WPC games in `DmdDecoder.ts` is removed (it is kept in `DataParser.ts`). Output unchanged.

### Fixed
- The internal `Plane_Size` of a full frame image was always 0, because the read position never came back from the decoder. It now holds the number of ROM bytes the image takes up, like the original WPC Edit. Not part of the public API; no change in output.
- `processHitType()` used a ROM byte as a ROM position in the `AddrAddrAddr` branch (`HitTablePtr = ROM.byteAtAddr(Addr)` instead of `HitTablePtr = Addr`). The branch is not used by the library. No change in output.

## [0.5.0] - 2026-11-25

### Added
- Facit tests (`npm test`) that decode every font glyph and full frame image in a set of ROM files and compare them with saved fingerprints in `tests/facit/`. ROM files are read from `./roms` or the folder in `WPCEDIT_ROMS` and are never committed.
- Type declarations (`.d.ts`) are now included in the package.
- ESLint setup (`npm run lint`) with a naming convention rule (camelCase for variables and functions, PascalCase for types). It only warns for now, while the old names are being renamed.
- `typecheck`, `lint`, `test` and `test:update` scripts.
- This changelog.

### Changed
- TypeScript (4.9.5) is now a declared dev dependency instead of relying on a globally installed version.
- `tsconfig.json` now sets `module`, `moduleResolution` and `rootDir` explicitly and only compiles `src/`. The generated JavaScript is byte-for-byte identical to before.
- `package.json` declares `"type": "module"`, `types`, `files` and the correct repository URL.
- Font glyphs are decoded once instead of twice each time `variableSizedImage.plane` or `getImageAt()` is read. Output unchanged.

### Removed
- Unused dependencies left over from the Vue app: `register-service-worker`, `@vue/cli-plugin-pwa`, `webpack`, `webpack-cli` and `lite-server`.

### Fixed
- Table pointer parsing read the WPC address and page byte from the wrong ROM offset (`byteAtAddr(ptr & 0xff)` instead of `byteAtAddr(ptr) & 0xff`), and a misplaced parenthesis kept only the low byte of the address. The graphics table could be missed on ROMs where the font table pointer is in non-banked ROM. No change for the 11 test ROMs.
- `preAnalyzeVariableSizedImageTable()` checked `minTableIndex` instead of `minImageIndex` for an error from `getFirstImageIndex()`. No change in output.
- `extractWPCAddrAndPageOfImageTable()` validated the current table index instead of the `TableIndex` argument. No change in output.
- A new decoded plane let the image, mask and XOR buffers share one `Uint8Array`, so writing to one would change the others. Each buffer now has its own array. No change in output.
- The animation table lookup used a ROM byte as if it were an address. It now follows the pointer like the original WPC Edit. The animation table is not used by the library yet.

## [0.4.4] - 2023-05-07

### Fixed
- A misplaced parenthesis that caused a bug when parsing a few ROMs.

[Unreleased]: https://github.com/permartinson/wpcedit.js/compare/v1.16.0...HEAD
[1.16.0]: https://github.com/permartinson/wpcedit.js/compare/v1.15.0...v1.16.0
[1.15.0]: https://github.com/permartinson/wpcedit.js/compare/v1.14.0...v1.15.0
[1.14.0]: https://github.com/permartinson/wpcedit.js/compare/v1.13.0...v1.14.0
[1.13.0]: https://github.com/permartinson/wpcedit.js/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/permartinson/wpcedit.js/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/permartinson/wpcedit.js/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/permartinson/wpcedit.js/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/permartinson/wpcedit.js/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/permartinson/wpcedit.js/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/permartinson/wpcedit.js/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/permartinson/wpcedit.js/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/permartinson/wpcedit.js/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/permartinson/wpcedit.js/compare/v1.3.2...v1.4.0
[1.3.2]: https://github.com/permartinson/wpcedit.js/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/permartinson/wpcedit.js/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/permartinson/wpcedit.js/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/permartinson/wpcedit.js/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/permartinson/wpcedit.js/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/permartinson/wpcedit.js/compare/v0.7.0...v1.0.0
[0.7.0]: https://github.com/permartinson/wpcedit.js/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/permartinson/wpcedit.js/compare/v0.5.2...v0.6.0
[0.5.2]: https://github.com/permartinson/wpcedit.js/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/permartinson/wpcedit.js/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/permartinson/wpcedit.js/compare/2795709...v0.5.0
