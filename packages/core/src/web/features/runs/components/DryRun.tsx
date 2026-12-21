import type { Run, WouldDo } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, Disclosure, Section, SkeletonText } from "@daive/sdk/ui"
import { catalogAtom, hrefOf, runAtom } from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { CircleAlert, FlaskConical, ShieldQuestionMark, SquarePen, Terminal } from "lucide-react"
import { OperationPreviewView } from "../../sessions/index.ts"
import { wouldDosAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { runRoute } from "../model/runsModel.ts"

/**
 * What a dry run held, said at the top of its page: how many writes, that none of them was sent
 * through Daive (never that nothing left the machine: Daive does not know it), and what it does
 * not hold, folded.
 */
export const DryRunBanner = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(wouldDosAtom(run.id))
  const held = AsyncResult.isSuccess(result)
    ? result.value.items.length + result.value.dropped
    : null
  // What its kind says its code does that Daive does not hold (a script's own commands).
  const catalog = useAtomValue(catalogAtom)
  const notice = AsyncResult.isSuccess(catalog)
    ? catalog.value.actionKinds.find((one) => one.kind === run.subject.kind)?.dryRunNotice
    : undefined
  return (
    <Banner tone="info" icon={FlaskConical}>
      <span className="flex flex-col gap-2">
        <span>
          <span className="font-medium">{t("dryRun")}.</span>{" "}
          {held === null ? null : t("dryRun.held", { n: held })}
        </span>
        {notice === undefined ? null : (
          <span className="font-medium">
            <TextView text={notice.after} />
          </span>
        )}
        <Disclosure title={t("dryRun.notHeldTitle")}>
          <span className="flex flex-col gap-1.5 pt-1">
            <span>
              <span className="font-medium">{t("dryRun.heldLabel")}</span> {t("dryRun.heldBody")}
            </span>
            <span>
              <span className="font-medium">{t("dryRun.notHeldLabel")}</span>{" "}
              {t("dryRun.notHeldBody")}
            </span>
            <span>
              <span className="font-medium">{t("dryRun.differentLabel")}</span>{" "}
              {t("dryRun.differentBody")}
            </span>
          </span>
        </Disclosure>
      </span>
    </Banner>
  )
}

/** What Claude Code asked for, as it can be read: a command, or its input as JSON. */
const askedTextOf = (input: string): string => {
  try {
    const parsed: unknown = JSON.parse(input)
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "command" in parsed &&
      typeof parsed.command === "string"
    ) {
      return parsed.command
    }
  } catch {
    // Cut, or not JSON: shown as it was kept.
  }
  return input
}

/** The step a write was held in, by its label, a link to its page. */
const StepName = ({ id }: { readonly id: string }) => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(runAtom(id))
  return (
    <a href={hrefOf(runRoute(id))} className="text-link hover:underline">
      {AsyncResult.isSuccess(result) ? (
        <TextView text={result.value.label} />
      ) : (
        t("dryRun.step", { step: id })
      )}
    </a>
  )
}

/** One write held: what a live run would have shown on its card, or what Claude Code asked. */
const WouldDoItem = ({ item, root }: { readonly item: WouldDo; readonly root: string }) => {
  const t = useT(RunsWebMessages)
  const f = useFormatters()
  const command = item.door === "claude" && item.name === "Bash"
  const Icon = item.door !== "claude" ? SquarePen : command ? Terminal : ShieldQuestionMark
  return (
    <li className="flex flex-col gap-2 px-4 py-3" data-testid="would-do">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Icon aria-hidden className="size-4 shrink-0 text-secondary" />
        <span className="font-medium text-primary">
          {item.preview !== null ? (
            <TextView text={item.preview.label} />
          ) : command ? (
            t("dryRun.runCommand")
          ) : (
            t("dryRun.useTool", { tool: item.name })
          )}
        </span>
        {item.door === "claude" ? (
          <span className="text-secondary">{t("dryRun.claudeAsked")}</span>
        ) : null}
        {item.run === root ? null : (
          <span className="text-secondary">
            <StepName id={item.run} />
          </span>
        )}
        <span className="ml-auto text-small text-tertiary tabular-nums">{f.time(item.at)}</span>
      </div>
      {item.preview !== null ? <OperationPreviewView preview={item.preview} /> : null}
      {item.asked !== null ? (
        <>
          <pre className="overflow-x-auto rounded-md bg-sunken px-2.5 py-2 font-mono text-small whitespace-pre-wrap text-primary">
            {askedTextOf(item.asked.input)}
          </pre>
          {item.asked.cut ? (
            <p className="text-small text-secondary">{t("dryRun.inputCut")}</p>
          ) : null}
        </>
      ) : null}
    </li>
  )
}

/**
 * "Would have": what the dry run and its steps held, in the order held, each drawn as the card a
 * live run would have shown. Read as it grows.
 */
export const WouldDoList = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(wouldDosAtom(run.id))
  const retry = useAtomRefresh(wouldDosAtom(run.id))
  if (AsyncResult.isFailure(result)) {
    return (
      <Section title={t("dryRun.wouldHave")}>
        <Banner
          tone="danger"
          icon={CircleAlert}
          actions={
            <Button size="sm" variant="secondary" onClick={retry}>
              {t("dryRun.retry")}
            </Button>
          }
        >
          {t("dryRun.error")}
        </Banner>
      </Section>
    )
  }
  if (!AsyncResult.isSuccess(result)) {
    return (
      <Section title={t("dryRun.wouldHave")}>
        <span role="status" aria-label={t("dryRun.loading")}>
          <SkeletonText lines={3} />
        </span>
      </Section>
    )
  }
  const { items, dropped } = result.value
  return (
    <Section title={t("dryRun.wouldHave")} count={items.length + dropped}>
      {items.length === 0 && dropped === 0 ? (
        <p className="text-secondary">{t("dryRun.empty")}</p>
      ) : (
        <div className="flex flex-col gap-2">
          <ul className="flex flex-col divide-y divide-subtle rounded-lg border border-subtle bg-raised">
            {items.map((item) => (
              <WouldDoItem key={item.id} item={item} root={run.id} />
            ))}
          </ul>
          {dropped === 0 ? null : (
            <p className="text-secondary">{t("dryRun.dropped", { n: dropped })}</p>
          )}
        </div>
      )}
    </Section>
  )
}
