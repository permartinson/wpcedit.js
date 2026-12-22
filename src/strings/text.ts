import { WpcEditError } from "../WpcEditError.js";

const BACKSLASH = 0x5c;

/** The bytes that are the same in ASCII, from the space to the tilde. */
function isAscii(byte: number): boolean {
  return byte >= 0x20 && byte < 0x7f;
}

/**
 * Writes string bytes as text. Bytes 0x20-0x7E are themselves, except the
 * backslash, which is written `\\`. All other bytes are written `\xNN`
 * (two hex digits). 0x0A is often the start of a layout code, followed by
 * two characters such as `C2`. `unescapeText()` turns the text back into the
 * same bytes.
 */
export function escapeText(bytes: Uint8Array): string {
  return Array.from(bytes, escapeByte).join("");
}

function escapeByte(byte: number): string {
  if (byte === BACKSLASH) {
    return "\\\\";
  }
  return isAscii(byte)
    ? String.fromCharCode(byte)
    : `\\x${byte.toString(16).toUpperCase().padStart(2, "0")}`;
}

/** Turns text from `escapeText()` back into bytes. Throws for text it can't read. */
export function unescapeText(text: string): Uint8Array {
  const bytes: number[] = [];
  let position = 0;
  while (position < text.length) {
    const code = text.charCodeAt(position);
    if (code === BACKSLASH) {
      const escape = /^\\(?:\\|x([0-9A-Fa-f]{2}))/.exec(text.slice(position, position + 4));
      if (escape === null) {
        throw new WpcEditError(
          "invalid-text",
          `Unexpected escape at position ${position} in "${text}"`,
        );
      }
      const [whole, digits] = escape;
      bytes.push(digits === undefined ? BACKSLASH : parseInt(digits, 16));
      position += whole.length;
    } else if (isAscii(code)) {
      bytes.push(code);
      position++;
    } else {
      throw new WpcEditError(
        "invalid-text",
        `Unexpected character at position ${position} in "${text}"`,
      );
    }
  }
  return new Uint8Array(bytes);
}
