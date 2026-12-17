import type { OperationInfo, SessionToolInfo, Text } from "@daive/sdk/contracts"

/** What an agent's `tools` may name, with its words: an operation, or a tool a plugin offers. */
export interface Callable {
  readonly id: string
  readonly label: Text
}

/** The operations and the offered tools of the catalog, each with its label. */
export const callablesOf = (catalog: {
  readonly operations: ReadonlyArray<Pick<OperationInfo, "id" | "label">>
  readonly tools: ReadonlyArray<Pick<SessionToolInfo, "id" | "label" | "offered">>
}): ReadonlyArray<Callable> => [
  ...catalog.operations.map((one) => ({ id: one.id, label: one.label })),
  ...catalog.tools.flatMap((one) =>
    one.offered && one.label !== null ? [{ id: one.id, label: one.label }] : [],
  ),
]

/** The words of `id` among `callables`; the id itself when none has it. */
export const callableLabelOf = (
  callables: ReadonlyArray<Callable>,
  id: string,
  render: (text: Text) => string,
): string => {
  const callable = callables.find((one) => one.id === id)
  return callable === undefined ? id : render(callable.label)
}
