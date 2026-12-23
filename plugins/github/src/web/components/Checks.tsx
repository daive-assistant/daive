import { useT } from "@daive/sdk/i18n/react"
import { Button, CopyButton, Duration, EmptyState } from "@daive/sdk/ui"
import {
  ArrowUpRight,
  CircleCheck,
  CircleX,
  Clock,
  type LucideIcon,
  ShieldAlert,
  TriangleAlert,
  Workflow,
} from "lucide-react"
import { GitHubMessages } from "../../messages.ts"
import type { Check, PullRequestChecks } from "../../shared/model.ts"
import { checksByGroup, checksSummaryOf, durationOf, holdsBack } from "../model/detail.ts"
import { CheckIcon, ChecksIcon } from "./looks.tsx"

/** The checks of the last commit: in a line of the overview, and whole in their tab. */

/** Whether the rules of the branch ask for it: said for each once any is required. */
const Need = ({
  check,
  checks,
}: {
  readonly check: Check
  readonly checks: ReadonlyArray<Check>
}) => {
  const t = useT(GitHubMessages)
  return checks.some((one) => one.required) ? (
    <span className="shrink-0 text-small text-tertiary">
      {t(check.required ? "checks.required" : "checks.optional")}
    </span>
  ) : null
}

const LINE_MAX = 8

/** The checks in a line, those that failed first: `✗ e2e (required) ✓ unit ⚠ size (optional)`. */
export const ChecksLine = ({ checks }: { readonly checks: PullRequestChecks }) => {
  const t = useT(GitHubMessages)
  const all = checks.checks
  if (all.length === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 text-secondary">
        <ChecksIcon status="none" />
        {t("checks.none")}
      </span>
    )
  }
  const rest = checks.total - Math.min(all.length, LINE_MAX)
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {all.slice(0, LINE_MAX).map((check) => (
        <li key={check.id} className="inline-flex min-w-0 items-center gap-1.5">
          <CheckIcon check={check} holds={holdsBack(check, all)} />
          <span className="sr-only">{t(`check.${check.status}`)}</span>
          <span className="truncate text-primary">{check.name}</span>
          <Need check={check} checks={all} />
        </li>
      ))}
      {rest <= 0 ? null : (
        <li className="text-small text-tertiary">{t("checks.more", { count: rest })}</li>
      )}
    </ul>
  )
}

const Count = ({
  icon: Icon,
  tone,
  children,
}: {
  readonly icon: LucideIcon
  readonly tone: string
  readonly children: string
}) => (
  <span className={`inline-flex items-center gap-1 ${tone}`}>
    <Icon aria-hidden className="size-3.5" />
    {children}
  </span>
)

const CheckRow = ({
  check,
  checks,
}: {
  readonly check: Check
  readonly checks: ReadonlyArray<Check>
}) => {
  const t = useT(GitHubMessages)
  const took = durationOf(check)
  return (
    <li className="flex min-w-0 items-center gap-3 px-4 py-2.5">
      <CheckIcon check={check} holds={holdsBack(check, checks)} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body text-primary">{check.name}</span>
        <span className="truncate text-small text-tertiary">
          {t(`check.${check.status}`)}
          {check.description === null || check.description === "" ? "" : ` · ${check.description}`}
        </span>
      </span>
      <Need check={check} checks={checks} />
      {took === null ? null : (
        <span className="shrink-0 text-small text-tertiary tabular-nums">
          <Duration ms={took} />
        </span>
      )}
      {check.url === null ? null : (
        <a
          href={check.url}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={t("checks.open", { name: check.name })}
          className="shrink-0 rounded p-1 text-tertiary hover:text-accent focus-visible:outline-2 focus-visible:outline-focus"
        >
          <ArrowUpRight aria-hidden className="size-3.5" />
        </a>
      )}
    </li>
  )
}

/** That the token does not read every check, or that GitHub has more than Daive reads. */
export const ChecksNotes = ({ checks }: { readonly checks: PullRequestChecks }) => {
  const t = useT(GitHubMessages)
  return (
    <>
      {checks.partial ? (
        <p className="flex items-start gap-2 rounded-lg bg-waiting-soft px-3 py-2 text-small text-waiting ring-1 ring-waiting-line ring-inset">
          <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t("checks.partial")}
        </p>
      ) : null}
      {checks.total > checks.checks.length ? (
        <p className="text-small text-tertiary">
          {t("checks.cut", { read: checks.checks.length, total: checks.total })}
        </p>
      ) : null}
    </>
  )
}

/**
 * The Checks tab: what they say together in a card (the commit, how many passed or failed), then
 * each, by workflow or app. Daive runs none again from here.
 */
export const ChecksTab = ({
  checks,
  url,
}: {
  readonly checks: PullRequestChecks
  readonly url: string
}) => {
  const t = useT(GitHubMessages)
  const all = checks.checks
  if (all.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <ChecksNotes checks={checks} />
        <EmptyState size="section" icon={Workflow} title={t("checks.none")} />
      </div>
    )
  }
  const summary = checksSummaryOf(all)
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3 rounded-xl border border-default bg-raised p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ChecksIcon status={checks.status} className="size-5" />
          <h2 className="text-heading text-primary">{t(`checks.${checks.status}`)}</h2>
          <span className="inline-flex items-center gap-1 font-mono text-mono-sm text-tertiary">
            {checks.sha.slice(0, 8)}
            <CopyButton value={checks.sha} label={t("aside.copySha")} size="sm" />
          </span>
          <Button
            variant="secondary"
            size="sm"
            iconEnd={ArrowUpRight}
            href={url}
            target="_blank"
            rel="noreferrer noopener"
            className="ml-auto"
          >
            {t("page.openOnGitHub")}
          </Button>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small">
          <Count icon={CircleCheck} tone="text-success">
            {t("checksTab.passed", { count: summary.passed })}
          </Count>
          {summary.failed === 0 ? null : (
            <Count icon={CircleX} tone="text-danger">
              {t("checksTab.failed", { count: summary.failed })}
            </Count>
          )}
          {summary.optionalFailed === 0 ? null : (
            <Count icon={TriangleAlert} tone="text-waiting">
              {t("checksTab.optionalFailed", { count: summary.optionalFailed })}
            </Count>
          )}
          {summary.running === 0 ? null : (
            <Count icon={Clock} tone="text-info">
              {t("checksTab.running", { count: summary.running })}
            </Count>
          )}
          {summary.skipped === 0 ? null : (
            <span className="text-tertiary">
              {t("checksTab.skipped", { count: summary.skipped })}
            </span>
          )}
        </p>
      </section>
      <ChecksNotes checks={checks} />
      {checksByGroup(all).map(({ group, checks: some }) => (
        <section
          key={group ?? ""}
          aria-label={group ?? t("checksTab.others")}
          className="flex flex-col gap-2"
        >
          <h3 className="text-small font-medium text-secondary">
            {group ?? t("checksTab.others")}
          </h3>
          <ul className="divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised">
            {some.map((check) => (
              <CheckRow key={check.id} check={check} checks={all} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
