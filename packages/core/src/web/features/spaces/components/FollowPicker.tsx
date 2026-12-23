import {
  type FollowState,
  followKey,
  SPACE_LIMITS,
  type SpaceFollow,
  type SpacePreview,
} from "@daive/sdk/contracts"
import { TextView, useHasCatalogs, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, IconButton, SearchField, Select, Spinner } from "@daive/sdk/ui"
import { catalogValueAtom, useTargetKindIcon } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Plus, TriangleAlert, X } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { parsedTargetsAtom } from "../../catalog/index.ts"
import { SpacesWebMessages } from "../messages.ts"
import {
  followedSo,
  foundIn,
  type OfferSection,
  sectionsOf,
  sectionWith,
  withFollow,
  withoutFollow,
} from "../model/follows.ts"

/** Offers of one sort shown before I type, and once I did. */
const FIRST = 5
const FOUND = 20

/** One thing followed: what it is, what it brings now, how, and what is wrong with it. */
const Followed = ({
  follow,
  section,
  state,
  onOnly,
  onDrop,
}: {
  readonly follow: SpaceFollow
  readonly section: OfferSection | undefined
  readonly state: FollowState | undefined
  readonly onOnly: (only: "all" | "linked") => void
  readonly onDrop: () => void
}) => {
  const t = useT(SpacesWebMessages)
  const iconOf = useTargetKindIcon()
  const Icon = iconOf(follow._tag === "Target" ? follow.ref.kind : follow.kind)
  const linked = follow._tag === "Group" && follow.only === "linked"
  const what: ReactNode =
    follow._tag === "Target" ? (
      t("follow.alone")
    ) : follow._tag === "View" ? (
      t("follow.view")
    ) : section?.one == null ? null : (
      <TextView text={section.one} />
    )
  return (
    <li className="flex flex-col gap-1.5 px-3 py-2.5" data-testid="followed">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <Icon aria-hidden className="size-4 shrink-0 text-tertiary" />
        <span className="flex min-w-0 flex-1 basis-40 flex-col">
          <span className="truncate text-body font-medium text-primary">{follow.label}</span>
          <span className="text-small text-secondary">
            {what}
            {state === undefined || linked || state.gone ? null : (
              <>
                {what === null ? null : " · "}
                {t("follow.brings", { count: state.targets })}
              </>
            )}
          </span>
        </span>
        {follow._tag === "Group" ? (
          <Select
            size="sm"
            aria-label={t("follow.how", { label: follow.label })}
            value={follow.only}
            onChange={(value) => onOnly(value === "linked" ? "linked" : "all")}
            options={[
              { value: "all", label: t("follow.all") },
              { value: "linked", label: t("follow.linked") },
            ]}
          />
        ) : null}
        <IconButton
          size="sm"
          icon={X}
          label={t("follow.drop", { label: follow.label })}
          onClick={onDrop}
        />
      </div>
      {state?.gone === true ? (
        <p className="flex items-start gap-1.5 text-small text-waiting">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("follow.gone")}
        </p>
      ) : (state?.targets ?? 0) > SPACE_LIMITS.targets ? (
        <p className="flex items-start gap-1.5 text-small text-waiting">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("follow.many", { max: SPACE_LIMITS.targets })}
        </p>
      ) : section?.note == null ? null : (
        <p className="text-small text-tertiary">
          <TextView text={section.note} />
        </p>
      )}
    </li>
  )
}

const Offer = ({
  icon: Icon,
  label,
  detail,
  onAdd,
}: {
  readonly icon: ReturnType<ReturnType<typeof useTargetKindIcon>>
  readonly label: string
  readonly detail?: string | undefined
  readonly onAdd: () => void
}) => {
  const t = useT(SpacesWebMessages)
  return (
    <li>
      <button
        type="button"
        aria-label={t("follow.add", { label })}
        onClick={onAdd}
        className="group flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-body text-primary hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
      >
        <Icon aria-hidden className="size-4 shrink-0 text-tertiary" />
        <span className="shrink-0 truncate">{label}</span>
        <span className="min-w-0 flex-1 truncate text-small text-secondary">{detail}</span>
        <Plus aria-hidden className="size-4 shrink-0 text-tertiary group-hover:text-primary" />
      </button>
    </li>
  )
}

const Heading = ({ children }: { readonly children: ReactNode }) => (
  <h4 className="px-2 pt-2 pb-1 text-small font-medium text-secondary">{children}</h4>
)

/**
 * What a space follows, in one place: what I picked, with what each brings, then one search over
 * everything the plugins offer (projects, views, repositories) and over one target, by its
 * reference or its address.
 */
export const FollowPicker = ({
  follows,
  onChange,
  preview,
}: {
  readonly follows: ReadonlyArray<SpaceFollow>
  readonly onChange: (follows: ReadonlyArray<SpaceFollow>) => void
  /** What it holds as it is; `null` while it is read. */
  readonly preview: SpacePreview | null
}) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const hasWords = useHasCatalogs()
  const iconOf = useTargetKindIcon()
  const catalog = useAtomValue(catalogValueAtom)
  const [words, setWords] = useState("")
  const typed = words.trim()
  const parsed = useAtomValue(parsedTargetsAtom(typed))
  const kinds = catalog?.targetKinds
  // What I follow keeps the name I saw: a kind waits for its plugin's words.
  const sections = useMemo(
    () =>
      sectionsOf(
        (kinds ?? []).filter(({ plural }) => hasWords(plural)),
        text,
      ),
    [kinds, hasWords, text],
  )
  const found = foundIn(sections, typed, follows, typed === "" ? FIRST : FOUND)
  const known = new Set(follows.map(followKey))
  const looking = typed !== "" && (AsyncResult.isInitial(parsed) || parsed.waiting)
  const alone = (typed !== "" && AsyncResult.isSuccess(parsed) ? parsed.value : []).filter(
    ({ ref }) =>
      ref.kind.includes(".") && !known.has(followKey({ _tag: "Target", ref, label: "" })),
  )
  const states = new Map(preview?.follows.map((one) => [one.key, one]))
  const full = follows.length >= SPACE_LIMITS.follows
  const add = (follow: SpaceFollow) => {
    onChange(withFollow(follows, follow))
    setWords("")
  }
  const headingOf = ({ several, brings }: OfferSection): string =>
    `${several === null ? t("follow.views") : text(several)} · ${text(brings)}`
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {follows.length === 0 ? null : (
        <ul
          aria-label={t("form.follows")}
          className="flex flex-col divide-y divide-subtle rounded-xl border border-default bg-surface"
        >
          {follows.map((follow) => {
            const key = followKey(follow)
            return (
              <Followed
                key={key}
                follow={follow}
                section={sectionWith(sections, key)}
                state={states.get(key)}
                onOnly={(only) => onChange(followedSo(follows, key, only))}
                onDrop={() => onChange(withoutFollow(follows, key))}
              />
            )
          })}
        </ul>
      )}
      {preview === null || preview.suggested.length === 0 || full ? null : (
        <div className="flex flex-col gap-2 rounded-xl border border-dashed border-strong px-3 py-2.5">
          <p className="text-small text-secondary">{t("follow.suggested")}</p>
          <div className="flex flex-wrap gap-2">
            {preview.suggested.map(({ kind, group, label }) => (
              <Button
                key={`${kind}:${group}`}
                size="sm"
                icon={Plus}
                onClick={() => add({ _tag: "Group", kind, group, label, only: "linked" })}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      )}
      {full ? (
        <Banner tone="info">{t("follow.full", { max: SPACE_LIMITS.follows })}</Banner>
      ) : (
        <div className="flex min-w-0 flex-col gap-2">
          <SearchField
            value={words}
            onChange={setWords}
            debounceMs={150}
            placeholder={t("follow.search")}
          />
          <div className="max-h-80 overflow-y-auto rounded-xl border border-default bg-surface p-1.5">
            {alone.length === 0 ? null : (
              <section>
                <Heading>{t("follow.reference")}</Heading>
                <ul>
                  {alone.map(({ ref, label, title }) => (
                    <Offer
                      key={`${ref.kind}:${ref.id}`}
                      icon={iconOf(ref.kind)}
                      label={label}
                      detail={title}
                      onAdd={() => add({ _tag: "Target", ref, label })}
                    />
                  ))}
                </ul>
              </section>
            )}
            {found.map((section) => (
              <section key={section.key}>
                <Heading>{headingOf(section)}</Heading>
                <ul>
                  {section.offers.map((offer) => (
                    <Offer
                      key={offer.key}
                      icon={iconOf(section.kind)}
                      label={offer.label}
                      onAdd={() => add(offer.follow)}
                    />
                  ))}
                </ul>
                {section.left === 0 ? null : (
                  <p className="px-2 py-1 text-small text-tertiary">
                    {t("follow.left", { count: section.left })}
                  </p>
                )}
              </section>
            ))}
            {alone.length === 0 && found.length === 0 ? (
              looking || kinds === undefined ? (
                <p className="flex items-center gap-2 px-2 py-3 text-small text-tertiary">
                  <Spinner size={14} />
                  {t("follow.looking")}
                </p>
              ) : (
                <p className="px-2 py-3 text-small text-secondary">
                  {t(typed === "" ? "follow.none" : "follow.noMatch")}
                </p>
              )
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}
