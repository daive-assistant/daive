import { useT } from "@daive/sdk/i18n/react"
import { Button, DateField, Dialog, Field, type MenuEntry } from "@daive/sdk/ui"
import { CalendarDays, CalendarX, Sunrise } from "lucide-react"
import { type ReactNode, useState } from "react"
import { ScheduleMessages } from "../../messages.ts"

const DAY = 86_400_000

/** Local midnight of the day of `at`, `days` later. */
const midnightOf = (at: number, days: number): number => {
  const date = new Date(at)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime()
}

/** Tomorrow, at local midnight. */
export const tomorrowOf = (now: number): number => midnightOf(now, 1)

/** The next Monday, at local midnight: a week on when today is a Monday. */
export const mondayOf = (now: number): number => {
  const weekday = new Date(now).getDay()
  const ahead = (8 - weekday) % 7 || 7
  return midnightOf(now, ahead)
}

/** Local midnight of the calendar day `day` (`YYYY-MM-DD`), `null` when it is not one. */
export const dayStartOf = (day: string): number | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (match === null) return null
  const at = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime()
  return Number.isNaN(at) ? null : at
}

/**
 * Pause until: a date before which nothing rings (`SetScheduleHere` with that `from`). Tomorrow,
 * Monday, a day picked in `DateField`, or until I resume (`null`). It ends by itself, even if Daive
 * was off then, and nothing it skipped is caught up. Its items go in the schedule's `⋯` menu; its
 * dialog, for a picked day, is rendered beside it.
 */
export const usePauseMenu = ({
  label,
  now,
  onPause,
}: {
  readonly label: string
  readonly now: number
  /** Pause until `from` (`null`: until I resume). */
  readonly onPause: (from: number | null) => void
}): {
  readonly items: ReadonlyArray<MenuEntry>
  readonly dialog: ReactNode
  /** Opens the same choices in a dialog: `p`, and the palette's « Pause {label} ». */
  readonly choose: () => void
} => {
  const t = useT(ScheduleMessages)
  const [picking, setPicking] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [day, setDay] = useState<string | null>(null)
  const picked = day === null ? null : dayStartOf(day)
  const valid = picked !== null && picked > now - DAY
  const items: ReadonlyArray<MenuEntry> = [
    {
      key: "tomorrow",
      label: t("menu.tomorrow"),
      icon: Sunrise,
      onSelect: () => onPause(tomorrowOf(now)),
    },
    {
      key: "monday",
      label: t("menu.monday"),
      icon: CalendarDays,
      onSelect: () => onPause(mondayOf(now)),
    },
    {
      key: "pick",
      label: t("menu.pickDate"),
      icon: CalendarDays,
      onSelect: () => {
        setDay(null)
        setPicking(true)
      },
    },
    { key: "resume", label: t("menu.untilResume"), icon: CalendarX, onSelect: () => onPause(null) },
  ]
  const chosen = (from: number | null) => {
    setChoosing(false)
    onPause(from)
  }
  const dialog = (
    <>
      <Dialog
        open={choosing}
        onOpenChange={setChoosing}
        size="sm"
        title={t("pause.title", { label })}
        footer={
          <Button variant="secondary" onClick={() => setChoosing(false)}>
            {t("pause.cancel")}
          </Button>
        }
      >
        <div className="flex flex-col items-stretch gap-2">
          <Button
            variant="secondary"
            icon={Sunrise}
            autoFocus
            onClick={() => chosen(tomorrowOf(now))}
          >
            {t("menu.tomorrow")}
          </Button>
          <Button variant="secondary" icon={CalendarDays} onClick={() => chosen(mondayOf(now))}>
            {t("menu.monday")}
          </Button>
          <Button
            variant="secondary"
            icon={CalendarDays}
            onClick={() => {
              setChoosing(false)
              setDay(null)
              setPicking(true)
            }}
          >
            {t("menu.pickDate")}
          </Button>
          <Button variant="secondary" icon={CalendarX} onClick={() => chosen(null)}>
            {t("menu.untilResume")}
          </Button>
        </div>
      </Dialog>
      <Dialog
        open={picking}
        onOpenChange={setPicking}
        size="sm"
        title={t("pause.title", { label })}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPicking(false)}>
              {t("pause.cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={!valid}
              onClick={() => {
                if (!valid || picked === null) return
                setPicking(false)
                onPause(picked)
              }}
            >
              {t("pause.confirm")}
            </Button>
          </>
        }
      >
        <Field label={t("pause.date")}>
          {(ids) => (
            <DateField
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={day}
              clearable={false}
              onChange={setDay}
            />
          )}
        </Field>
      </Dialog>
    </>
  )
  return { items, dialog, choose: () => setChoosing(true) }
}
