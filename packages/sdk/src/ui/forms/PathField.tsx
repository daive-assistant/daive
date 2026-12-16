import {
  ChevronRight,
  CircleCheck,
  CircleExclamationPoint,
  CornerLeftUp,
  File,
  Folder,
  FolderGit2,
  FolderOpen,
  Info,
  X,
} from "lucide-react"
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react"
import { cx, focusRing, focusRingInset } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Button } from "../primitives/Button.tsx"
import { IconButton } from "../primitives/IconButton.tsx"
import { Input } from "../primitives/Input.tsx"
import { Spinner } from "../primitives/Spinner.tsx"
import { browseTarget, crumbsOf, filterEntries, parentOf } from "./path.ts"

/** One entry of a folder, as the host's `browse` lists it. */
export interface PathEntry {
  readonly name: string
  readonly path: string
  /** `git`: a folder that is a git repository. */
  readonly kind: "dir" | "git" | "file"
  /** Quiet, on the right: "git repository", "already added". */
  readonly note?: ReactNode
  /** Cannot be chosen, and why ("Already added, under the name web."). */
  readonly disabledReason?: ReactNode
}

/** What the host says of a path: a refusal, a note, or that it is fine. */
export interface PathVerdict {
  readonly tone: "danger" | "info" | "success"
  readonly message: ReactNode
}

export interface PathFieldProps {
  readonly value: string
  readonly onChange: (value: string) => void
  /** Lists a folder (`~` for the home folder); the host reads the disk (`ListFolders`). */
  readonly browse: (dir: string) => Promise<ReadonlyArray<PathEntry>>
  /** Folders only (default); files are listed but cannot be chosen. */
  readonly directory?: boolean | undefined
  /** Checked as the person types (debounced): a refusal shows under the field. */
  readonly validate?: ((path: string) => Promise<PathVerdict | null>) | undefined
  /** Told each verdict and the path it is about: a form keeps its submit off a refused path. */
  readonly onVerdict?: ((verdict: PathVerdict | null, path: string) => void) | undefined
  readonly placeholder?: string | undefined
  /** The browser is open at first (the Add workspace dialog). */
  readonly defaultOpen?: boolean | undefined
  readonly invalid?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly id?: string | undefined
  readonly "aria-label"?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly className?: string | undefined
}

type Listing =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly entries: ReadonlyArray<PathEntry> }
  | { readonly status: "failed" }

const blocked = (reason: ReactNode) => reason !== undefined && reason !== null && reason !== ""

const VERDICT_ICONS = { danger: CircleExclamationPoint, info: Info, success: CircleCheck } as const
const VERDICT_LOOKS = {
  danger: "text-danger",
  info: "text-secondary",
  success: "text-success",
} as const

/**
 * A path, typed or picked in a folder browser fed by the host: a breadcrumb, `..`,
 * folders marked when they are git repositories; typing a path jumps there and filters. In the
 * list, arrows move, Enter or → opens a folder, ← or Backspace goes up, Esc closes.
 */
export const PathField = ({
  value,
  onChange,
  browse,
  directory = true,
  validate,
  onVerdict,
  placeholder,
  defaultOpen = false,
  invalid = false,
  disabled = false,
  id,
  className,
  ...aria
}: PathFieldProps) => {
  const t = useT(ComponentsMessages)
  const listId = useId()
  const verdictId = useId()
  const input = useRef<HTMLInputElement | null>(null)
  const list = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(defaultOpen)
  const [dir, setDir] = useState(() => browseTarget(value).dir)
  const [filter, setFilter] = useState(() => browseTarget(value).filter)
  const [listing, setListing] = useState<Listing>({ status: "loading" })
  const [active, setActive] = useState(0)
  const [verdict, setVerdict] = useState<PathVerdict | null>(null)

  useEffect(() => {
    if (!open) return
    let current = true
    setListing({ status: "loading" })
    browse(dir).then(
      (entries) => {
        if (current) setListing({ status: "ready", entries })
      },
      () => {
        if (current) setListing({ status: "failed" })
      },
    )
    return () => {
      current = false
    }
  }, [browse, dir, open])

  useEffect(() => {
    if (validate === undefined || value.trim() === "") {
      setVerdict(null)
      onVerdict?.(null, value)
      return
    }
    let current = true
    const timer = setTimeout(() => {
      validate(value).then(
        (found) => {
          if (!current) return
          setVerdict(found)
          onVerdict?.(found, value)
        },
        () => {
          if (!current) return
          setVerdict(null)
          onVerdict?.(null, value)
        },
      )
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [validate, value, onVerdict])

  const parent = parentOf(dir)
  const entries = listing.status === "ready" ? filterEntries(listing.entries, filter) : []
  // Row 0 is `..` when there is a folder above.
  const rows: ReadonlyArray<PathEntry | "up"> = parent === null ? entries : ["up", ...entries]
  const current = Math.min(active, Math.max(0, rows.length - 1))

  const go = (next: string) => {
    setDir(next)
    setFilter("")
    setActive(0)
    onChange(next)
  }
  const choose = (row: PathEntry | "up") => {
    if (row === "up") {
      if (parent !== null) go(parent)
      return
    }
    if (blocked(row.disabledReason)) return
    if (row.kind === "file") {
      if (!directory) onChange(row.path)
      return
    }
    go(row.path)
  }

  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[current]
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault()
        setActive(Math.min(rows.length - 1, current + 1))
        return
      case "ArrowUp":
        event.preventDefault()
        if (current === 0) input.current?.focus()
        else setActive(current - 1)
        return
      case "Home":
        event.preventDefault()
        setActive(0)
        return
      case "End":
        event.preventDefault()
        setActive(rows.length - 1)
        return
      case "Enter":
      case "ArrowRight":
        if (row === undefined) return
        event.preventDefault()
        choose(row)
        return
      case "ArrowLeft":
      case "Backspace":
        if (parent === null) return
        event.preventDefault()
        go(parent)
        return
      case "Escape":
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        input.current?.focus()
        return
    }
  }

  useEffect(() => {
    list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView?.({ block: "nearest" })
  }, [current])

  const describedBy = [aria["aria-describedby"], verdict === null ? null : verdictId]
    .filter((part) => part !== null && part !== undefined)
    .join(" ")
  const VerdictIcon = verdict === null ? null : VERDICT_ICONS[verdict.tone]
  const activeRow = rows[current]

  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <div className="flex gap-2">
        <Input
          ref={input}
          id={id}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          invalid={invalid || verdict?.tone === "danger"}
          aria-label={aria["aria-label"]}
          aria-describedby={describedBy === "" ? undefined : describedBy}
          aria-controls={open ? listId : undefined}
          leading={<Folder aria-hidden />}
          onChange={(event) => {
            const typed = event.target.value
            onChange(typed)
            const target = browseTarget(typed)
            setDir(target.dir)
            setFilter(target.filter)
            setActive(0)
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && open) {
              event.preventDefault()
              list.current?.focus()
            } else if (event.key === "Escape" && open) {
              event.preventDefault()
              event.stopPropagation()
              setOpen(false)
            }
          }}
          className="min-w-0 flex-1 [&_input]:font-mono [&_input]:text-mono"
        />
        <Button
          icon={FolderOpen}
          disabled={disabled}
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => {
            const next = !open
            setOpen(next)
            if (next) {
              const target = browseTarget(value)
              setDir(target.dir)
              setFilter(target.filter)
            }
          }}
        >
          {t("browse")}
        </Button>
      </div>
      {verdict === null || VerdictIcon === null ? null : (
        <p
          id={verdictId}
          className={cx("flex items-start gap-1.5 text-small", VERDICT_LOOKS[verdict.tone])}
        >
          <VerdictIcon aria-hidden className="mt-px size-3.5 shrink-0" />
          <span>{verdict.message}</span>
        </p>
      )}
      {open ? (
        <div className="flex flex-col overflow-hidden rounded-lg border border-default bg-raised">
          <div className="flex h-9 items-center gap-1 border-b border-subtle bg-sunken pr-1 pl-2">
            <nav
              aria-label={t("pathCrumbs")}
              className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
            >
              {crumbsOf(dir).map((crumb, index, all) => (
                <span key={crumb.path} className="flex shrink-0 items-center gap-0.5">
                  {index > 0 ? <ChevronRight aria-hidden className="size-3 text-tertiary" /> : null}
                  <button
                    type="button"
                    onClick={() => go(crumb.path)}
                    aria-current={index === all.length - 1 ? "location" : undefined}
                    className={cx(
                      "rounded-sm px-1 py-0.5 font-mono text-mono-sm transition-colors duration-fast",
                      index === all.length - 1
                        ? "text-primary"
                        : "text-secondary hover:text-primary",
                      focusRing,
                    )}
                  >
                    {crumb.label}
                  </button>
                </span>
              ))}
            </nav>
            {listing.status === "loading" ? (
              <Spinner size={14} label={t("reading")} className="text-tertiary" />
            ) : null}
            <IconButton
              icon={X}
              label={t("closeBrowser")}
              size="sm"
              onClick={() => setOpen(false)}
            />
          </div>
          <div
            ref={list}
            id={listId}
            role="listbox"
            tabIndex={0}
            aria-label={dir}
            aria-activedescendant={activeRow === undefined ? undefined : `${listId}-${current}`}
            onKeyDown={onListKey}
            className={cx(
              "max-h-60 overflow-y-auto p-1",
              focusRingInset,
              "focus-visible:rounded-b-lg",
            )}
          >
            {rows.map((row, index) => (
              <BrowserRow
                key={row === "up" ? ".." : row.path}
                id={`${listId}-${index}`}
                index={index}
                row={row}
                active={index === current}
                directory={directory}
                onHover={() => setActive(index)}
                onChoose={() => choose(row)}
              />
            ))}
            {/* A refused path already says why under the field: not a second sentence here. */}
            {listing.status === "failed" ? (
              verdict?.tone === "danger" ? null : (
                <p className="px-2 py-1.5 text-small text-secondary">{t("browseFailed")}</p>
              )
            ) : listing.status === "ready" && entries.length === 0 ? (
              <p className="px-2 py-1.5 text-small text-secondary">
                {filter === "" ? t("browseEmpty") : t("noMatch")}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

const BrowserRow = ({
  id,
  index,
  row,
  active,
  directory,
  onHover,
  onChoose,
}: {
  readonly id: string
  readonly index: number
  readonly row: PathEntry | "up"
  readonly active: boolean
  readonly directory: boolean
  readonly onHover: () => void
  readonly onChoose: () => void
}) => {
  const t = useT(ComponentsMessages)
  const up = row === "up"
  const unusable = !up && (blocked(row.disabledReason) || (directory && row.kind === "file"))
  const Icon = up
    ? CornerLeftUp
    : row.kind === "git"
      ? FolderGit2
      : row.kind === "file"
        ? File
        : Folder
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the list's (aria-activedescendant).
    <div
      id={id}
      role="option"
      tabIndex={-1}
      data-index={index}
      aria-selected={active}
      aria-disabled={unusable || undefined}
      data-highlighted={active ? "" : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onMouseMove={onHover}
      onClick={onChoose}
      className={cx(
        "flex h-8 items-center gap-2 rounded-md px-2 text-body select-none",
        "data-highlighted:bg-hover",
        unusable ? "cursor-not-allowed text-disabled" : "cursor-pointer text-primary",
      )}
    >
      <Icon
        aria-hidden
        className={cx(
          "size-4 shrink-0",
          unusable
            ? "text-disabled"
            : !up && row.kind === "git"
              ? "text-primary"
              : "text-secondary",
        )}
      />
      <span
        className={cx("min-w-0 flex-1 truncate", up ? "text-secondary" : "font-mono text-mono")}
      >
        {up ? t("parentFolder") : row.name}
      </span>
      {up ? null : (
        <span className="shrink-0 truncate text-small text-tertiary">
          {blocked(row.disabledReason) ? row.disabledReason : row.note}
        </span>
      )}
      {!up && !unusable && row.kind !== "file" ? (
        <ChevronRight aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      ) : null}
    </div>
  )
}
