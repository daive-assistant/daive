import { useT } from "@daive/sdk/i18n/react"
import { Circle, CircleCheck, CircleDot } from "lucide-react"
import { SessionsWebMessages } from "../../messages.ts"
import type { Todo } from "../../model/toolLooks.ts"

/** The plan as Claude keeps it: what it does now, where it stands. */
export interface Plan {
  readonly todos: ReadonlyArray<Todo>
  readonly done: number
  readonly current: Todo | null
}

/** The steps of the plan, opened above the line: 160 px at most, then it scrolls. */
export const PlanList = ({ plan, id }: { readonly plan: Plan; readonly id: string }) => {
  const t = useT(SessionsWebMessages)
  return (
    <ol
      id={id}
      aria-label={t("planSteps")}
      className="flex max-h-40 flex-col gap-1 overflow-y-auto border-b border-subtle py-2 pl-6"
    >
      {plan.todos.map((todo) => (
        <li key={todo.content} className="flex items-start gap-2 text-small">
          {todo.status === "completed" ? (
            <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success-dot" />
          ) : todo.status === "in_progress" ? (
            <CircleDot aria-hidden className="mt-0.5 size-3.5 shrink-0 text-working-dot" />
          ) : (
            <Circle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-disabled" />
          )}
          <span
            className={todo.status === "completed" ? "text-tertiary line-through" : "text-primary"}
          >
            {todo.status === "in_progress" ? todo.activeForm : todo.content}
          </span>
        </li>
      ))}
    </ol>
  )
}
