# WPCEdit.js

WPCEdit.js is a JavaScript library that reads ROM files of Williams WPC pinball games. It reads and changes the DMD graphics (full frame images, fonts and sprites), the texts, the high scores that the game starts with and the name and version of the game, reads and adds adjustments, reads and changes the scores that it gives and which sounds it plays, lists its button codes, and calculates and writes checksums. For the older games with a segment display (Funhouse, Harley-Davidson, The Machine: Bride of Pin-Bot) it does the same with everything but the graphics. It is a port of the Windows app WPC Edit, released by Garrett Lee in 2004. The idea is to provide a foundation for new apps, or for scripts that extract the contents of a ROM.

The original code for WPC Edit was published at https://github.com/lucky01/wpcedit.

The web app [WPC Edit](https://permartinson.github.io/wpcedit) is built on this library ([source](https://github.com/permartinson/wpcedit)).

## Disclaimer

WPCEdit.js is an independent project. It is not affiliated with, endorsed by or sponsored by the copyright or trademark holders of the games. Names of games and companies are only used to describe what the software works with, and trademarks belong to their respective owners.

- **ROM images are not included.** You need to have the right to use the ROM image that you load, and it is up to you to determine if you can use this software without violating any agreement or law.
- **The contents of a ROM image are copyrighted.** Do not distribute ROM images, modified or not, and do not publish or sell exported images, texts, sounds or code without permission from the copyright holder. The license of this software covers only its own code.
- **You use modified ROM images at your own risk.** They can damage a pinball machine.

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

// The game's texts
console.log(rom.strings.get(0x0f).text); // the game's own string number 0x0F
writeFileSync("strings.json", JSON.stringify(rom.strings, null, 1));
```

## API

### `WPCEdit`

- `WPCEdit.load(data)`: reads a ROM file (a `Uint8Array` of 128 KB, 256 KB, 512 KB or 1 MB) and returns a `Rom`. The data is copied, so the array you pass in is never changed. Throws a `WpcEditError` if the data isn't a WPC ROM. A game with a segment display has no graphics: `rom.fonts` is empty and `rom.fullFrames.count` is 0. Several ROMs can be open at the same time.
- `WPCEdit.placeInFrame(glyph, x, y, background?)`: draws a glyph or sprite into a 128 x 32 full frame at (x, y) and returns a new `DmdImage`. Without a background the frame is empty. Parts outside the frame are cut off.
- `WPCEdit.mergePlanes(frame, other)`: shows the full frame `other` on top of `frame`, the way the game does, using the mask and XOR data of `other` (see below). Returns a new `DmdImage`.
- `WPCEdit.encodeFullFrame(image, options?)`: encodes a full frame image the way the ROM holds it, in the smallest encoding that shows it exactly, see [Changing images](#changing-images).
- `WPCEdit.verbose`: set to `true` to log what the library does to the console. Slow; for debugging.

### `Rom`

- `rom.fullFrames.count`: the number of full frame images. The graphics table has no length in the ROM, so it ends at the first entry that isn't a valid image.
- `rom.fullFrames.get(index)`: the full frame image at the index as a `DmdImage`, or `null` if it can't be decoded. `rom.fullFrames` can also be used in a `for...of` loop.
- `rom.fullFrames.info(index)`: where the image is: `address`, `pointerAddress` (its 3-byte pointer in the graphics table), `typeByte`, `size` in bytes and `room` (how many bytes `edit()` can write there).
- `rom.fullFrames.usages(index)`, `edit(index, image)`, `add(image, page?)`, `move(index, address)`, `append(images)`, `encodings`: change images, see [Changing images](#changing-images).
- `rom.imageLists`: lists of images that were added to the ROM and aren't among the game's own, see [Added image lists](#added-image-lists).
- `rom.fonts`: an array with one `Font` per font or sprite table.
- `rom.strings`: the texts of the game, and how to change them, see [Strings](#strings).
- `rom.game`: the name, number and version of the game, see [Name and version](#name-and-version).
- `rom.highScores`: the high scores that the game starts with, see [High scores](#high-scores).
- `rom.adjustments`: the adjustments in the service menu, with their default values, see [Adjustments](#adjustments).
- `rom.scores`: the scores that the game gives for hits and events, see [Scores](#scores).
- `rom.soundCalls`: which tracks in the sound ROMs the game plays, see [Sound calls](#sound-calls).
- `rom.buttonCodes`: the codes that the player can enter with the buttons, see [Button codes](#button-codes).
- `rom.lamps`, `rom.switches`, `rom.solenoids`, `rom.illumination`: what is connected to the machine, with the names and numbers of the service menu, see [Lamps, switches and solenoids](#lamps-switches-and-solenoids).
- `rom.space`: which parts of the ROM are used, free or unknown, see [Free space](#free-space).
- `rom.graphicsTable`, `rom.fontTable`: where the graphics table and the list of font tables are. Each has `address` (the table), `pointerAddress` (the 3-byte pointer to it) and `codeAddress` (the instruction through which the library found the pointer). All are -1 if the game has no such table.
- `rom.findReferences(address)`: the places that may refer to a ROM position, each with `address` and `length`: 2 for the WPC address as 2 bytes in the same page (or anywhere, for the fixed area $8000-$FFFF), 3 for the address followed by its page number. Any bytes that happen to have the same value are found too, so these are possible references only.
- `rom.addresses`, `rom.readTable(address)`, `rom.patch(address, change)`: for work with the game's code, see [Code and tables](#code-and-tables).
- `rom.checksum`: the checksum, see below.
- `rom.size`: the size of the ROM in bytes.
- `rom.expandableTo`, `rom.expand(size)`: makes the ROM larger, see [A larger ROM](#a-larger-rom).
- `rom.isModified`: `true` if the ROM has changed since it was loaded.
- `rom.revert()`: goes back to the ROM as it was loaded, also to its size.
- `rom.toBytes()`: a copy of the ROM data, for example to save it to a file.

### `Font`

A table of font glyphs or sprites. Each glyph has an index (usually its character code), and a table only holds some indices.

- `font.index`: the index of the table in `rom.fonts`.
- `font.address`: the ROM address of the table, or -1.
- `font.pointerAddress`: the ROM address of the pointer to the table in the list of tables.
- `font.indices`: the glyph indices the table holds.
- `font.glyph(index)`: the glyph as a `DmdImage`, or `null` if the table doesn't hold it or it can't be decoded.
- `for (const [index, glyph] of font)`: goes through all glyphs in the table.
- `font.info(index)`: where the glyph is and how it is stored: `address`, `pointerAddress` (its 2-byte pointer in the table), `header` (0x00, 0xFD, 0xFE, 0xFF, another byte, or `null` for none), `width`, `height`, `size` in bytes, `plane1Address` (for 0xFE sprites, whose plane 1 is elsewhere) and the two header `offsets`.
- `font.usages(index)`, `edit(index, image)`, `add(image)`, `move(index, address)`: change glyphs and sprites, see [Changing images](#changing-images).
- `font.planGlyphs(glyphs)`, `font.addGlyphs(glyphs)`: give a font new characters, see [New characters in a font](#new-characters-in-a-font).

### `rom.checksum`

- `stored`: the checksum stored in the ROM.
- `calculated`: the checksum calculated from the ROM data.
- `isValid`: `true` if they match.
- `delta`: the fixup bytes that make the checksum come out right.
- `update(version?, force = false)`: finds a new checksum and delta and writes them to the ROM. The low byte of the checksum is a version number, written as decimal digits in hex: pass `12` for version 1.2 or L-12, or nothing to keep the one it has. It throws if the version isn't a whole number from 0 to 99. Older games show it as their version. Games with a version such as 1.0 show another one, which `rom.game.editVersion()` changes. Returns 1 if the ROM changed, 0 if the checksum was already correct for that version (unless `force` is true), and -1 if no checksum was found.
- `disable()`: sets the delta to 0x00FF, which turns off the checksum test (and some other startup tests) in the game. Returns 1 if the ROM changed, otherwise 0. When the modified ROM is ready, write a correct checksum with `update()`, so that the game warns you about errors.

`update()` and `disable()` change the ROM: `rom.isModified` becomes `true`, and `rom.toBytes()` gives the new data.

### Errors

When something isn't possible the library throws a `WpcEditError`, and nothing in the ROM has changed. It is an `Error` with a `message` in English and a `code` that a program can compare with. The messages can change between versions, but the codes stay the same:

| `code` | Meaning |
|---|---|
| `not-a-wpc-rom` | The file isn't a WPC ROM, or its images can't be found. |
| `not-found` | There is no such string, image, glyph, table, high score, score or sound call. |
| `invalid-text` | The text can't be a string, a name or initials in the ROM. |
| `invalid-score` | The game can't have the score: see [High scores](#high-scores) and [Scores](#scores). |
| `invalid-track` | The game can't play a track with the number: see [Sound calls](#sound-calls). |
| `invalid-version` | The game can't show the version: see [Name and version](#name-and-version). |
| `invalid-adjustment` | The menu can't show the new adjustment: see [New adjustments](#new-adjustments). |
| `too-many-adjustments` | The game has no room in its memory for more adjustments. |
| `invalid-image` | The ROM can't hold the image: its size, mask, XOR data or number of planes. |
| `invalid-bmp` | The file isn't a BMP that `DmdImage.fromBmp()` can read. |
| `invalid-address` | `move()` can't point to the address, or it isn't in the ROM. |
| `invalid-index` | A new glyph can't have the number: it is taken, before the font's first glyph or above 255. |
| `too-many-glyphs` | The font would have more than the 128 glyphs that the game can use. |
| `unexpected-bytes` | The ROM doesn't have the bytes that `rom.patch()` was to replace. |
| `invalid-size` | `rom.expand()` can't give the ROM the size. |
| `unknown-header` | The glyph is stored in a way the library doesn't know. |
| `does-not-fit` | The new data is larger than the room. Use `add()` and `move()`. |
| `no-free-space` | There is no room in the free space. |
| `would-overwrite` | The change would write over something else. Use `add()` and `move()`. |
| `would-lose-data` | After the change the library wouldn't find the same strings and images in the ROM. |
| `holds-marker` | The data looks like the marker that `add()` writes. |

```js
import { WpcEditError } from "wpcedit";

try {
  rom.fullFrames.edit(17, image);
} catch (error) {
  if (error instanceof WpcEditError && error.code === "does-not-fit") {
    rom.fullFrames.move(17, rom.fullFrames.add(image));
  } else {
    throw error;
  }
}
```

## Strings

`rom.strings` holds the texts the game shows, read when the ROM is loaded. The library follows the same way as the game's code: it finds the game's string lookup function (described by Garrett Lee for Indiana Jones L-7), reads the number of languages from the code, and goes from the code to the tables and from the tables to the strings. Only what the code reaches is taken, so there are no guesses.

Each table has a `source`, which says what kind of code reaches it:

| `source` | What |
|---|---|
| `"game"` | The game list of the lookup function. Group 0 holds the string numbers 0x0000-0x7FFF; the next groups (solenoid test, switches, adjustments, audits ...) are loaded by other code. |
| `"menu"` | The menu list: string numbers 0x8000-0xBFFF. |
| `"diag"` | The diagnostics list: string numbers 0xC000-0xFFFF. |
| `"list"` | A list of its own that the code picks by language, like award and instruction texts in Medieval Madness or the quiz in NBA Fastbreak. |
| `"code"` | Text the code loads directly, mostly credits. One table with `language: null`. |

- `rom.strings.languages`: the number of languages (3 or 4), or 0 if the ROM has no string lookup function.
- `rom.strings.get(id, language = 0)`: the string with the game's own number, the way the lookup function finds it, or `null`. Language 0 is English. If the game has only one language, that one is returned.
- `rom.strings.tables()`: all tables. `rom.strings.table(source, group, language)` finds one.
- `rom.strings.lookupAddress`: the ROM address of the lookup function.

A table has `source`, `group` (its number in the list), `language` (or `null`), `address`, `pointerAddress` (the 3-byte pointer to it, or -1) and `codeAddress` (the instruction that loads the list, or -1), and `entries`. Each string has:

- `index`: its place in the table.
- `address`: the ROM address of its first byte.
- `bytes` and `text`: the bytes without the ending 0x00, and the same as text (see below).
- `length` and `maxLength`: the number of bytes, and how many fit at the address (up to the next known string, over 0x00 or 0xFF padding). Strings are packed tightly, so a longer text has to be moved.
- `sameAs`: the index of an earlier string in the same table with the same address, if any.
- `codeAddress`: for `code` strings, the `LDX` instruction that loads it.
- `pointerAddress`: where the 2-byte WPC address that points to the string is: in the table, or right after the `LDX` of a `code` string.
- `otherPointerAddresses`: for `code` strings that the code loads in more than one place, where the other addresses are.

All addresses are positions in the ROM file.

### Text

The bytes 0x20-0x7E are written as themselves, except the backslash, which is written `\\`. All other bytes are written `\xNN`, for example `\x0A`, which often starts a layout code such as `\x0AC2`. Spanish and French texts use bytes below 0x20 for some letters. `escapeText(bytes)` and `unescapeText(text)` convert both ways, so text turns back into exactly the same bytes.

### JSON export

`rom.strings.toJSON()`, also used by `JSON.stringify(rom.strings)`, gives all tables as plain data. Shortened, for Indiana Jones L-7:

```json
{
 "format": "wpcedit-strings",
 "version": 1,
 "rom": { "sha1": "a1b2…", "size": 524288 },
 "languages": 3,
 "tables": [
  {
   "source": "game", "group": 0, "language": 0,
   "address": 68806, "pointerAddress": 492093, "codeAddress": 500736,
   "entries": [
    { "key": "game/0/0/15", "index": 15, "address": 69601, "text": "GAME OVER", "length": 9, "maxLength": 9 }
   ]
  }
 ]
}
```

The format is made so that a changed file can be read back in a later version: `rom.sha1` ties the file to its ROM, and `key` stays the same for the same string in the same ROM (`source/group/language/index`, with `-` for no language, or `code/0x<address>` for code strings). `rom.strings.key(table, entry)` gives the key.

### Changing strings

Three small operations change the strings. Each does exactly what it says and nothing more, so that the program using the library decides what should happen. They change the `Rom`'s own copy of the data (the data passed to `WPCEdit.load()` is never changed), and `rom.strings` shows the strings as they are afterwards. `rom.toBytes()` gives the changed ROM, and `rom.revert()` goes back to the loaded one. Each operation throws, and changes nothing, if it isn't possible, or if the change would make the library stop finding a string it knew.

- `rom.strings.usages(entry)`: every string, in all tables, languages and sources, that points to the same place as `entry`, including itself. Texts that aren't translated usually point to the English string, so many strings are shared.
- `rom.strings.edit(entry, text)`: writes the text where the string is now, followed by 0x00, and fills the rest of its room (`maxLength`) with 0x00. It can't be longer than `maxLength`. Every string that shares the place changes with it; they are returned.
- `rom.strings.move(entry, address)`: points the string to another place, by changing its pointer. If the code loads the string in several places, all of them change. Only this string changes; the bytes and any other strings that shared the place stay. The place must be in the same 16 kB page (or in the fixed area for a string there) and be the start of a string.
- `rom.strings.add(text, page)`: writes a new string in free space in a page (`Math.floor(address / 0x4000)`) and returns where. Nothing points to it until `move()` does. A string must be in the same page as the table that points to it, so use the page of the string you will move. The first time it writes in a page it also writes a marker, see [Added strings](#added-strings).

```js
const rom = WPCEdit.load(data);
const gameOver = rom.strings.get(0x0f);              // "GAME OVER" in Indiana Jones

rom.strings.usages(gameOver);                        // who else shows this text?
rom.strings.edit(gameOver, "GAME DONE");             // same length or shorter: in place

// Longer, or only for this one string of several that share it:
const page = Math.floor(gameOver.address / 0x4000);
const address = rom.strings.add("THE GAME IS OVER", page);
rom.strings.move(gameOver, address);

// Let a German string show the English text:
rom.strings.move(rom.strings.get(0x0f, 1), rom.strings.get(0x0f).address);

rom.checksum.update(version);                        // when you are done, see rom.checksum
const changed = rom.toBytes();
```

The checksum is not updated by these operations: call `rom.checksum.update()` when you are done.

## Name and version

`rom.game` is what the game shows about itself in its service menu:

```ts
rom.game.name;         // "MEDIEVAL MADNESS"
rom.game.number;       // "50059"
rom.game.version;      // "1.0", or "5" in a game that shows L-5
rom.game.versionStyle; // "decimal" for 1.0, "number" for 5

rom.game.editName("MY MADNESS");
rom.game.editVersion("1.1");
```

- `editName(name)`: 1-16 ASCII characters, but not `#`, `%` or `\`, which the game replaces with something else. A longer name than before is written in [free space](#free-space). Only the name in the service menu changes, not the one in images and other texts.
- `editVersion(version)`: a number from 0 to 99, with one or two decimals if `versionStyle` is `decimal`. Letters that the game shows around the version, such as L, LX or R, can't be changed. It also writes a new checksum, so that the checksum is right for the ROM as it is then. If you change something else after it, call `rom.checksum.update()` without a version.

What the library can't find in a ROM is `undefined`.

## High scores

`rom.highScores` has the champion (0) and high scores 1-4 that the game starts with:

```ts
rom.highScores.count;  // 5, or 0 if they can't be found
rom.highScores.unit;   // 1000000: every score is a multiple of this
rom.highScores.get(0); // { initials: "SLL", score: 52000000, minScore: 0, maxScore: 120000000 }

rom.highScores.edit(0, { initials: "PER", score: 60_000_000 });
rom.highScores.editAll([{ score: 90_000_000 }, { score: 80_000_000 }, {}, {}, { initials: "ANN" }]);
rom.checksum.update();
```

- **The game keeps its high scores in its battery-backed memory.** New ones show only after a factory reset, which also resets the adjustments.
- `edit(index, change)` and `editAll(changes)` change the initials, the score or both. The initials are 3 characters, A-Z or space. A score has to be a multiple of `unit`, between `minScore` and `maxScore`, and not higher than the one in the place above. Use `editAll()` when several scores change at once.
- `variants`: some games have other scores for some countries, which are set with switches on the CPU board. This is a list of them, five scores each, and empty in most games. A new score applies to all countries, so after a change `variants` is empty.
- The game's own champions, such as Castle Champion in Medieval Madness, aren't included. They are [adjustments](#adjustments).

## Adjustments

`rom.adjustments` has the adjustments in the service menu, and the values that they have after a factory reset. `rom.adjustments.game` is the game's own and `rom.adjustments.standard` the ones that all games have, in the order of the menu:

```ts
const adjustment = rom.adjustments.game[10];
adjustment.number;       // 11
adjustment.name;         // "TROLL DIFFICULTY"
adjustment.defaultValue; // 1
adjustment.min;          // 0
adjustment.max;          // 2
adjustment.step;         // 1
adjustment.choices;      // ["EASY", "MEDIUM", "HARD"], or undefined if the values are numbers
adjustment.format(1);    // "MEDIUM"
```

- **These are factory values.** A machine that is set up keeps its own values in its battery-backed memory. Those that the game has can be read, but not changed.
- `choices` has the names of the values from `min` to `max`, so the first one is for `min`, which isn't always 0.
- `format(value)` shows a value as the menu does, for example `3`, `15 MINUTES`, `OFF`, `10%` or `50,000,000`. The library gets the text by running the game's own function for it. Where that depends on more than the value, in most of the ticket adjustments of Slugfest, the text is only the number. A number on its own has no zeros before it (the game shows `03`), and a date is shown as `MONTH DAY, YEAR`.
- Scores are whole, as on the display.
- `defaultValue` is for the USA. The country is set with switches on the CPU board, and `defaultVariants` has the other values that the adjustment gets in some countries.
- `defaultDependsOn` is `undefined` if the default value is the same everywhere, `country` if `defaultVariants` has other values, and `pricing` for prices and coins. The game sets those in its own way, so a machine can have a value that isn't in `defaultValue` or `defaultVariants`, also in the USA.
- `defaultValue` can be outside `min` and `max`: Theatre of Magic has such a value in some countries. `format()` shows it too.
- The names and texts are the ones in `rom.strings`, in English, so a changed string shows here too.

The default values were compared with the memory of 59 ROMs after a factory reset in the WPC-EMU emulator, for all 16 country settings. All but the ones for prices and coins were the same. If the adjustments can't be found in a ROM, both lists are empty.

### New adjustments

`rom.adjustments.add()` adds an adjustment after the game's own. The name and the choices are the same in all languages, unless the game already has the word in its menus. `YES` and `NO` are nearly always there, translated.

```ts
const added = rom.adjustments.add({ name: "BALL SAVER", choices: ["YES", "NO"], defaultValue: 0 });
rom.adjustments.add({ name: "BONUS TIME", min: 5, max: 30, step: 5, defaultValue: 10 });
rom.adjustments.memoryAddress(added.number); // where the game keeps the value, in 2 bytes
rom.checksum.update();
```

- **Nothing in the game uses it** until new code reads the value. The game shows it in the menu, keeps the value, and sets it to `defaultValue` at a factory reset.
- **A machine that has been used starts at the lowest value**, not at `defaultValue`, since the game keeps its settings when the ROM is changed and the place of the new one is 0. So put the default first. In the two games that were tried in an emulator, all the memory up to the limit is part of the settings' own checksum, and a factory reset clears it.
- With `choices`, the value is the place in the list, from 0. Without them, `max` is needed, and `min` and `step` are 0 and 1 if they are left out.
- **Not all games have room.** `rom.adjustments.free` is how many the game's memory has room for. In 10 of 47 ROMs that were tried it is 0, and `add()` throws `too-many-adjustments`. The library reads the number from the check in the game's own code.
- The names are in tables that must be in the same page as their texts. If the page is full, a table with names is moved to another page. Words that the game doesn't have need more room, since they go in the much larger tables of the menus. Without room, `add()` throws `no-free-space`.
- A name can have 16 characters besides full stops and commas, which are between the others on the display. A choice can't be longer than the longest one that the game has. They can't have characters that none of the others has, except A-Z and 0-9.
- The menu was tried in the WPC-EMU emulator with Junk Yard 1.2 and Terminator 2 L-8, but not in a real machine.

### More in the old adjustments

`rom.adjustments.extend()` gives one of the game's own adjustments another name, more choices after the ones it has, or both. It needs no room in the memory of the game, so it also works when `free` is 0.

```ts
const mode = rom.adjustments.game.find(({ name }) => name === "FAMILY MODE");
rom.adjustments.extend(mode.number, { name: "F. M. + HARD LANES", moreChoices: ["HARD"] });
```

- **The game's own code doesn't know the new choices.** It can take one for another choice, or go wrong, so look at what it does with such a value.
- The old choices keep their values, and the default stays.
- Names and choices have the same limits as in new adjustments. In the 47 ROMs that were tried, a word that the game has could be added in all, and a new name in all but The Shadow LX6. A new word had no room in 13 of them.
- It was tried in the menu of Medieval Madness 1.0, in the emulator.

## Scores

`rom.scores` is the table of scores that the game gives for hits and events. The game's code refers to them by number, from 1:

```ts
rom.scores.count;   // the number of scores, or 0 if the table can't be found
rom.scores.get(1);  // the score with number 1, or undefined
for (const [number, score] of rom.scores) console.log(number, score);

rom.scores.edit(1, 250_000);
rom.checksum.update();
```

- The ROM doesn't tell what a score is for. The same one can be used in several places, and a change applies to all of them.
- Games also have scores that aren't in the table, but in their code.
- A score is a whole number from 0 to 99,999,999.
- `rom.scores.addressOf(number)` is the ROM position of a score, or undefined if there is none.

## Sound calls

The sounds are in the sound ROMs, as tracks with numbers. `rom.soundCalls` is the table in the game ROM that tells which track the game plays. The game's code refers to the calls by number, from 1:

```ts
rom.soundCalls.count;  // the number of calls, or 0 if the table can't be found
rom.soundCalls.get(6); // { number: 6, tracks: [0x79], isList: false, address: 0x41CD }, or undefined
for (const { number, tracks } of rom.soundCalls) console.log(number, tracks);

rom.soundCalls.edit(6, 0x7c);
rom.checksum.update();
```

- **`tracks`** are the numbers in the sound ROMs. [DCSExplorer.js](https://github.com/permartinson/dcsexplorer.js) reads the tracks of games with DCS sound, and [Pin2151Explorer.js](https://github.com/permartinson/pin2151explorer.js) those of the older games. Both use the same numbers, so speech in the older games has numbers from 0x7A00.
- **`isList`**: some calls play a list of tracks after each other, with a time between them. `edit(number, track, index)` changes one of them. The times can't be changed.
- **A call can be used in several places**, and two lists can share their last part. A change applies to all of them.
- **How long the game keeps other sounds away** is also in the table, and stays as it was. A new track that is longer than the old one can be interrupted.
- **Not all tracks are here.** Games also play tracks by their own numbers, mostly music. Fish Tales, Hurricane and The Champion Pub do so with nearly all, and have at most one call.
- **`codeAddress`** is the position of the game's function that makes a call, or -1. It gets the number in the processor's register Y. It helps to find the code that plays a sound.
- The library can't know if the sound ROMs have the track. Some games have calls to tracks that don't exist. In games from before DCS sound a number has to be from 0 to 0xFF, or from 0x7A00 to 0x7AFF.

## Button codes

Many games have codes that the player can enter with the flipper buttons, for example to show a hidden greeting. `rom.buttonCodes` lists those that the library finds:

```ts
for (const code of rom.buttonCodes) {
  code.numbers;        // [13, 1, 2]: how many times to press, for each number
  code.letters;        // "MAB", or undefined if they can't be letters
  code.form;           // "pointers", "digits", "rows" or "compares"
  code.address;        // the position of the numbers
  code.handlerAddress; // the position that the game's code comes to when it has recognized the code
  code.counters;       // [0x726, 0x727, 0x728], see below, or undefined
}
```

- **`form`** is how the code is stored: in a table with a function for each code (`pointers`), as 4 digits (`digits`), as a row with a number for each button (`rows`), or in the instructions of the game (`compares`).
- **`handlerAddress`** belongs to one code for `pointers` and `compares`. For the others it is the same for all codes in a table.
- **`counters`** are for `rows` and `compares`: the addresses in the game's memory that the numbers are compared with, one for each. They count how many times a button is pressed, or are copies of such a counter.
- **The ROM has no list of the buttons**, of when a code works, or of what it does. Often one button counts and another goes to the next number.
- **Not all hidden things are codes.** To hold a button at the right moment, for example, is a part of the game's code, and isn't found. In 20 of 61 tested ROMs the list is empty.

The codes of 33 games were entered in the WPC-EMU emulator. The game recognized all of them but one, 0-0-0 in Congo, which couldn't be entered.

## Lamps, switches and solenoids

The game has tables of everything that it can test in its service menu:

```ts
for (const lamp of rom.lamps) {
  lamp.number; // 25: column 2, row 5 in the lamp matrix
  lamp.name;   // "PATRON/PEASANTS"
}
for (const it of rom.switches) {
  it.id;               // "37", "D1" to "D8" in the coin door, or "F1" to "F8" for the flippers
  it.name;             // "CASTLE GATE"
  it.isNormallyClosed; // true: closed at rest, and opens when a ball is there
  it.handlerAddress;   // the position of the game's code for the switch, or undefined
  it.handlerParameter; // the number that the code gets in register A, such as 5
}
for (const solenoid of rom.solenoids) {
  solenoid.number;    // 17
  solenoid.name;      // "L. SIDE LO. (2)"
  solenoid.isFlasher; // true
}
for (const { number, name } of rom.illumination) console.log(number, name); // 1 to 5
```

- **A lamp, a switch and a solenoid can have the same number**, and have nothing to do with each other.
- **`isNormallyClosed`** is how the game reads the switch. Most of these are optos, but not every opto is one of them. It doesn't tell if the switch is closed when the machine is turned on: a ball can lie on it. It is `undefined` for the flippers, where the library doesn't know it.
- **`handlerAddress`** is `undefined` if the switch has no code of its own. Switches that hold a ball are often looked after by the system.
- **`handlerParameter`** tells switches with the same code apart, such as three jet bumpers. It is 0 for many switches, and `undefined` for the flippers.
- **Not all names are used by the machine.** The ROM also lists places with names such as `NOT USED`. The names for the flippers are the same in many games, also for flippers that a game doesn't have, and the oldest games with such switches have no names for them.
- **Flashers** are bright lamps that are connected as solenoids. Some games test them as solenoids too, but here they are listed once. The solenoids of the flippers can be missing.
- Safe Cracker has 48 lamps that aren't in the matrix. Their `number` is `undefined`.
- **Where something is on the playfield** isn't in the tables, and the numbers can't be changed, since they follow the wires. The names are strings, and can be changed with `rom.strings`.
- The lists are empty if the tables can't be found.

In 47 ROMs, the numbers of the lamps and solenoids were compared with the tests in the service menu, in the WPC-EMU emulator, except solenoids 29-36 and from 41 up. The normally closed switches were compared with the lists that PinMAME has for 35 games: they are the same in 29 of them, and differ in one or two switches in six.

## Free space

`rom.space` is a map of the ROM, made when it is first used:

- `rom.space.areas()`: the whole ROM as areas in order, each `used` (with `use`: `string`, `stringTable`, `pointerList`, `image`, `graphicsTable`, `font`, `fontTable`, `scoreTable`, `soundTable`, `codeTable`, `hardwareTable`, `system`, `added` for the marker and what `add()` has written, or `changed` for bytes changed since loading that the library doesn't know as a structure), `free`, or `unknown` (mostly the game's code, which is never written to).
- `rom.space.free(page)`: the free areas, in the whole ROM or one page.
- `rom.space.summary()`: the number of bytes used, free and unknown, in all and per page (`page`, and `wpcPage`, the page number the game uses).
- `rom.space.marker(page)`: where the marker of added data is in a page, or -1.
- `rom.space.release(start, end)`: counts an area as free, see [Places of old tables](#places-of-old-tables).
- `rom.space.add(bytes, page)`: writes code or other bytes in the free space of a page, see [Code and tables](#code-and-tables).

Free space is the 0xFF bytes that the tools left at the end of a 16 kB page when the game's program didn't fill it: only in banked pages (not the fixed area), only the 0xFF bytes that reach the end of the page, and only from 16 bytes after the last byte that isn't 0xFF or that a known string, table, image or font uses. In 41 ROMs nearly all 0xFF bytes are at the end of pages, and the games run the same in the WPC-EMU emulator with all of this space filled with other bytes. How much there is varies a lot: from about 1 kB in Star Trek: The Next Generation to 470 kB in Cactus Canyon. Strings and glyphs can only use the free space in their own page; full frame images can use any banked page.

### Added strings and images

The first time `add()` (for strings, full frame images, glyphs or code) writes in a page, it first writes an 8-byte marker at the start of the free space: `WPCE`, a version byte (1), the page number the game uses (`wpcPage`) and the marker's own WPC address (2 bytes, high byte first). Everything after it, up to the end of the page, is written by WPCEdit or 0xFF. An image or code is followed by a 0x00 unless it ends with one, so that the area always ends with 0x00, as after a string. The marker is saved with the ROM, so when a changed ROM is loaded again the library knows the area: `rom.space` shows it as `added`, free space starts right after the last added string (without a new margin), and the next `add()` goes there without a new marker.

A marker only counts if it is at its own address, has the page's number, and the last byte before the 0xFF at the end of the page is 0x00. None of the 41 tested ROMs has `WPCE` anywhere. Text with `WPCE` in it is fine, but `edit()` and `add()` refuse text that would be a valid marker where it is written.

### Places of old tables

`append()`, `addGlyphs()` and the methods for adjustments can move a table, and leave the old one where it was. `rom.space.release(start, end)` counts such a place as free, until the ROM is loaded again:

```js
const { address } = rom.graphicsTable;
const end = address + 3 * rom.fullFrames.count;
rom.fullFrames.append(images);
if (rom.graphicsTable.address !== address) rom.space.release(address, end);
```

**Only do it if there is no other room, and ask the user first.** The library can't know that the place is free: code that it doesn't know can still use the old table, and then the game breaks there, perhaps only in a rule that is seldom played. Look for that code, and play the game with other bytes in the place. Some games have code with the address of the old table, such as Junk Yard and Medieval Madness.

It throws if the area isn't in one banked page (`invalid-address`), or has something that the library knows (`would-overwrite`). Data that is written there has no marker. When the saved ROM is loaded again the area is `unknown`, and is never written to, except for what the library finds in it, such as images. An image list can have its images there, but not its header.

### A larger ROM

Most games have a ROM of 512 kB or less, but the hardware can use 1 MB. `rom.expand(size)` makes the ROM larger, so that there is room for more images, fonts with new characters and code:

```js
rom.expandableTo; // [1048576] for a ROM of 512 kB, [] for one of 1 MB
const moved = rom.expand(1024 * 1024);
rom.checksum.update();
```

**What it needs.** Let the user decide, and tell them this:

- A machine needs a larger chip (27C080 for 1 MB). The oldest games, with 128 kB, also need the jumper for larger ROMs. It hasn't been tried in a real machine.
- PinMAME, and Visual Pinball that uses it, can't run it: they have a fixed ROM size for each game. WPC-EMU can.

**What changes.** The new pages come first in the file. The game counts its pages from the end, so all its addresses stay the same (`rom.addresses.format()` gives the same text as before), but every position in the file gets higher. `expand()` returns by how many bytes. Positions from before, such as those that `add()` has returned, need that added. The checksum isn't updated.

**What can use the new pages.** Full frame images, code and whole fonts can be in any page. A string has to be in the same page as its table, so a larger ROM gives no more room for strings.

**How it works.** The game reads the number in the first byte of some pages to find out how large the ROM is, so the new pages get their numbers. All but one: when a game starts, it looks for extra code in one page, and runs it if the page has its number. In 512 kB games it is usually page 0x18, which is one of the new pages.

56 ROMs, from 128 to 512 kB, have been tried in WPC-EMU, and the 53 that start a game there play exactly as before. In 54 of them the game's own checksum test accepts data in the new pages; Bram Stoker's Dracula and Doctor Who test it in another way and weren't measured.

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

Images can also be made, for example to write them into the ROM:

- `DmdImage.fromPixels(width, height, pixels, { mask, plane1 })`: from one value per pixel (0 unlit, anything else lit), in the layout of `toPixels()`. `mask` has one value per pixel too (not 0 = transparent); it must cover whole bytes, that is each group of 8 pixels from x = 0, 8, 16 … is all transparent or not at all. `plane1` is the second plane of a bi-color sprite.
- `DmdImage.fromBmp(file, { inverted })`: from a BMP file with 1, 4, 8, 24 or 32 bits per pixel and at most two colours. The darker colour is unlit (the lighter with `inverted: true`). It reads what `toBmp()` writes. A BMP has no transparency, so the image has no mask.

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

## Changing images

Full frame images and glyphs (fonts and sprites) are changed the same way as strings: `edit()` in place, `add()` in free space and `move()` to change a pointer. They change the `Rom`'s copy of the data, `rom.revert()` goes back, and each throws, and changes nothing, if the change isn't possible or would change something else the library knows (strings, tables, other images or glyphs), or make the library find other images or glyphs than before.

**Encoding.** `WPCEdit.encodeFullFrame(image, { encodings, prefer })` encodes a 128 x 32 image in every encoding that can show it (0x00, 0x01/0x02, 0x04/0x05, 0x08/0x09, 0x0A/0x0B), decodes each again with the library's own decoder to check it, and returns `{ encoding, bytes, candidates }`: the smallest, its bytes (starting with the type byte) and the size of each encoding. Bytes where the mask is 0xFF are skipped, so that the game leaves what is on the display there; only 0x08-0x0B can do that. XOR data with the value 0 counts as mask: it leaves the display as it is, and shows exactly the same as a mask (checked with all 1,059 such images among the 2,882 XOR images in 41 ROMs), so these images can be changed with `edit()` and `add()` like images with a mask. XOR that flips pixels (0x06/0x07) is never written, and such an image can't be encoded. 0x03 is read but never written. Every full frame image in 40 ROMs comes out the same; 79 % are smaller than in the ROM, 0.5 % a little larger.

**Full frame images:**

- `rom.fullFrames.usages(index)`: the indices of all images that point to the same data, including `index`.
- `rom.fullFrames.encodings`: the encodings the ROM's own full frame images have, except those that the game has no code to draw. `edit()` and `add()` only use these unless `{ encodings }` says otherwise, since the game's code may not draw an image in another encoding (Junk Yard L-2 skips an image in 0x04, which none of its own images has).
- `rom.fullFrames.edit(index, image, { encodings })`: encodes the image (keeping the current encoding when it is as small) and writes it where the image is, if it fits in `info(index).room`. All images that share the data change; their indices are returned. The upper 4 bits of the type byte are kept.
- `rom.fullFrames.add(image, page?, { encodings })`: writes the encoded image in free space and returns its ROM position. Any banked page will do (the graphics table has 3-byte pointers); pages WPCEdit has written in come first, or give the page.
- `rom.fullFrames.move(index, address)`: points the image to other image data: one known since loading, or from `add()`. The Party Zone and Junk Yard 0.3 draw some of their images with other code, for images without a type byte. An image can't be moved from one kind to the other, so use `edit()` for those.
- `rom.fullFrames.append(images, { encodings })`: adds images with new numbers, see [New full frame images](#new-full-frame-images).

**Glyphs and sprites** (`font` is one of `rom.fonts`):

- `font.usages(index)`: all glyphs, in all tables, that point to the same data, as `{ font, index }`.
- `font.edit(index, image)`: writes the glyph where it is, if it fits. One plane with the table's height is written without a header (a glyph that had a header keeps it if it fits), otherwise with a 0x00 header, or 0xFF for two planes. Width and height may change, up to 128 x 32. Glyphs can't have a mask, and glyphs with an unknown header byte can't be changed.
- `font.add(image)`: writes the glyph in free space in the table's page (glyph pointers are 2 bytes) and returns where.
- `font.move(index, address)`: points the glyph to other glyph data in the same page.

```js
import { WPCEdit, DmdImage } from "wpcedit";

const rom = WPCEdit.load(data);
const image = DmdImage.fromBmp(bmpFile);             // 128 x 32, two colours

try {
  rom.fullFrames.edit(17, image);                    // fits: in place
} catch {
  rom.fullFrames.move(17, rom.fullFrames.add(image)); // larger: in free space
}

// Keep the mask of an image that is drawn on top of others:
const old = rom.fullFrames.get(18);
const pixels = Array.from(old.toPixels());           // change the pixels here
const mask = Array.from({ length: 128 * 32 }, (_, i) => old.mask[(i >> 7) * 16 + ((i & 127) >> 3)] ? 1 : 0);
rom.fullFrames.edit(18, DmdImage.fromPixels(128, 32, pixels, { mask }));

rom.checksum.update(version);
```

### New full frame images

`edit()` and `move()` change an image that the game has. `append()` adds images after the last one, with numbers of their own:

```js
const [first] = rom.fullFrames.append([weak, strong]); // 910 in Junk Yard 1.2, and 911
```

- The other images keep their numbers and aren't touched. The new ones can be changed with `edit()` and `move()` like all others, also when the ROM has been saved and loaded again.
- **Nothing in the game shows them** until its code is changed to, with the new number. An image with four shades is two images in the table: the first is shown for a longer time than the second.
- The new images are written in free space, and so is a longer copy of the graphics table: 3 bytes for each image in the game, all in one page. The pointer to the table, and the two places in the game's code that have the number of images, are changed.
- **The old table stays where it was**, in case code that the library doesn't know uses it. It isn't free space.
- Add all images in one call if you can. In a later call the table gets longer where it is if there still is free space after it, and is moved once more if not.

It isn't possible in all games. Of the 51 ROMs with full frame images that it was tried with, 18 have room. In 14 no page has enough free space for the longer table (`no-free-space`). The other 19, most of them from before the middle of 1993, don't have the number of images where the library looks for it (`not-found`). 16 of the 18 were played in an emulator, before and after, with up to 30 switches hit. They gave the same points and showed the same as before, at the same times in all but one. The Popeye Saga showed the same images in the same order, some of them up to 0.06 s earlier or later, since it takes a little less or more time to read a table in another page. It hasn't been tried in a real machine.

### Added image lists

New code in a game can show images that aren't in the graphics table, if it has pointers to them. [WPCLab](https://github.com/permartinson/wpclab) adds its images in this way: it works in more games than `append()`, and needs no copy of the table. `rom.imageLists` finds them, also when the ROM has been saved and loaded again:

```js
for (const list of rom.imageLists) {
  for (const image of list) image?.toPixels(0);      // a DmdImage with two planes, or null
}
rom.imageLists[0].edit(1, DmdImage.fromPixels(128, 32, strong, { plane1: weak }));
```

- `list.count`, `list.get(index)`, `list.address`: the number of images, one of them, and where the pointers are. The game shows `planes[0]` for a longer time than `planes[1]`. In an image with only unlit and full pixels they are the same.
- `list.edit(index, image)`: changes an image. It takes the place of the old one if it fits there and no other image uses it. Otherwise it is written in free space, and the pointers are changed. An image with one plane gets the same in both. It can't be transparent.
- The images aren't in `rom.fullFrames`, and have no numbers that the game's own functions know.

A list is found by its header, 9 bytes that `imageListHeader(address, count)` makes: `WPCI`, a version byte (1), the number of images and the header's own WPC address (2 bytes each, high byte first). Right after it come two 3-byte pointers for each image, one for each plane. Write the images with `rom.fullFrames.add()`, and the list with `rom.space.add()`. Lists in a ROM from before the header can't be found.

### New characters in a font

`edit()` changes a glyph that a font has. `addGlyphs()` gives it glyphs with new numbers, for example the letters of another language:

```js
const font = rom.fonts[2];
const glyphs = [
  { index: 0xc5, image: ringA },                     // Å, a DmdImage as high as the other letters
  { index: 0xd6, image: dotsO },                     // Ö
];
const plan = font.planGlyphs(glyphs);                // { fonts, page, isMoved, byteLength }
font.addGlyphs(glyphs);
```

- `font.planGlyphs(glyphs)`: finds out if the glyphs can be added and where the font would be then, without changing anything. Throws the same errors as `addGlyphs()`.
- `font.addGlyphs(glyphs)`: adds them. The new number is the character code to use in a text: `\xc5` in `rom.strings` for the example.

The game reads a font and its glyphs from one page. If there is room, the new table and the new glyphs go in the free space of that page. Otherwise the whole font is moved: the table and copies of its glyphs go to the page with the least free space that is enough, and `isMoved` is `true`. The pointers in the list of fonts (`font.pointerAddress`) are changed, and `fonts` tells which: some games have the same table twice. The old table stays where it was, unused, in case code that the library doesn't know uses it. Each call writes a whole table, so add all glyphs in one call.

What the game can show, from the code that looks up a character, which is the same in the 43 ROMs that were compared:

- At most 128 glyphs in a font (`too-many-glyphs`). Six of the ten fonts with letters in Dracula have too few numbers left for three more.
- Numbers up to 255. For a number that a font doesn't have, the game shows the first glyph of the font, usually the space, so a new glyph can't come before that one (`invalid-index`).
- A text can be shown in several fonts, and the ROM doesn't tell which, so give all fonts with letters the same new characters.
- A glyph should be as high as the others in the font. The game doesn't draw one that sticks out above the display.

Three new characters in each of the 552 fonts with letters in those ROMs: 132 have room in their page, 247 are moved, and 24 share a table with another font. 143 have no room (`no-free-space`) and 6 have too many glyphs. In 27 of the 43 games every font gets them. Junk Yard, where the fonts stay, and The Addams Family, where all 14 are moved, have been tried with Å, Ä and Ö in an emulator, but not in a real machine.

## Code and tables

These functions are for those who study or change the game's code. The library doesn't know what the code does, so test every change, first in an emulator.

**Addresses.** The library uses positions in the ROM file. The game's code uses an address and the number of the page it is in:

```ts
rom.addresses.format(0x8a40d);     // "22:640d" in a ROM of 1 MB
rom.addresses.toGame(0x8a40d);     // { page: 0x22, address: 0x640d }
rom.addresses.toFile(0x22, 0x640d); // 0x8a40d
```

The page is the number that the game uses, and 0xFF for the fixed area at $8000-$FFFF. In `rom.space` and in every `add()`, `page` is instead the position in the file divided by 0x4000.

**Tables.** `rom.readTable(address)` reads a table in the format that the system code of all games uses: the number of entries (2 bytes), their length (1 byte) and the entries. It gives `start`, `end` (the position after the last byte), `count`, `entryLength` and `entries`. It throws if there can't be a table at the position, but other data can look like one, so you have to know that it is there.

**Changing code.** `rom.patch(address, { expected, bytes })` writes `bytes` over `expected`, which has to be as long. If something else is there it throws `unexpected-bytes` and changes nothing, so a change for one version of a game is never written to another.

**Adding code.** `rom.space.add(bytes, page)` writes the bytes in the free space of a page and returns their position. Nothing uses them until the game's code is changed to, for example with `rom.patch()`.

```ts
const routine = rom.space.add(code, Math.floor(callAddress / 0x4000));
const { address } = rom.addresses.toGame(routine);
rom.patch(callAddress, {
  expected: Uint8Array.of(0xbd, 0x67, 0xea),              // JSR $67EA
  bytes: Uint8Array.of(0xbd, address >> 8, address & 255), // JSR to the new code
});
rom.checksum.update();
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
npm run lint        # ESLint and the formatting (Prettier)
npm run format      # format all files with Prettier
npm test            # snapshot tests, see below
npm run test:update # regenerate the snapshots after an intended change
npm run test:coverage  # which parts of src/ the tests run (report in coverage/)
npm run check       # typecheck, lint, tests and build; exit code 0 = OK
```

`npm run check` also runs on GitHub for every push and pull request (`.github/workflows/check.yml`). The snapshot tests are skipped there, because the ROM files are not on GitHub.

To run `npm run check` with your ROM files before every push, turn on the git hook in `.githooks/` once with `npm run hooks:on`. Turn it off again with `npm run hooks:off`.

### Running a ROM in an emulator

`scripts/emulate.cjs` runs a ROM in the [WPC-EMU](https://github.com/neophob/wpc-emu) emulator (a development dependency) without a browser, and shows the display as text. With two ROMs, for example the original and a changed copy, both get the same button presses and only the moments where the displays differ are shown. Time is simulated, so the same ROM and steps always give the same result.

```
node scripts/emulate.cjs --keys "8,escape,2,enter,2" --out frames roms/original.rom changed.rom
```

`--keys` is a comma-separated list: a number waits that many seconds, `escape`, `down`, `up` and `enter` press the coin door buttons, `coin` drops a coin, `start` presses the start button, `sw<n>` toggles switch n, and `play<n>` plays for n seconds by hitting playfield switches in a random order that is the same every time. The emulator's own settings for the game (closed switches, hardware) are taken from its game list by file name. `--out` also saves the frames as BMP pictures, and `--reads <file>` (one ROM only) saves which ROM bytes the game's code read. The emulator skips the ROM's own start-up check, so check the checksum with `rom.checksum.isValid`.

### Snapshot tests

The tests decode every font glyph and full frame image, read every string table and map the free space, in a set of ROM files and compare fingerprints of the results with the saved files in `tests/snapshots/`. This makes it safe to refactor: any change in the decoded output shows up as a failing test.

ROM files are copyrighted and are not part of the repository. Put your ROM files in a `roms/` folder in the project root (it is ignored by git), or set `WPCEDIT_ROMS` to another folder. ROMs that are not present are simply skipped, but one that is there and can't be loaded is an error. `tests/helpers/knownRoms.ts` lists the ROMs the snapshots were made from, and what the library should find in each.

The snapshots show that nothing has changed. That it is right is checked by `tests/gameCode.test.ts`, which runs the games' own drawing code on the processor of WPC-EMU and compares the images.

## License

WPCEdit.js is released under the [ISC license](LICENSE). It is a port of WPC Edit by Garrett Lee, which is public domain.
