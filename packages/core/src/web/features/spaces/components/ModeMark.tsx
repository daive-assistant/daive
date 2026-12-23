import type { Mode } from "../model/mode.ts"

/**
 * Daive's mark as each mode wears it, round: a hard hat and open eyes in Build, headphones and
 * eyes closed on one thing in Focus. Both are always drawn, and `index.css` moves from one to the
 * other (`data-mode`): the hat flies off as the headphones come down. `moved`: whether the mode
 * changed since the mark is there; it turns on itself then, and stays still at first. Decorative:
 * its button says the mode.
 */
export const ModeMark = ({ mode, moved }: { readonly mode: Mode; readonly moved: boolean }) => (
  <span
    aria-hidden
    data-mode={mode}
    data-moved={moved ? "" : undefined}
    className="daive-mode relative block size-full overflow-hidden rounded-full bg-linear-to-br from-brand-from to-brand-to text-primary-fg"
  >
    <span className="daive-mode-calm absolute inset-0 bg-linear-to-br from-info-dot to-brand-to" />
    <svg
      aria-hidden="true"
      viewBox="0 0 32 32"
      className="relative size-full"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* The "D" of `BrandMark`, smaller, with room above for what it wears. */}
      <g transform="translate(16 18) scale(0.7) translate(-16.25 -16)">
        <path d="M7.5 6H15a10 10 0 0 1 0 20H7.5z" strokeWidth="3" />
        <path className="daive-mode-open" d="M12.75 11.5v3M18.25 11.5v3" strokeWidth="2.5" />
        <path
          className="daive-mode-closed"
          d="M11 12.5q1.4 1.75 2.8 0M17.2 12.5q1.4 1.75 2.8 0"
          strokeWidth="2.25"
        />
        <path d="M12.25 18.75q3.25 2.75 6.5 0" strokeWidth="2.25" />
      </g>
      <g className="daive-mode-hat text-warning-dot">
        <path d="M9.5 11a6.5 6.5 0 0 1 13 0z" fill="currentColor" strokeWidth="1" />
        <path d="M7.5 11.5h17" strokeWidth="2.25" />
        <path d="M16 4.5v3.5" className="text-primary-fg" strokeWidth="1.75" />
      </g>
      <g className="daive-mode-phones text-warning-dot">
        <path d="M7.5 18v-2.5a8.5 9 0 0 1 17 0V18" strokeWidth="2" />
        <path d="M7.5 17.5v4M24.5 17.5v4" strokeWidth="4" />
      </g>
    </svg>
  </span>
)
