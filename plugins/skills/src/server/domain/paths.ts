/**
 * Whether `relative` names a file inside a skill's folder: `/` between segments, none empty,
 * hidden, `.` or `..`, no backslash, not absolute.
 */
export const isSafeRelative = (relative: string): boolean =>
  relative.length > 0 &&
  relative.length <= 512 &&
  !relative.includes("\\") &&
  !relative.includes("\0") &&
  !relative.startsWith("/") &&
  relative.split("/").every((segment) => segment !== "" && !segment.startsWith("."))

/** Whether `bytes` look like a binary file: a NUL in their first 8,000. */
export const looksBinary = (bytes: Uint8Array): boolean => bytes.subarray(0, 8000).includes(0)

/** The largest supporting file the editor opens. */
export const TEXT_MAX = 256 * 1024
