import type { DevtoolsHost, SandboxInfo } from "@daive/sdk/contracts"
import type { Text } from "@daive/sdk/i18n"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  CopyChip,
  Field,
  InlineNotice,
  Input,
  SegmentedControl,
  Select,
  SkeletonText,
} from "@daive/sdk/ui"
import { failureTextOf, loadableOf } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck, RotateCcw } from "lucide-react"
import { useEffect, useId, useState } from "react"
import {
  INFO_KEYS,
  playConversationAtom,
  restartAtom,
  sandboxInfoAtom,
  saveThemeAtom,
  setPaceAtom,
} from "../data/sandbox.ts"
import { DevtoolsWebMessages } from "../messages.ts"
import { Section } from "./Section.tsx"

/** How often the sandbox is read while it starts again: once its home changed, the page reloads. */
const RESTART_POLL_MS = 500

/**
 * "Sandbox": the base it started from and the one to start again on (a new home), the theme (the
 * person's preferences), the pace of the scripted Claude Code, the conversation the next session
 * plays (of an action or not), and its home.
 */
export const SandboxTab = ({ host }: { readonly host: DevtoolsHost }) => {
  const t = useT(DevtoolsWebMessages)
  const info = useAtomValue(sandboxInfoAtom)
  const refresh = useAtomRefresh(sandboxInfoAtom)
  return (
    <AsyncContent
      state={loadableOf(info)}
      skeleton={<SkeletonText lines={4} />}
      errorTitle={t("sandboxFailed")}
      onRetry={refresh}
    >
      {(sandbox) => (
        <div className="flex flex-col gap-6">
          <Base sandbox={sandbox} />
          <Look theme={host.theme} />
          <Pace pace={sandbox.pace} />
          <Section title={t("conversation")} help={t("conversationHelp")}>
            <PlayConversation />
          </Section>
          <Section title={t("home")}>
            <CopyChip value={sandbox.home} label={t("home")} className="max-w-full" />
          </Section>
        </div>
      )}
    </AsyncContent>
  )
}

/**
 * The base, and "Restart on this base": the sandbox answers, stops, and `daive sandbox` starts it
 * again on a new home, on the same ports; the page reloads once the sandbox says another home.
 */
const Base = ({ sandbox }: { readonly sandbox: SandboxInfo }) => {
  const t = useT(DevtoolsWebMessages)
  const restart = useAtomSet(restartAtom, { mode: "promiseExit" })
  const info = useAtomValue(sandboxInfoAtom)
  const refresh = useAtomRefresh(sandboxInfoAtom)
  const [seed, setSeed] = useState<string>(sandbox.seed ?? sandbox.profile)
  const [restarting, setRestarting] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<Text | null>(null)
  const [pending, setPending] = useState(false)

  // While it starts again, its info is read until it names another home: then the page reloads.
  useEffect(() => {
    if (restarting === null) return
    const timer = setInterval(refresh, RESTART_POLL_MS)
    return () => clearInterval(timer)
  }, [restarting, refresh])
  const home = AsyncResult.isSuccess(info) ? info.value.home : null
  useEffect(() => {
    if (restarting !== null && home !== null && home !== restarting) window.location.reload()
  }, [restarting, home])

  return (
    <Section title={t("base")} help={t("baseHelp")}>
      <p className="text-secondary text-small">
        {t("baseCurrent", { base: sandbox.seed ?? sandbox.profile })}
      </p>
      <div className="flex items-center gap-2">
        <Select<string>
          aria-label={t("base")}
          size="sm"
          className="min-w-0 flex-1"
          value={seed}
          options={sandbox.seeds.map(({ name }) => ({ value: name, label: name }))}
          onChange={setSeed}
        />
        <Button
          size="sm"
          variant="secondary"
          icon={RotateCcw}
          pending={pending || restarting !== null}
          disabledReason={sandbox.restartable ? undefined : t("notRestartable")}
          onClick={() =>
            void (async () => {
              setPending(true)
              setRefusal(null)
              const exit = await restart({ payload: { seed } })
              setPending(false)
              if (Exit.isSuccess(exit)) setRestarting(sandbox.home)
              else setRefusal(failureTextOf(exit))
            })()
          }
        >
          {t("restart")}
        </Button>
      </div>
      {sandbox.restartable ? null : (
        <p className="text-secondary text-small">{t("notRestartable")}</p>
      )}
      {restarting === null ? null : (
        <p role="status" className="text-secondary text-small">
          {t("restarting")}
        </p>
      )}
      {refusal === null ? null : (
        <div role="alert">
          <InlineNotice tone="danger">
            <TextView text={refusal} />
          </InlineNotice>
        </div>
      )}
    </Section>
  )
}

/**
 * The theme, as Settings saves it: the shell follows the person's preferences and repaints once
 * the saved one comes back.
 */
const Look = ({ theme }: Pick<DevtoolsHost, "theme">) => {
  const t = useT(DevtoolsWebMessages)
  const save = useAtomSet(saveThemeAtom, { mode: "promiseExit" })
  const [refusal, setRefusal] = useState<Text | null>(null)
  return (
    <Section title={t("theme")}>
      <SegmentedControl<DevtoolsHost["theme"]>
        aria-label={t("theme")}
        value={theme}
        options={[
          { value: "system", label: t("themeSystem") },
          { value: "light", label: t("themeLight") },
          { value: "dark", label: t("themeDark") },
        ]}
        onChange={(next) =>
          void (async () => {
            setRefusal(null)
            const exit = await save({ payload: { patch: { theme: next } } })
            setRefusal(failureTextOf(exit))
          })()
        }
      />
      {refusal === null ? null : (
        <div role="alert">
          <InlineNotice tone="danger">
            {t("themeFailed")} <TextView text={refusal} />
          </InlineNotice>
        </div>
      )}
    </Section>
  )
}

/** The pace of the scripted Claude Code, from its next step. */
const Pace = ({ pace }: { readonly pace: number }) => {
  const t = useT(DevtoolsWebMessages)
  const setPace = useAtomSet(setPaceAtom, { mode: "promiseExit" })
  const [draft, setDraft] = useState(String(pace))
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState(false)
  const helpId = useId()
  const value = Number(draft)
  const valid = draft.trim() !== "" && Number.isInteger(value) && value >= 0 && value <= 10_000
  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid) return
          void (async () => {
            setPending(true)
            setSaved(false)
            const exit = await setPace({ payload: { pace: value }, reactivityKeys: INFO_KEYS })
            setPending(false)
            setSaved(Exit.isSuccess(exit))
          })()
        }}
      >
        <Field label={t("pace")} className="min-w-0 flex-1">
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={helpId}
              type="number"
              min={0}
              max={10_000}
              step={100}
              size="sm"
              invalid={!valid}
              value={draft}
              trailing={<span className="text-tertiary text-small">ms</span>}
              onChange={(event) => {
                setDraft(event.target.value)
                setSaved(false)
              }}
            />
          )}
        </Field>
        <Button type="submit" size="sm" variant="secondary" pending={pending} disabled={!valid}>
          {t("apply")}
        </Button>
      </form>
      <p id={helpId} className="text-secondary text-small">
        {t("paceHelp")}
      </p>
      {saved ? (
        <p role="status" className="flex items-center gap-1.5 text-secondary text-small">
          <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
          {t("paceSaved")}
        </p>
      ) : null}
    </div>
  )
}

/**
 * The scripted conversation the next session plays (`PlayConversation`), or the next session of
 * an action: what a capture binds right before the click that opens it.
 */
const PlayConversation = () => {
  const t = useT(DevtoolsWebMessages)
  const play = useAtomSet(playConversationAtom, { mode: "promiseExit" })
  const [conversation, setConversation] = useState("")
  const [action, setAction] = useState("")
  const [pending, setPending] = useState(false)
  const [bound, setBound] = useState<{ conversation: string; action: string } | null>(null)
  const [refusal, setRefusal] = useState<Text | null>(null)
  const actionHelpId = useId()
  const valid = conversation.trim() !== ""
  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid) return
          const asked = { conversation: conversation.trim(), action: action.trim() }
          void (async () => {
            setPending(true)
            setBound(null)
            setRefusal(null)
            const exit = await play({
              payload:
                asked.action === ""
                  ? { conversation: asked.conversation }
                  : { conversation: asked.conversation, action: asked.action },
            })
            setPending(false)
            if (Exit.isSuccess(exit)) setBound(asked)
            else setRefusal(failureTextOf(exit))
          })()
        }}
      >
        <Field label={t("conversationId")}>
          {(ids) => (
            <Input
              id={ids.id}
              size="sm"
              value={conversation}
              onChange={(event) => {
                setConversation(event.target.value)
                setBound(null)
              }}
            />
          )}
        </Field>
        <Field label={t("conversationAction")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={actionHelpId}
              size="sm"
              value={action}
              onChange={(event) => {
                setAction(event.target.value)
                setBound(null)
              }}
            />
          )}
        </Field>
        <p id={actionHelpId} className="text-secondary text-small">
          {t("conversationActionHelp")}
        </p>
        <div>
          <Button type="submit" size="sm" variant="secondary" pending={pending} disabled={!valid}>
            {t("conversationBind")}
          </Button>
        </div>
      </form>
      {bound === null ? null : (
        <p role="status" className="flex items-center gap-1.5 text-secondary text-small">
          <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
          {bound.action === ""
            ? t("conversationBound", { conversation: bound.conversation })
            : t("conversationBoundAction", bound)}
        </p>
      )}
      {refusal === null ? null : (
        <div role="alert">
          <InlineNotice tone="danger">
            <TextView text={refusal} />
          </InlineNotice>
        </div>
      )}
    </div>
  )
}
