import { TriangleAlert } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { type Issue, issueText } from "../contracts/index.ts"
import { TextView, useT } from "../i18n/react.tsx"
import { Banner, Button, JsonField, SegmentedControl } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import { Problems } from "./TypeFields.tsx"
import { useUnreadSchema } from "./unread.ts"

/** What a text of JSON Schema says: what taking it does, or its problems by line. */
export type HandRead =
  | {
      readonly _tag: "Read"
      /** What it says, to compare: two texts that say the same are no change. */
      readonly said: string
      /** The names that go with it though something still reads them, with what. */
      readonly lost: () => ReadonlyArray<{ readonly name: string; readonly by: string }>
      readonly take: () => void
    }
  | {
      readonly _tag: "Problems"
      readonly problems: ReadonlyArray<{ readonly line: number; readonly issue: Issue }>
      /** Laying it out would lose a name written twice. */
      readonly twice: boolean
    }

export interface SchemaByHandProps {
  /** Where a text that does not read yet is kept (`useUnreadProblem([place])`). */
  readonly place: string
  readonly testId: string
  /** What is edited now, to compare, and as its JSON is laid out. */
  readonly said: string
  readonly printed: string
  /** Why it cannot be written as JSON now; `null` when it can. */
  readonly refusal: string | null
  readonly read: (text: string) => HandRead
  /** The names that differ between two `said`, in words; empty when none has one. */
  readonly changed: (from: string, to: string) => string
  readonly label: string
  readonly help: string
  readonly issues?: ReadonlyArray<Issue> | undefined
  /** The same thing, as fields. */
  readonly children: ReactNode
}

/**
 * Something a person edits as fields (`children`) or as one JSON Schema written by hand, the frame
 * of `SpecsEditor` and `SchemaEditor`. Both edit the same thing, so going from one to the other
 * loses nothing. What I write by hand is taken once I leave it, whole; while it does not read it is
 * kept as it is and changes nothing; it waits for my answer when what is edited changed from
 * elsewhere since I started it, or when a name that something still reads would go.
 */
export const SchemaByHand = ({
  place,
  testId,
  said,
  printed,
  refusal,
  read,
  changed,
  label,
  help,
  issues,
  children,
}: SchemaByHandProps) => {
  const t = useT(SdkWebMessages)
  const [unread, setUnread] = useUnreadSchema(place)
  const [mode, setMode] = useState<"fields" | "json">("fields")
  /** Whether my text was not taken: as I left it, or as I asked for the fields. */
  const [held, setHeld] = useState<"left" | "refused" | null>(null)
  const shown = unread !== null || (mode === "json" && refusal === null) ? "json" : "fields"
  const now = unread === null ? null : read(unread.text)
  /** What is lost by taking my text: the names that go though something reads them, with what. */
  const lost = now?._tag === "Read" ? now.lost() : []
  const elsewhere = unread !== null && unread.from !== said
  /** Takes what I wrote by hand, `anyway` past what it asks; `false` when it stays as it is. */
  const take = (anyway = false): boolean => {
    if (now === null) return true
    if (now._tag === "Problems") return false
    const same = now.said === said
    if (!same && !anyway && (elsewhere || lost.length > 0)) return false
    // Its place in the JSON, not the fields, is where I am.
    setMode("json")
    setUnread(null)
    setHeld(null)
    if (!same) now.take()
    return true
  }
  const drop = (next: "fields" | "json") => {
    setUnread(null)
    setHeld(null)
    setMode(next)
  }
  // Left with the page before it was taken: taken as I come back to it.
  useEffect(() => {
    if (!take()) setHeld("left")
  }, [place])
  const notice =
    unread === null ? null : elsewhere ? (
      <Banner
        tone="waiting"
        icon={TriangleAlert}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => drop("json")}>
              {t("specs.takeDraft")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                // From here on it is written over what the draft says now.
                if (lost.length === 0 && take(true)) return
                setUnread({ ...unread, from: said })
                setHeld("left")
              }}
            >
              {t("specs.keepMine")}
            </Button>
          </>
        }
      >
        {t("specs.changed", { names: changed(unread.from, said) })}
      </Banner>
    ) : now?._tag === "Problems" ? (
      <Banner
        tone={held === "refused" ? "danger" : "waiting"}
        icon={TriangleAlert}
        actions={
          <Button variant="secondary" size="sm" onClick={() => drop("fields")}>
            {t("specs.dropUnread")}
          </Button>
        }
      >
        {t("specs.unread")}
      </Banner>
    ) : held !== null && lost.length > 0 ? (
      <Banner
        tone="waiting"
        icon={TriangleAlert}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => drop("json")}>
              {t("specs.dropUnread")}
            </Button>
            <Button variant="danger" size="sm" onClick={() => take(true)}>
              {t("specs.takeAnyway")}
            </Button>
          </>
        }
      >
        <p>{t("specs.losing")}</p>
        <ul className="flex flex-col gap-1">
          {lost.map(({ name, by }) => (
            <li key={name}>
              <code className="font-mono text-mono-sm">{name}</code>: {by}
            </li>
          ))}
        </ul>
      </Banner>
    ) : null
  // Under the text, which does not move as I write; above it once going to the fields was refused.
  const placed =
    notice === null ? null : (
      <div role={held === "refused" || elsewhere ? "alert" : undefined}>{notice}</div>
    )
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid={testId}>
      <div className="flex justify-end">
        <SegmentedControl
          aria-label={t("specs.mode")}
          size="sm"
          value={shown}
          onChange={(next) => {
            const taken = take()
            setHeld(taken ? null : "refused")
            if (taken) setMode(next)
          }}
          options={[
            { value: "fields", label: t("specs.mode.fields") },
            {
              value: "json",
              label: t("specs.mode.json"),
              ...(refusal === null ? {} : { disabled: true, hint: refusal }),
            },
          ]}
        />
      </div>
      {shown === "json" ? (
        <>
          {held === "refused" ? placed : null}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: it only hears its field being left */}
          <div
            onBlur={() => {
              if (!take()) setHeld((now) => now ?? "left")
            }}
            // Caught on its way down: the page's own shortcut then saves it with the rest.
            onKeyDownCapture={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s" && !take()) {
                setHeld((now) => now ?? "left")
              }
            }}
          >
            <JsonText
              said={said}
              printed={printed}
              read={read}
              label={label}
              help={help}
              issues={issues}
              unread={unread?.text ?? null}
              onUnread={(text) => {
                setMode("json")
                setHeld(null)
                setUnread(text === null ? null : { text, from: unread?.from ?? said })
              }}
            />
          </div>
          {held === "refused" ? null : placed}
        </>
      ) : (
        children
      )}
    </div>
  )
}

const JsonText = ({
  said,
  printed,
  read,
  label,
  help,
  issues = [],
  unread,
  onUnread,
}: Pick<SchemaByHandProps, "said" | "printed" | "read" | "label" | "help" | "issues"> & {
  /** What I wrote that was not taken yet; `null` when the text says what is edited. */
  readonly unread: string | null
  readonly onUnread: (text: string | null) => void
}) => {
  const t = useT(SdkWebMessages)
  /** The text as it is laid out, and what it says; `null` for nothing. */
  const [laid, setLaid] = useState(() => ({ text: printed, of: said as string | null }))
  // Changed from elsewhere (undone, written by Claude): written again. Mine stays laid out as I did.
  if (unread === null && laid.of !== said) setLaid({ text: printed, of: said })
  const text = unread ?? laid.text
  const now = read(text)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-small text-secondary">{help}</p>
      <JsonField
        aria-label={label}
        value={text}
        onChange={(next) => {
          const then = read(next)
          const of = then._tag === "Read" ? then.said : null
          setLaid({ text: next, of })
          // What the draft holds may not read either: laid out as it was, nothing is mine.
          onUnread(of === said || next === printed ? null : next)
        }}
        problems={
          now._tag === "Read"
            ? []
            : now.problems.map(({ line, issue }) => ({
                line,
                at: issue.at,
                words: <TextView text={issueText(issue)} />,
              }))
        }
        tidy={now._tag === "Read" || !now.twice}
        fine={t("specs.jsonFine")}
        minLines={10}
      />
      <Problems issues={now._tag === "Read" ? issues : []} className="" />
    </div>
  )
}
