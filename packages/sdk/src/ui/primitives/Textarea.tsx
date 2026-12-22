import {
  type ChangeEvent,
  type Ref,
  type TextareaHTMLAttributes,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react"
import { cx } from "../internal/cx.ts"
import { useMergedRefs } from "../internal/useMergedRefs.ts"
import { FIELD_FRAME } from "./Input.tsx"

const LINE_HEIGHT = 20
const PADDING_Y = 12 // 6 px above and below
const BORDER_Y = 2

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Grows with its text between `minRows` and `maxRows` (or `maxHeight`), then scrolls. */
  readonly autosize?:
    | {
        readonly minRows: number
        readonly maxRows?: number | undefined
        readonly maxHeight?: string | undefined
      }
    | undefined
  readonly invalid?: boolean | undefined
  /** Mono text: code, scripts, JSON. */
  readonly mono?: boolean | undefined
  readonly ref?: Ref<HTMLTextAreaElement>
}

/** A multi-line text field. */
export const Textarea = ({
  autosize,
  invalid = false,
  mono = false,
  className,
  onChange,
  ref,
  rows,
  style,
  ...props
}: TextareaProps) => {
  const own = useRef<HTMLTextAreaElement | null>(null)
  const setRefs = useMergedRefs(own, ref)

  const minRows = autosize?.minRows
  const maxRows = autosize?.maxRows
  const fit = useCallback(() => {
    const node = own.current
    if (node === null || minRows === undefined) return
    // Measuring sets the height to auto for a moment: keep the page where it was.
    const scroller = document.scrollingElement
    const scrolled = scroller?.scrollTop ?? 0
    node.style.height = "auto"
    const min = minRows * LINE_HEIGHT + PADDING_Y + BORDER_Y
    const max =
      maxRows === undefined
        ? Number.POSITIVE_INFINITY
        : maxRows * LINE_HEIGHT + PADDING_Y + BORDER_Y
    node.style.height = `${Math.min(Math.max(node.scrollHeight + BORDER_Y, min), max)}px`
    if (scroller) scroller.scrollTop = scrolled
  }, [minRows, maxRows])

  useLayoutEffect(fit, [fit, props.value])

  // Hidden, it has no height to measure: measured again as it shows.
  useEffect(() => {
    const node = own.current
    if (node === null || minRows === undefined || typeof ResizeObserver === "undefined") return
    let shown = true
    const observer = new ResizeObserver(([entry]) => {
      const now = (entry?.contentRect.width ?? 0) > 0
      if (now && !shown) fit()
      shown = now
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [fit, minRows])

  return (
    <textarea
      ref={setRefs}
      rows={autosize === undefined ? (rows ?? 3) : autosize.minRows}
      aria-invalid={invalid || undefined}
      data-invalid={invalid ? "" : undefined}
      onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
        onChange?.(event)
        if (props.value === undefined) fit()
      }}
      style={
        autosize?.maxHeight === undefined ? style : { ...style, maxHeight: autosize.maxHeight }
      }
      className={cx(
        "block w-full px-3 py-2 outline-hidden placeholder:text-tertiary",
        FIELD_FRAME,
        "disabled:cursor-not-allowed disabled:opacity-60",
        mono ? "font-mono text-mono" : "text-body",
        autosize === undefined ? "resize-y" : "resize-none",
        className,
      )}
      {...props}
    />
  )
}
