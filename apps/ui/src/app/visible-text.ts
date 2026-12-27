// What the user approves must look like what gets written. Characters that are
// not drawn, or that change the order of the text around them, are spelled out.

/**
 * Control and format characters, line separators and everything Unicode says
 * can be left undrawn. Tab is a normal part of code; U+FE0F only picks the
 * colour form of an emoji.
 */
const HIDDEN =
  /(?!\t|\uFE0F)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;

/** `text` with every hidden character written as `⟨U+202E⟩`. */
export function visibleText(text: string): string {
  return text.replace(HIDDEN, (character) => {
    const code = character.codePointAt(0) ?? 0;
    return `⟨U+${code.toString(16).toUpperCase().padStart(4, "0")}⟩`;
  });
}

export function hasHiddenText(lines: readonly string[]): boolean {
  return lines.some((line) => visibleText(line) !== line);
}

/** Where the hidden characters of a text with `\n` are. */
export function hiddenRanges(text: string): { start: number; end: number }[] {
  return [...text.matchAll(HIDDEN)]
    .filter(([character]) => character !== "\n")
    .map(({ index, 0: character }) => ({
      start: index,
      end: index + character.length,
    }));
}
