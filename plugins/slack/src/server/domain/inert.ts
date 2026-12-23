/**
 * A text as it leaves for Slack (pure): its three characters that write something else than
 * themselves are escaped, the only escapes Slack knows. `<@U…>`, `<!here>` and `<https://…|words>`
 * then read as they were typed: no text that leaves can mention anyone, nor hide an address behind
 * words.
 */
export const inertOf = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

/**
 * The characters nobody sees where a text shows, or that show it in another order than it has:
 * controls but the tab and the ends of line, marks of direction, those without a width, blank
 * letters, selectors of a variant and tags.
 */
const UNSEEN = String.raw`[\0-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]`

/** The scripts whose letters are joined, or kept apart, by a character without a width. */
const JOINING = String.raw`[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}]`

/** Those that are part of what is seen: in an emoji, in a flag made of tags, between such letters. */
const PART_OF_SEEN = [
  String.raw`\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F}`,
  String.raw`[0-9#*]\uFE0F\u20E3`,
  String.raw`(?<=\p{Extended_Pictographic})[\uFE0E\uFE0F]`,
  String.raw`(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?=\p{Extended_Pictographic})`,
  `(?<=${JOINING})[\\u200C\\u200D](?=${JOINING})`,
].join("|")

/** `text` without the characters nobody can see: what is left leaves as it shows (pure). */
export const withoutUnseen = (text: string): string =>
  text.replace(new RegExp(`(${PART_OF_SEEN})|${UNSEEN}`, "gu"), (_, seen?: string) => seen ?? "")
