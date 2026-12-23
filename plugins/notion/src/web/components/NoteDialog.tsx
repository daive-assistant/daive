import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorState,
  Form,
  GroupLabel,
  ListSkeleton,
  RelativeTime,
  Textarea,
  TwoStepButton,
} from "@daive/sdk/ui"
import { causeTextOf, currentRoute, failureTextOf, navigate, useHost } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  Check,
  CircleHelp,
  ExternalLink,
  FileQuestion,
  type LucideIcon,
  Plus,
  Send,
  Settings,
  SquarePen,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { NotionMessages } from "../../messages.ts"
import {
  type NoteDraft,
  type NoteInput,
  type NoteSent,
  type NotionReady,
  PLUGIN_ID,
  pageRoute,
} from "../../shared/index.ts"
import {
  chosenAtom,
  dropNoteAtom,
  lookedAtAtom,
  notionAtom,
  saveNoteAtom,
  sendNoteAtom,
} from "../data/notion.ts"
import { draftTitleOf, withUnkept } from "../model/note.ts"

/**
 * A note to my notes database, written from any page. What opens it (the header of the list, the
 * palette) sets `noteDialogAtom`, and `NoteOverlay` is mounted over every page: it holds the calls,
 * so that closing the dialog cuts neither the last keystroke nor a note on its way.
 */

/** The note being written: a draft by its id, or a new one (`draft: null`); `null`: closed. */
export const noteDialogAtom = Atom.make<{ readonly draft: string | null } | null>(null).pipe(
  Atom.keepAlive,
)

/** `New note`. */
export const useNewNote = (): (() => void) => {
  const open = useAtomSet(noteDialogAtom)
  return () => open({ draft: null })
}

/** Where a database is followed, and told that my notes go there. */
const FOLLOW_ROUTE = `/p/${PLUGIN_ID}?new=follow`

/** The plugin's settings, where its token is. */
const SETTINGS_ROUTE = `/settings/plugins/${PLUGIN_ID}`

type Sending = NoteSent | { readonly _tag: "Failed"; readonly why: Text }

interface NoteCalls {
  /** Keeps the note as it is now: `null` once it is, else why not. */
  readonly keep: (input: NoteInput) => Promise<Text | null>
  /** Sends the draft `id` once what I typed last is kept. */
  readonly send: (id: string, again: boolean) => Promise<Sending>
  /** Throws the draft `id` away, once what was being kept is. */
  readonly drop: (id: string) => Promise<Text | null>
  /** Leaves what could not be kept of `id`. */
  readonly forget: (id: string) => void
  /** What I typed that is only here, as drafts. */
  readonly unkept: () => ReadonlyArray<NoteDraft>
}

/** The calls of my notes, one at a time each: a second one would cut the first. */
const useNoteCalls = (): NoteCalls => {
  const save = useAtomSet(saveNoteAtom, { mode: "promiseExit" })
  const send = useAtomSet(sendNoteAtom, { mode: "promiseExit" })
  const drop = useAtomSet(dropNoteAtom, { mode: "promiseExit" })
  return useMemo(() => {
    /** What I typed that is not known to be kept, by note. */
    const typed = new Map<string, NoteInput>()
    const inTurn = () => {
      let last: Promise<unknown> = Promise.resolve()
      return <A,>(run: () => Promise<A>): Promise<A> => {
        const next = last.then(run)
        last = next.catch(() => undefined)
        return next
      }
    }
    const saving = inTurn()
    const sending = inTurn()
    const flush = (id: string) =>
      saving(async () => {
        const input = typed.get(id)
        // Kept already, with what came after it.
        if (input === undefined) return null
        const why = failureTextOf(await save({ payload: input }))
        if (why === null && typed.get(id) === input) typed.delete(id)
        return why
      })
    return {
      keep: (input) => {
        typed.set(input.id, input)
        return flush(input.id)
      },
      send: async (id, again) => {
        const why = await flush(id)
        if (why !== null) return { _tag: "Failed", why }
        const exit = await sending(() => send({ payload: again ? { id, again } : { id } }))
        return Exit.isSuccess(exit)
          ? exit.value
          : { _tag: "Failed", why: failureTextOf(exit) ?? NotionMessages.text("note.uncertain") }
      },
      drop: (id) => {
        typed.delete(id)
        return saving(async () => failureTextOf(await drop({ payload: { id } })))
      },
      forget: (id) => void typed.delete(id),
      unkept: () =>
        [...typed.values()].map((input) => ({ ...input, state: "kept", savedAt: Date.now() })),
    }
  }, [save, send, drop])
}

/** The notes I have not sent, to go on with one. */
const Drafts = ({
  drafts,
  onOpen,
}: {
  readonly drafts: ReadonlyArray<NoteDraft>
  readonly onOpen: (id: string) => void
}) => {
  const t = useT(NotionMessages)
  if (drafts.length === 0) return null
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <GroupLabel as="h3" count={drafts.length}>
        {t("note.drafts")}
      </GroupLabel>
      <ul className="flex flex-col">
        {drafts.map((draft) => (
          <li key={draft.id}>
            <button
              type="button"
              // On its way: it goes by itself, or comes back here.
              disabled={draft.state === "sending"}
              onClick={() => onOpen(draft.id)}
              className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-body text-secondary enabled:hover:bg-sunken enabled:hover:text-primary disabled:cursor-default"
            >
              {draft.state === "uncertain" ? (
                <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-waiting" />
              ) : (
                <SquarePen aria-hidden className="size-3.5 shrink-0 text-tertiary" />
              )}
              <span className="min-w-0 flex-1 truncate">
                {draftTitleOf(draft.text) ?? t("page.untitled")}
              </span>
              {draft.state === "uncertain" ? (
                <span className="sr-only">{t("note.uncertain")}</span>
              ) : null}
              <span className="shrink-0 text-small text-tertiary">
                {draft.state === "sending" ? (
                  t("note.sending")
                ) : (
                  <RelativeTime at={draft.savedAt} />
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Where my last keystroke stands: `null` before the first one. */
type Kept = null | "keeping" | "kept" | { readonly why: Text }

/** The note itself: its text, what it links, its drafts beside it, and `Save`. */
const Editor = ({
  id,
  draft,
  unkept,
  route,
  ready,
  calls,
  onClose,
  onOpen,
  returnFocus,
}: {
  readonly id: string
  /** The draft as it was when it opened; `null` for a new note. */
  readonly draft: NoteDraft | null
  /** Its last words are only here: keeping them failed, once the dialog was closed. */
  readonly unkept: boolean
  /** The page I was on when it opened. */
  readonly route: string
  readonly ready: NotionReady
  readonly calls: NoteCalls
  readonly onClose: () => void
  readonly onOpen: (draft: string) => void
  readonly returnFocus: () => void
}) => {
  const t = useT(NotionMessages)
  const host = useHost()
  const choose = useAtomSet(chosenAtom)
  const field = useRef<HTMLTextAreaElement>(null)
  const looked = useAtomValue(lookedAtAtom(draft === null ? route : ""))
  const about = draft === null ? (AsyncResult.isSuccess(looked) ? looked.value : null) : draft.about
  const [text, setText] = useState(draft?.text ?? "")
  const [link, setLink] = useState(draft?.link ?? true)
  const [kept, setKept] = useState<Kept>(draft === null ? null : "kept")
  const [sending, setSending] = useState(false)
  const [refused, setRefused] = useState<Text | null>(null)
  const [unsure, setUnsure] = useState<{ readonly look: string } | null>(null)
  const turn = useRef(0)
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])

  const now = ready.notes.drafts.find((one) => one.id === id)
  const notes = ready.followed.find((one) => one.follow.id === ready.notes.follow)
  const leaving = sending || now?.state === "sending"
  const uncertain = !leaving && (unsure !== null || now?.state === "uncertain")
  const look = unsure?.look || notes?.database?.url || null

  const keep = (input: Pick<NoteInput, "text" | "link">) => {
    const mine = ++turn.current
    setKept("keeping")
    void calls.keep({ id, about, ...input }).then((why) => {
      if (mine !== turn.current) return
      if (shown.current) setKept(why === null ? "kept" : { why })
      // Closed meanwhile: said where I am now, what I typed is one click away.
      else if (why !== null) {
        host.toast({
          title: NotionMessages.text("note.notKept"),
          body: why,
          tone: "danger",
          action: { label: NotionMessages.text("note.saved.open"), onClick: () => onOpen(id) },
        })
      }
    })
  }
  // Opened again: tried again.
  useEffect(() => {
    if (unkept) keep({ text, link })
  }, [])
  // What I am looking at is found after the first letters: the draft says it too.
  const found = about === null ? null : `${about.kind}:${about.id}`
  useEffect(() => {
    if (draft === null && found !== null && text !== "") keep({ text, link })
    // Only when it is found: a keystroke keeps by itself.
  }, [found])

  const change = (next: string) => {
    setText(next)
    setRefused(null)
    keep({ text: next, link })
  }

  const send = (again: boolean) => {
    if (leaving) return
    if (text.trim() === "") return setRefused(NotionMessages.text("note.refused.empty"))
    setSending(true)
    setRefused(null)
    void calls.send(id, again).then((sent) => {
      setSending(false)
      if (sent._tag === "Sent") {
        host.toast({
          title: NotionMessages.text("note.saved"),
          tone: "success",
          action: {
            label: NotionMessages.text("note.saved.open"),
            onClick: () => {
              choose(sent.page)
              navigate(pageRoute(sent.page))
            },
          },
        })
        if (shown.current) onClose()
        return
      }
      if (sent._tag === "Uncertain") setUnsure(sent)
      else setRefused(sent.why)
      // Closed meanwhile: said where I am now, the draft is kept.
      if (!shown.current) {
        host.toast({
          title: sent._tag === "Uncertain" ? NotionMessages.text("note.uncertain") : sent.why,
          tone: sent._tag === "Uncertain" ? "waiting" : "danger",
        })
      }
    })
  }

  const drop = () => {
    turn.current++
    void calls.drop(id).then((why) => {
      if (why === null) onClose()
      else setRefused(why)
    })
  }

  const notKept = kept !== null && typeof kept === "object" ? kept.why : null
  const leave = () => {
    if (notKept !== null) calls.forget(id)
    // Nothing is left of it: no empty draft stays behind.
    else if (kept !== null && text.trim() === "" && !leaving) {
      turn.current++
      void calls.drop(id)
    }
  }
  const why = refused ?? notKept

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (open) return
        leave()
        onClose()
      }}
      // Kept at each keystroke, closing loses nothing; asked only when it could not be kept.
      dirty={notKept !== null && text.trim() !== ""}
      title={t("note.title")}
      description={notes === undefined ? undefined : t("note.in", { name: notes.follow.name })}
      initialFocus={field}
      returnFocus={returnFocus}
      footerStatus={
        why !== null ? (
          <span role="alert" className="flex items-start gap-1.5 text-danger">
            <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <TextView text={why} />
          </span>
        ) : leaving ? (
          <span role="status">{t("note.sending")}</span>
        ) : kept === "kept" && text.trim() !== "" ? (
          <span className="inline-flex items-center gap-1.5">
            <Check aria-hidden className="size-3.5 shrink-0" />
            {t("note.kept")}
          </span>
        ) : undefined
      }
      footer={
        <>
          {kept === null || leaving ? null : (
            <TwoStepButton
              label={t("note.drop")}
              confirmLabel={t("note.drop.confirm")}
              icon={Trash2}
              size="md"
              onConfirm={drop}
            />
          )}
          {uncertain ? null : (
            <Button
              icon={Send}
              shortcut="Mod+Enter"
              showShortcut
              pending={leaving}
              onClick={() => send(false)}
            >
              {t("note.save")}
            </Button>
          )}
        </>
      }
    >
      <Form
        width="full"
        aria-label={t("note.title")}
        className="gap-4"
        // Sent once more by its own button alone.
        onSubmit={() => {
          if (!uncertain) send(false)
        }}
      >
        {uncertain ? (
          <Banner
            tone="waiting"
            icon={CircleHelp}
            actions={
              <>
                {look === null ? null : (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={ExternalLink}
                    href={look}
                    target="_blank"
                  >
                    {t("note.look")}
                  </Button>
                )}
                <Button size="sm" variant="secondary" icon={Send} onClick={() => send(true)}>
                  {t("note.again")}
                </Button>
              </>
            }
          >
            {t("note.uncertain")}
          </Banner>
        ) : null}
        <Textarea
          ref={field}
          aria-label={t("note.title")}
          placeholder={t("note.placeholder")}
          autosize={{ minRows: 6, maxRows: 18 }}
          readOnly={leaving}
          value={text}
          onChange={(event) => change(event.target.value)}
        />
        {about === null ? null : (
          <Checkbox
            checked={link}
            disabled={leaving}
            // Kept with the draft: where I am now is something else.
            label={t(draft === null ? "note.link" : "note.link.draft", { label: about.label })}
            onChange={(next) => {
              setLink(next)
              if (text !== "") keep({ text, link: next })
            }}
          />
        )}
        {/* Not while what I typed is only here: going to another would lose it. */}
        {notKept !== null ? null : (
          <Drafts
            drafts={withUnkept(ready.notes.drafts, calls.unkept()).filter((one) => one.id !== id)}
            onOpen={(other) => {
              leave()
              onOpen(other)
            }}
          />
        )}
      </Form>
    </Dialog>
  )
}

/** The dialog, whatever it has to say: the note, or why there is none to write. */
const NoteDialog = ({
  opening,
  calls,
  onClose,
  onOpen,
  returnFocus,
}: {
  readonly opening: string | null
  readonly calls: NoteCalls
  readonly onClose: () => void
  readonly onOpen: (draft: string) => void
  readonly returnFocus: () => void
}) => {
  const t = useT(NotionMessages)
  const [fresh] = useState(() => crypto.randomUUID())
  const [route] = useState(currentRoute)
  const notion = useAtomValue(notionAtom)
  const again = useAtomRefresh(notionAtom)
  const ready = AsyncResult.isSuccess(notion) && notion.value._tag === "Ready" ? notion.value : null
  // As it was when it opened: what I type since is mine, not what the server says of it.
  const [left] = useState(() => calls.unkept().find((one) => one.id === opening) ?? null)
  const opened = useRef<NoteDraft | null>(left)
  if (opened.current === null && opening !== null) {
    opened.current = ready?.notes.drafts.find((one) => one.id === opening) ?? null
  }
  if (ready !== null && ready.notes.follow !== null) {
    if (opening === null || opened.current !== null) {
      return (
        <Editor
          id={opening ?? fresh}
          draft={opened.current}
          unkept={left !== null}
          route={route}
          ready={ready}
          calls={calls}
          onClose={onClose}
          onOpen={onOpen}
          returnFocus={returnFocus}
        />
      )
    }
  }
  // A link would leave the dialog open over the page it leads to.
  const leadsTo = (to: string, label: string, icon: LucideIcon) => (
    <Button
      icon={icon}
      onClick={() => {
        onClose()
        navigate(to)
      }}
    >
      {label}
    </Button>
  )
  const said: ReactNode = AsyncResult.isFailure(notion) ? (
    <ErrorState
      size="section"
      title={t("state.loadFailed")}
      message={<TextView text={causeTextOf(notion.cause)} />}
      onRetry={again}
    />
  ) : !AsyncResult.isSuccess(notion) ? (
    <ListSkeleton />
  ) : ready === null ? (
    <EmptyState
      size="section"
      title={t("connect.title")}
      description={t("connect.description")}
      primary={leadsTo(SETTINGS_ROUTE, t("action.openSettings"), Settings)}
    />
  ) : ready.notes.follow === null ? (
    <EmptyState
      size="section"
      icon={SquarePen}
      title={t("note.choose")}
      description={t("note.choose.description")}
      primary={leadsTo(FOLLOW_ROUTE, t("list.follow"), Plus)}
    />
  ) : (
    <EmptyState size="section" icon={FileQuestion} title={t("note.refused.missing")} />
  )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("note.title")}
      returnFocus={returnFocus}
    >
      {said}
    </Dialog>
  )
}

/** The dialog, over whichever page is shown. */
export const NoteOverlay = (): ReactNode => {
  const opening = useAtomValue(noteDialogAtom)
  const open = useAtomSet(noteDialogAtom)
  const calls = useNoteCalls()
  // Where I was before the dialog, whichever draft it went through.
  const before = useRef<Element | null>(null)
  if (opening === null) {
    before.current = null
    return null
  }
  before.current ??= document.activeElement
  const from = before.current
  return (
    <NoteDialog
      key={opening.draft ?? "new"}
      opening={opening.draft}
      calls={calls}
      onClose={() => open(null)}
      onOpen={(draft) => open({ draft })}
      returnFocus={() => {
        if (from instanceof HTMLElement && from.isConnected) from.focus()
      }}
    />
  )
}
