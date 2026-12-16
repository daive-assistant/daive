import { useCallback, useState } from "react"

/**
 * A value a component owns until its parent gives one: `value` wins when defined, else the
 * component keeps its own, starting at `defaultValue`.
 */
export const useControllable = <A>(
  value: A | undefined,
  defaultValue: A,
  onChange?: (next: A) => void,
): readonly [A, (next: A) => void] => {
  const [own, setOwn] = useState(defaultValue)
  const controlled = value !== undefined
  const set = useCallback(
    (next: A) => {
      if (!controlled) setOwn(next)
      onChange?.(next)
    },
    [controlled, onChange],
  )
  return [controlled ? value : own, set] as const
}
