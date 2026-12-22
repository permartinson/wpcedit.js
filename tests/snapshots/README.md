# Snapshot files

Each file holds the fingerprints of everything the library decodes from one ROM. Files are named after the first 10 characters of the ROM's SHA-1, so your ROM files can be named anything.

`tests/helpers/knownRoms.ts` lists which game each file belongs to, with the number of fonts, images and strings it should have.

## When a test fails

The diff shows which line changed: a font (`font 3 …`) or a full frame image (`17: …`).

- If the change was **not** intended, the code change broke something.
- If the change **was** intended (for example a bug fix), run `npm run test:update`, check the diff in git, and explain the change in the pull request and in `CHANGELOG.md`.

A ROM without a snapshot file gets one written the first time the tests run. Look at its images before you trust it: a snapshot shows that nothing has changed, not that it is right. `tests/knownRoms.test.ts` and `tests/gameCode.test.ts` check that.
