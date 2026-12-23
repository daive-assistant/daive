import type { Reuse, Text } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Button, toast } from "@daive/sdk/ui"
import { HostContext, type LaunchButtonProps, navigate, runAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Play } from "lucide-react"
import { type ReactNode, useContext, useEffect, useRef, useState } from "react"
import { pageOfRunAtom, sessionOfRunAtom } from "../data/catalog.ts"
import { launch } from "../data/launchStore.ts"
import { CatalogWebMessages } from "../messages.ts"
import { opensPage, opensSession, routeAfterLaunch } from "../model/launchModel.ts"
import { useReadyLaunch } from "./useReadyLaunch.ts"

/** The label of a run `reuse` names, read as its page reads it; `null` until known. */
const RunName = ({
  run,
  known,
  unknown,
}: {
  readonly run: string
  readonly known: (label: string) => Text
  readonly unknown: Text
}) => {
  const show = useText()
  const read = useAtomValue(runAtom(run))
  return <>{show(AsyncResult.isSuccess(read) ? known(show(read.value.label)) : unknown)}</>
}

/** What a launch keeps of the runs before (`reuse`), each in its words, joined by `·`. */
const KeptOf = ({ reuse }: { readonly reuse: Reuse }) => {
  const t = useT(CatalogWebMessages)
  const parts: ReadonlyArray<{ readonly key: string; readonly node: ReactNode }> = [
    ...(reuse.run === null
      ? []
      : [
          {
            key: "run",
            node: (
              <RunName
                run={reuse.run}
                known={(run) => CatalogWebMessages.text("launchButton.keeps", { run })}
                unknown={CatalogWebMessages.text("launchButton.keepsUnknown")}
              />
            ),
          },
        ]),
    ...[...new Set(Object.values(reuse.adopt))].map((run) => ({
      key: `adopt:${run}`,
      node: (
        <RunName
          run={run}
          known={(name) => CatalogWebMessages.text("launchButton.adopts", { run: name })}
          unknown={CatalogWebMessages.text("launchButton.adoptsUnknown")}
        />
      ),
    })),
    ...(reuse.items === null
      ? []
      : [{ key: "items", node: t("launchButton.items", { n: reuse.items }) }]),
  ]
  return (
    <>
      {parts.map((part, index) => (
        <span key={part.key}>
          {index === 0 ? null : " · "}
          {part.node}
        </span>
      ))}
    </>
  )
}

/**
 * `Host.LaunchButton`: the core's button, which a plugin places instead of a « Launch » of its
 * own. Under its label it says on what it launches and what it keeps of the runs before
 * (`reuse`). It plans the launch as the dialog does (the same plan, the same reads); a click
 * launches at once when the plan is ready, the request carrying `reuse`, and opens the launch
 * dialog on the same input otherwise (a value to type, a workspace to pick, an action to choose,
 * a batch). A refusal is told in a toast. `shortcut` answers while it is mounted.
 */
export const LaunchButton = ({ input, label, shortcut }: LaunchButtonProps) => {
  const show = useText()
  const f = useFormatters()
  const { catalog, launchable, snapshots, ready, start } = useReadyLaunch(input)
  const reuse = input.reuse ?? null
  const [busy, setBusy] = useState(false)
  const sessionOf = useAtomSet(sessionOfRunAtom, { mode: "promiseExit" })
  const pageOf = useAtomSet(pageOfRunAtom, { mode: "promiseExit" })

  const press = async () => {
    if (!ready || launchable === null || catalog === null) {
      launch(input)
      return
    }
    setBusy(true)
    const outcome = await start()
    if (outcome._tag === "Refused") {
      setBusy(false)
      toast({ tone: "danger", title: show(outcome.message) })
      return
    }
    const { run } = outcome
    input.onLaunched?.(run.id)
    const session = opensSession(launchable.subject)
    const opened = input.after !== "stay" && session ? await sessionOf(run.id) : null
    const page =
      input.after !== "stay" && opensPage(catalog.catalog, launchable.subject)
        ? await pageOf(run.id)
        : null
    setBusy(false)
    const route = routeAfterLaunch(
      input.after,
      run.id,
      opened !== null && Exit.isSuccess(opened) ? opened.value : null,
      page !== null && Exit.isSuccess(page) ? page.value : null,
    )
    if (route !== null) navigate(route)
  }

  // The shortcut runs the press of now, never the one of the first render.
  const pressRef = useRef(press)
  pressRef.current = press
  const busyRef = useRef(busy)
  busyRef.current = busy
  // Registered with the app's shortcuts (the `?` sheet lists it), through the host it is given by.
  const registerShortcut = useContext(HostContext)?.registerShortcut
  useEffect(
    () =>
      shortcut === undefined || registerShortcut === undefined
        ? undefined
        : registerShortcut({
            id: "core.launchButton",
            keys: [shortcut],
            scope: "editor",
            group: CatalogWebMessages.text("launchButton.shortcuts"),
            label,
            run: () => {
              if (!busyRef.current) void pressRef.current()
            },
          }),
    [shortcut, label, registerShortcut],
  )

  // On what it launches: the targets as read, their references until then.
  const on =
    snapshots !== null && snapshots.length > 0
      ? f.list(snapshots.map((one) => one.label))
      : input.targets.length > 0
        ? f.list(input.targets.map((one) => one.id))
        : null
  return (
    <span className="inline-flex min-w-0 flex-col items-stretch gap-1">
      <Button
        variant="primary"
        icon={Play}
        pending={busy}
        disabled={catalog === null}
        onClick={() => void press()}
        {...(shortcut === undefined ? {} : { shortcut, showShortcut: true })}
        data-ready={ready ? "" : undefined}
      >
        {show(label)}
      </Button>
      {on === null && reuse === null ? null : (
        <span
          className="min-w-0 truncate text-small text-secondary"
          data-testid="launch-button-says"
        >
          {on === null ? null : <span className="font-mono text-mono-sm">{on}</span>}
          {on !== null && reuse !== null && hasKept(reuse) ? " · " : null}
          {reuse === null ? null : <KeptOf reuse={reuse} />}
        </span>
      )}
    </span>
  )
}

/** Whether `reuse` keeps anything `KeptOf` says. */
const hasKept = (reuse: Reuse): boolean =>
  reuse.run !== null || Object.keys(reuse.adopt).length > 0 || reuse.items !== null
