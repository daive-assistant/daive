/**
 * The words of a source that may be classes of Tailwind: what stands between quotes and spaces.
 * Too many is fine, Tailwind makes nothing of a word that is not one of its classes. Pure.
 */
export const wordsOf = (source: string): ReadonlyArray<string> => [
  ...new Set(
    source
      .split(/[\s"'`]+/)
      .filter((word) => word !== "" && word.length <= 200 && /^[!@a-z\-[*]/.test(word)),
  ),
]
