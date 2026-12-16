import { type NoticeKindInfo, type Preferences, pageField } from "@daive/sdk/contracts"
import { TextView, useHasText, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  EmptyState,
  GroupLabel,
  InlineStatus,
  type InlineStatusState,
  ListSkeleton,
  Loadable,
  PreferenceCard,
  PreferenceRow,
  Switch,
} from "@daive/sdk/ui"
import { loadableOf, pluginsAtom, usePageContext } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Bell, BellRing } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { NotificationsWebMessages } from "../../notifications/index.ts"
import { SettingsFrame } from "../components/SettingsFrame.tsx"
import { noticeKindsAtom } from "../data/noticeKinds.ts"
import { preferencesAtom, setPreferencesAtom } from "../data/preferences.ts"
import {
  type BrowserSupport,
  browserSupportOf,
  chosenWith,
  isOn,
  noticeGroups,
  notificationsPatch,
} from "../model/notices.ts"

type Notifications = Preferences["notifications"]

const permissionNow = (): NotificationPermission | null =>
  typeof Notification === "undefined" ? null : Notification.permission

/**
 * The notifications as I want them, applied at once: what I chose shows before the server
 * confirms, and a refusal says so.
 */
const useNotificationsPreference = () => {
  const preferences = useAtomValue(preferencesAtom)
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  const [chosen, setChosen] = useState<Notifications | null>(null)
  const [state, setState] = useState<InlineStatusState>("idle")
  const saved = AsyncResult.isSuccess(preferences) ? preferences.value.notifications : null
  const current = chosen ?? saved
  const change = async (next: Partial<Notifications>) => {
    if (current === null) return
    const patch = notificationsPatch(current, next)
    setChosen(patch.notifications)
    setState("saving")
    const exit = await save({ payload: { patch } })
    setChosen(null)
    setState(
      Exit.isSuccess(exit)
        ? "saved"
        : { error: <TextView text={NotificationsWebMessages.text("preferenceFailed")} /> },
    )
  }
  return { preferences, current, change, state }
}

/** The support notes: in the waiting tone when the switch has no effect, grey when it works. */
const SUPPORT_NOTE = {
  unsupported: { key: "browserUnsupported", tone: "text-waiting" },
  insecure: { key: "browserInsecure", tone: "text-waiting" },
  ask: { key: "browserNotAllowedYet", tone: "text-waiting" },
  granted: { key: "browserAllowedNote", tone: "text-tertiary" },
  denied: { key: "browserDenied", tone: "text-waiting" },
} as const satisfies Record<BrowserSupport, { key: string; tone: string }>

/** "Browser notifications": the switch, what the browser allows, a sample. */
const BrowserCard = ({
  current,
  change,
}: {
  readonly current: Notifications
  readonly change: (next: Partial<Notifications>) => Promise<void>
}) => {
  const t = useT(NotificationsWebMessages)
  const id = useId()
  const [permission, setPermission] = useState(permissionNow)
  const support = browserSupportOf(permission, window.isSecureContext)
  useEffect(() => {
    const again = () => setPermission(permissionNow())
    window.addEventListener("focus", again)
    document.addEventListener("visibilitychange", again)
    return () => {
      window.removeEventListener("focus", again)
      document.removeEventListener("visibilitychange", again)
    }
  }, [])

  const ask = async () => setPermission(await Notification.requestPermission())
  const toggle = async (on: boolean) => {
    if (on && support === "ask") await ask()
    await change({ browser: on })
  }
  const sample = () =>
    new Notification(t("browserSampleTitle"), {
      body: t("browserSampleBody"),
      tag: "daive-sample",
    })
  const note = SUPPORT_NOTE[support]
  const off = support === "unsupported" || support === "insecure"

  return (
    <section className="flex flex-col gap-2">
      <GroupLabel as="h2" id={id}>
        {t("browserGroup")}
      </GroupLabel>
      <PreferenceCard aria-labelledby={id}>
        <PreferenceRow
          title={t("browserTitle")}
          description={t("browserHelp")}
          // What the browser allows, always said: in the waiting tone only where it keeps the
          // switch from working; grey while the switch is off.
          note={
            <span className={current.browser || off ? note.tone : "text-tertiary"}>
              {t(note.key)}
            </span>
          }
          control={
            <>
              {current.browser && support === "ask" ? (
                <Button size="sm" variant="secondary" onClick={() => void ask()}>
                  {t("browserAllow")}
                </Button>
              ) : null}
              {support === "granted" ? (
                <Button size="sm" variant="secondary" icon={BellRing} onClick={sample}>
                  {t("browserTest")}
                </Button>
              ) : null}
              <Switch
                checked={current.browser}
                onChange={(on) => void toggle(on)}
                label={t("browserTitle")}
                labelHidden
                disabledReason={off ? t(note.key) : undefined}
              />
            </>
          }
        />
      </PreferenceCard>
    </section>
  )
}

/** One group: its label, a divided card, one switch per kind with its help line. */
const KindsCard = ({
  title,
  kinds,
  chosen,
  onChange,
}: {
  readonly title: string
  readonly kinds: ReadonlyArray<NoticeKindInfo>
  readonly chosen: Pick<Notifications, "muted" | "unmuted">
  readonly onChange: (kind: NoticeKindInfo, on: boolean) => void
}) => {
  const t = useT(NotificationsWebMessages)
  const text = useText()
  const id = useId()
  return (
    <section className="flex flex-col gap-2">
      <GroupLabel as="h2" id={id}>
        {title}
      </GroupLabel>
      <PreferenceCard aria-labelledby={id}>
        {kinds.map((kind) => (
          <PreferenceRow
            key={kind.kind}
            title={<TextView text={kind.label} />}
            description={<TextView text={kind.help} />}
            control={
              <Switch
                checked={isOn(chosen, kind)}
                onChange={(on) => onChange(kind, on)}
                label={t("kindSwitch", { group: title, kind: text(kind.label) })}
                labelHidden
              />
            }
          />
        ))}
      </PreferenceCard>
    </section>
  )
}

const CORE_TITLES = { sessions: "groupSessions", other: "coreKinds" } as const

/**
 * `#/settings/notifications`: what a notification says and never says, browser notifications,
 * then the kinds I receive, the core's by what they are about ("Sessions"), then each plugin's
 * under its name. A kind added later is on, unless it says otherwise.
 */
const NotificationsTab = () => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("settings.notifications") },
  })
  const t = useT(NotificationsWebMessages)
  const kinds = useAtomValue(noticeKindsAtom)
  const plugins = useAtomValue(pluginsAtom)
  const { preferences, current, change, state } = useNotificationsPreference()
  const hasText = useHasText()
  // The kinds show once my preferences are read: a switch never shows a state it does not know.
  const read = loadableOf(preferences)
  const loadable: Loadable<ReadonlyArray<NoticeKindInfo>> =
    read._tag === "Ready"
      ? loadableOf(kinds)
      : read._tag === "Loading"
        ? Loadable.loading
        : Loadable.failed(read.error)
  const names = new Map(
    AsyncResult.isSuccess(plugins)
      ? plugins.value.map(({ manifest }) => [manifest.id, manifest.name] as const)
      : [],
  )
  return (
    <SettingsFrame title={t("title")} description={t("tabIntro")}>
      <div className="flex flex-col gap-6">
        <AsyncContent
          state={loadable}
          skeleton={<ListSkeleton rows={4} />}
          errorTitle={t("kindsReadFailed")}
          isEmpty={(all) => all.length === 0}
          empty={<EmptyState icon={Bell} size="section" title={t("noKinds")} />}
        >
          {(all) =>
            current === null ? null : (
              <div className="flex flex-col gap-6">
                <BrowserCard current={current} change={change} />
                {noticeGroups(
                  // A plugin's words come a moment after the page: its kinds wait for them.
                  all.filter((kind) => hasText(kind.label) && hasText(kind.help)),
                  names,
                ).map((group) => (
                  <KindsCard
                    key={group.key}
                    title={group.name ?? t(CORE_TITLES[group.part ?? "other"])}
                    kinds={group.kinds}
                    chosen={current}
                    onChange={(kind, on) => {
                      const next = chosenWith(current, kind, on)
                      void change({ muted: [...next.muted], unmuted: [...next.unmuted] })
                    }}
                  />
                ))}
              </div>
            )
          }
        </AsyncContent>
        <InlineStatus state={state} />
      </div>
    </SettingsFrame>
  )
}

export default NotificationsTab
