import {
  type CatalogSnapshot,
  type TargetRef,
  type TargetSummary,
  type Text,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Dialog, Input, Spinner } from "@daive/sdk/ui"
import {
  catalogAtom,
  causeTextOf,
  type LaunchInput,
  useHost,
  useShortcut,
  useTargetKindIcon,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Play, Search } from "lucide-react"
import { type ReactNode, useDeferredValue, useMemo, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { WorkflowDocument } from "../../shared/document.ts"
import { endedRunsAtom } from "../data/atoms.ts"
import { parsedTargetsAtom } from "../data/runs.ts"

/** The targets of the last runs offered before I type anything. */
const RECENT = 6

/** The kinds of target a workflow starts from, for its launch from here; none: nothing to give. */
export const launchKindsOf = (document: WorkflowDocument): ReadonlyArray<string> => {
  const kinds = (document.bindings ?? []).map((one) => one.kind)
  // The launch dialog has its own choice of a workspace.
  return kinds.includes(WORKSPACE_KIND) ? [] : kinds
}

interface Choice {
  readonly ref: TargetRef
  readonly label: string
  readonly title: string | null
}

const choiceOf = (one: TargetSummary): Choice => ({
  ref: one.ref,
  label: one.label,
  title: one.title,
})

/** The choices for what I typed, or what my last runs were on. */
const Choices = ({
  kinds,
  query,
  onPick,
}: {
  readonly kinds: ReadonlyArray<string>
  readonly query: string
  readonly onPick: (ref: TargetRef) => void
}) => {
  const t = useT(WorkflowsMessages)
  const iconOf = useTargetKindIcon()
  const typed = useDeferredValue(query.trim())
  const parsed = useAtomValue(parsedTargetsAtom(typed))
  const runs = useAtomValue(endedRunsAtom)
  const recent = useMemo(() => {
    const seen = new Map<string, Choice>()
    for (const run of AsyncResult.isSuccess(runs) ? runs.value : []) {
      for (const { kind, id, label } of Object.values(run.targets).flat()) {
        if (kinds.includes(kind) && !seen.has(`${kind}:${id}`)) {
          seen.set(`${kind}:${id}`, { ref: { kind, id }, label, title: null })
        }
      }
    }
    return [...seen.values()].slice(0, RECENT)
  }, [runs, kinds])

  if (typed !== "" && AsyncResult.isInitial(parsed)) return <Spinner size={16} />
  if (typed !== "" && AsyncResult.isFailure(parsed)) {
    return (
      <p className="text-small text-danger">
        <TextView text={causeTextOf(parsed.cause)} />
      </p>
    )
  }
  const found =
    typed === ""
      ? recent
      : AsyncResult.isSuccess(parsed)
        ? parsed.value.filter((one) => kinds.includes(one.ref.kind)).map(choiceOf)
        : []
  if (found.length === 0) {
    return (
      <p className="text-small text-secondary">
        {t(typed === "" ? "launchOn.hint" : "launchOn.nothing")}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-1.5">
      {typed === "" ? (
        <h3 className="text-small font-medium text-secondary">{t("launchOn.recent")}</h3>
      ) : null}
      <ul className="flex flex-col divide-y divide-subtle overflow-hidden rounded-lg border border-default">
        {found.map((one) => {
          const Icon = iconOf(one.ref.kind)
          return (
            <li key={`${one.ref.kind}:${one.ref.id}`}>
              <button
                type="button"
                onClick={() => onPick(one.ref)}
                className="flex min-h-row w-full items-center gap-2.5 px-3 py-2 text-left transition-colors duration-fast hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                <Icon aria-hidden className="size-4 shrink-0 text-tertiary" />
                <span className="shrink-0 font-medium text-primary">{one.label}</span>
                {one.title === null ? null : (
                  <span className="truncate text-small text-secondary">{one.title}</span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** What waits for a target: the launch, and the kinds it takes. */
interface Asked {
  readonly input: LaunchInput
  readonly kinds: ReadonlyArray<string>
}

/**
 * Launches a workflow from its card or its editor, where no target was picked beforehand: when it
 * starts from one, a dialog asks which first (its reference, or one of my last runs), then the
 * launch goes on as from the target's own menu. `dialog` is to be drawn by who launches.
 */
export const useLaunchOn = (): {
  readonly launch: (input: LaunchInput, kinds: ReadonlyArray<string>) => void
  readonly dialog: ReactNode
} => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const host = useHost()
  const read = useAtomValue(catalogAtom)
  const catalog: CatalogSnapshot | null = AsyncResult.isSuccess(read) ? read.value : null
  const [asked, setAsked] = useState<Asked | null>(null)
  const [query, setQuery] = useState("")
  const launch = (input: LaunchInput, kinds: ReadonlyArray<string>) => {
    if (input.targets.length > 0 || kinds.length === 0) {
      host.launch(input)
      return
    }
    setQuery("")
    setAsked({ input, kinds })
  }
  const names = (asked?.kinds ?? []).map((kind) => {
    const info = catalog?.targetKinds.find((one) => one.kind === kind)
    return info === undefined ? kind : text(info.label)
  })
  const dialog = (
    <Dialog
      open={asked !== null}
      onOpenChange={(open) => {
        if (!open) setAsked(null)
      }}
      title={t("launchOn.title")}
      description={t("launchOn.description", { kinds: names.join(", ") })}
    >
      {asked === null ? null : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            // `↵` picks the first one found.
            event.preventDefault()
            event.currentTarget.querySelector<HTMLButtonElement>("ul button")?.click()
          }}
        >
          <Input
            leading={<Search aria-hidden className="size-4 text-tertiary" />}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("launchOn.placeholder")}
            aria-label={t("launchOn.placeholder")}
          />
          <Choices
            kinds={asked.kinds}
            query={query}
            onPick={(ref) => {
              setAsked(null)
              host.launch({ ...asked.input, targets: [ref] })
            }}
          />
        </form>
      )}
    </Dialog>
  )
  return { launch, dialog }
}

/** A try's button when the workflow starts from a target I have not given yet: it asks for it. */
export const LaunchOnButton = ({
  id,
  label,
  shortcut,
  onClick,
}: {
  readonly id: string
  readonly label: Text
  readonly shortcut?: string | undefined
  readonly onClick: () => void
}) => {
  const text = useText()
  useShortcut(
    {
      id: `workflows.launchOn.${id}`,
      keys: shortcut === undefined ? [] : [shortcut],
      scope: "editor",
      group: WorkflowsMessages.text("bench.keys"),
      label,
      run: onClick,
    },
    [onClick],
  )
  return (
    <Button
      variant="primary"
      icon={Play}
      onClick={onClick}
      {...(shortcut === undefined ? {} : { shortcut, showShortcut: true })}
    >
      {text(label)}
    </Button>
  )
}
