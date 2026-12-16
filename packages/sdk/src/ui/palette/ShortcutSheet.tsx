import { Fragment, useState } from "react"
import { useT } from "../internal/i18n.tsx"
import { isText, type TextOrNode, useWords, useWordsString } from "../internal/text.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Dialog } from "../overlay/Dialog.tsx"
import { foldText } from "../primitives/comboboxOptions.ts"
import { KeyCombo } from "../primitives/Kbd.tsx"
import { SearchField } from "../primitives/SearchField.tsx"

export interface ShortcutEntry {
  readonly id: string
  readonly label: TextOrNode
  /** `Mod+K`; a sequence as several combos: `["g", "s"]` reads "g then s". */
  readonly keys: string | ReadonlyArray<string>
  /** Other keys that do the same (`j` or `↓`), shown after "or". */
  readonly alternatives?: ReadonlyArray<string | ReadonlyArray<string>> | undefined
  /** Other words that find it. */
  readonly keywords?: ReadonlyArray<string> | undefined
}

/** One way to press it: a combo, or a sequence of combos. */
const Keys = ({
  keys,
  then,
}: {
  readonly keys: string | ReadonlyArray<string>
  readonly then: string
}) =>
  typeof keys === "string" ? (
    <KeyCombo keys={keys} />
  ) : (
    keys.map((one, index) => (
      <Fragment key={`${one}-${index}`}>
        {index > 0 ? <span>{then}</span> : null}
        <KeyCombo keys={one} />
      </Fragment>
    ))
  )

export interface ShortcutGroup {
  readonly id: string
  readonly title: TextOrNode
  readonly shortcuts: ReadonlyArray<ShortcutEntry>
}

export interface ShortcutSheetProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** Every shortcut that exists now, from the registry: the sheet knows none by itself. */
  readonly groups: ReadonlyArray<ShortcutGroup>
}

/**
 * The keyboard shortcuts (`?`): a dialog with a search field and the groups in two
 * columns from 768 px, each line its label and its keys.
 */
export const ShortcutSheet = ({ open, onOpenChange, groups }: ShortcutSheetProps) => {
  const t = useT(ComponentsMessages)
  const words = useWords()
  const say = useWordsString()
  const [query, setQuery] = useState("")
  const wanted = foldText(query.trim())
  const plain = (label: TextOrNode): string =>
    isText(label) || typeof label === "string" ? say(label) : ""
  const shown = groups
    .map((group) => ({
      group,
      shortcuts:
        wanted === ""
          ? group.shortcuts
          : group.shortcuts.filter((entry) =>
              [plain(entry.label), plain(group.title), ...(entry.keywords ?? [])].some((word) =>
                foldText(word).includes(wanted),
              ),
            ),
    }))
    .filter((entry) => entry.shortcuts.length > 0)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("")
        onOpenChange(next)
      }}
      size="lg"
      title={t("shortcutsTitle")}
    >
      {/* The search stays on top while the groups scroll under it, down to a last margin. */}
      <div className="flex flex-col gap-5 pb-2">
        <div className="sticky -top-4 z-10 -mx-5 -mt-4 bg-overlay px-5 pt-4 pb-1">
          <SearchField value={query} onChange={setQuery} placeholder={t("shortcutsSearch")} />
        </div>
        {shown.length === 0 ? (
          <p className="py-6 text-center text-small text-secondary">{t("noMatch")}</p>
        ) : (
          <div className="columns-1 gap-8 md:columns-2">
            {shown.map(({ group, shortcuts }) => (
              <section key={group.id} className="mb-5 break-inside-avoid">
                <h3 className="mb-1.5 text-caption font-semibold tracking-wide text-tertiary uppercase">
                  {words(group.title)}
                </h3>
                <dl className="flex flex-col">
                  {shortcuts.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex min-h-8 items-center justify-between gap-4 border-b border-subtle py-1 last:border-b-0"
                    >
                      <dt className="min-w-0 text-body text-primary">{words(entry.label)}</dt>
                      <dd className="flex shrink-0 items-center gap-1.5 text-caption text-tertiary">
                        {[entry.keys, ...(entry.alternatives ?? [])].map((keys, index) => (
                          <Fragment key={index}>
                            {index > 0 ? <span>{t("keysOr")}</span> : null}
                            <Keys keys={keys} then={t("sequenceThen")} />
                          </Fragment>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  )
}
