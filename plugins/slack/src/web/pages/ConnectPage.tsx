import type { CheckResult, Text, VaultState } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Banner,
  Button,
  Card,
  Checkbox,
  CodeBlock,
  ConnectionTest,
  Disclosure,
  ListSkeleton,
  Page,
  PageHeader,
} from "@daive/sdk/ui"
import { failureTextOf, loadableOf, VaultButton, vaultAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck, CircleDashed, ExternalLink, LockKeyhole, TriangleAlert } from "lucide-react"
import { type ReactNode, useId, useRef, useState } from "react"
import { SlackMessages } from "../../messages.ts"
import {
  boxesOf,
  createUrlOf,
  type ManifestBoxes,
  manifestOf,
  SlackPlugin,
  type SlackState,
} from "../../shared/index.ts"
import { checkAtom, slackAtom } from "../data/slack.ts"
import {
  hostOf,
  type Obstacle,
  obstacleOf,
  type TokenName,
  type TokenState,
  tokenStateOf,
} from "../model/tokens.ts"

/**
 * Connecting Slack, in three steps: my own Slack app, whose manifest the boxes compose; its two
 * tokens, typed on the vault's page and never here; then a test, which names the workspace and me.
 */
export const ConnectPage = () => {
  const t = useT(SlackMessages)
  const state = loadableOf(
    AsyncResult.all([useAtomValue(slackAtom), useAtomValue(vaultAtom)] as const),
  )
  return (
    <Page
      header={
        <PageHeader
          title={t("connect.title")}
          documentTitle={t("connect.title")}
          description={t("connect.intro")}
        />
      }
    >
      <AsyncContent
        state={state}
        skeleton={<ListSkeleton rows={3} />}
        errorTitle={t("error.state")}
      >
        {([slack, vault]) => <Steps slack={slack} vault={vault} />}
      </AsyncContent>
    </Page>
  )
}

const Steps = ({ slack, vault }: { readonly slack: SlackState; readonly vault: VaultState }) => {
  const t = useT(SlackMessages)
  const obstacle = obstacleOf(slack, vault)
  const manifest = useRef<HTMLDivElement | null>(null)
  const [manifestOpen, setManifestOpen] = useState(false)
  // What I ticked; until then, what the app was made with.
  const [ticked, setTicked] = useState<ManifestBoxes | null>(null)
  const made = boxesOf(slack.scopes)
  const boxes = ticked ?? { ...made, post: made.post || slack.missing.includes("chat:write") }
  const showManifest = () => {
    setManifestOpen(true)
    manifest.current?.scrollIntoView({ block: "center" })
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {obstacle === null ? (
        slack.who === null ? null : (
          <Banner tone="success">
            {t("connect.connected", {
              workspace: slack.who.space.name,
              user: slack.who.me.name,
            })}
          </Banner>
        )
      ) : (
        <ObstacleBanner obstacle={obstacle} url={slack.url} onShowManifest={showManifest} />
      )}
      <AppStep
        boxes={boxes}
        onChange={setTicked}
        manifestOpen={manifestOpen}
        onManifestOpen={setManifestOpen}
        manifestRef={manifest}
      />
      <Step title={t("tokens.title")} help={t("tokens.help")}>
        <ul className="flex min-w-0 flex-col divide-y divide-subtle">
          <TokenRow name="userToken" state={tokenStateOf(vault, "userToken")} url={slack.url} />
          <TokenRow name="appToken" state={tokenStateOf(vault, "appToken")} url={slack.url} />
        </ul>
      </Step>
      <Step title={t("test.title")} help={t("test.help")}>
        <ConnectionStep ready={slack.userToken} />
      </Step>
    </div>
  )
}

/** What keeps Slack from being read, in the words of the spec, with its way out. */
const ObstacleBanner = ({
  obstacle,
  url,
  onShowManifest,
}: {
  readonly obstacle: Obstacle
  readonly url: string
  readonly onShowManifest: () => void
}) => {
  const t = useT(SlackMessages)
  const about = (name: TokenName) => ({ owner: SlackPlugin.id, name, to: url })
  switch (obstacle._tag) {
    case "Locked":
      return (
        <Banner
          tone="waiting"
          icon={LockKeyhole}
          actions={<VaultButton size="sm">{t("tokens.openVault")}</VaultButton>}
        >
          {t("state.locked")}
        </Banner>
      )
    case "NotAccepted":
      return (
        <Banner
          tone="waiting"
          actions={
            <VaultButton size="sm" about={about(obstacle.token)}>
              {t("tokens.accept")}
            </VaultButton>
          }
        >
          {t("state.accept", { host: hostOf(url) })}
        </Banner>
      )
    case "ScopeMissing":
      return (
        <Banner
          tone="warning"
          actions={
            <Button size="sm" onClick={onShowManifest}>
              {t("state.showManifest")}
            </Button>
          }
        >
          {t("scope.missing", { scope: obstacle.scopes.join(", ") })}
        </Banner>
      )
    case "NotLive":
      return (
        <Banner
          tone="waiting"
          actions={
            <VaultButton size="sm" about={about("appToken")}>
              {t("tokens.add")}
            </VaultButton>
          }
        >
          {t("state.notLive")}
        </Banner>
      )
  }
}

const Step = ({
  title,
  help,
  children,
}: {
  readonly title: string
  readonly help: string
  readonly children: ReactNode
}) => {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <Card>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id={id} className="font-medium text-body text-primary">
              {title}
            </h2>
            <p className="text-small text-secondary">{help}</p>
          </div>
          {children}
        </div>
      </Card>
    </section>
  )
}

const AppStep = ({
  boxes,
  onChange,
  manifestOpen,
  onManifestOpen,
  manifestRef,
}: {
  readonly boxes: ManifestBoxes
  readonly onChange: (boxes: ManifestBoxes) => void
  readonly manifestOpen: boolean
  readonly onManifestOpen: (open: boolean) => void
  readonly manifestRef: { current: HTMLDivElement | null }
}) => {
  const t = useT(SlackMessages)
  const manifest = manifestOf(boxes)
  return (
    <Step title={t("app.title")} help={t("app.help")}>
      <div className="flex flex-col gap-3">
        <Checkbox
          checked
          onChange={() => undefined}
          label={t("app.public")}
          disabledReason={t("app.publicAlways")}
        />
        <Checkbox
          checked={boxes.private}
          onChange={(on) => onChange({ ...boxes, private: on })}
          label={t("app.private")}
        />
        <Checkbox
          checked={boxes.direct}
          onChange={(on) => onChange({ ...boxes, direct: on })}
          label={t("app.direct")}
          description={t("app.directHelp")}
        />
        <Checkbox
          checked={boxes.post}
          onChange={(on) => onChange({ ...boxes, post: on })}
          label={t("app.post")}
          description={t("app.postHelp")}
        />
      </div>
      <div>
        <Button
          variant="primary"
          iconEnd={ExternalLink}
          href={createUrlOf(manifest)}
          target="_blank"
          rel="noreferrer"
        >
          {t("app.create")}
        </Button>
      </div>
      <div ref={manifestRef}>
        <Disclosure title={t("app.manifest")} open={manifestOpen} onOpenChange={onManifestOpen}>
          <div className="flex min-w-0 flex-col gap-2 pt-2">
            <p className="text-small text-secondary">{t("app.manifestHelp")}</p>
            <CodeBlock language="json" code={JSON.stringify(manifest, null, 2)} />
          </div>
        </Disclosure>
      </div>
    </Step>
  )
}

const TOKEN_GESTURES = {
  closed: "tokens.openVault",
  unset: "tokens.add",
  waiting: "tokens.accept",
  problem: "tokens.openVault",
  set: "tokens.change",
} as const satisfies Record<TokenState, string>

const TOKEN_ICONS = {
  closed: LockKeyhole,
  unset: CircleDashed,
  waiting: TriangleAlert,
  problem: TriangleAlert,
  set: CircleCheck,
} as const

const TOKEN_WORDS = {
  userToken: { label: "tokens.user", help: "tokens.userHelp" },
  appToken: { label: "tokens.app", help: "tokens.appHelp" },
} as const satisfies Record<TokenName, unknown>

/** One token: whether the vault has it, and the vault's page to type it on. */
const TokenRow = ({
  name,
  state,
  url,
}: {
  readonly name: TokenName
  readonly state: TokenState
  readonly url: string
}) => {
  const t = useT(SlackMessages)
  const Icon = TOKEN_ICONS[state]
  return (
    <li className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-48 flex-1 flex-col gap-0.5">
        <span className="font-medium text-body text-primary">{t(TOKEN_WORDS[name].label)}</span>
        <span className="text-small text-secondary">{t(TOKEN_WORDS[name].help)}</span>
        <span role="status" className="flex items-center gap-1.5 text-small text-primary">
          <Icon aria-hidden className="size-3.5 shrink-0 text-secondary" />
          {state === "waiting" ? t("tokens.waiting", { host: hostOf(url) }) : t(`tokens.${state}`)}
        </span>
      </div>
      <VaultButton size="sm" about={{ owner: SlackPlugin.id, name, to: url }}>
        {t(TOKEN_GESTURES[state])}
      </VaultButton>
    </li>
  )
}

const ConnectionStep = ({ ready }: { readonly ready: boolean }) => {
  const t = useT(SlackMessages)
  const run = useAtomSet(checkAtom, { mode: "promiseExit" })
  const [result, setResult] = useState<CheckResult | null>(null)
  const [error, setError] = useState<Text | null>(null)
  const [pending, setPending] = useState(false)
  const test = async () => {
    setPending(true)
    const exit = await run({ payload: { plugin: SlackPlugin.id } })
    setPending(false)
    setError(failureTextOf(exit))
    if (Exit.isSuccess(exit)) setResult(exit.value)
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ConnectionTest
        result={result}
        pending={pending}
        onRun={() => void test()}
        disabledReason={ready ? undefined : t("test.noToken")}
      />
      {error === null ? null : (
        <p role="alert" className="text-small text-danger">
          <TextView text={error} />
        </p>
      )}
    </div>
  )
}
