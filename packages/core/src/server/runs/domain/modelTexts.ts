/**
 * What a model reads of a run, not the person: in English, like the rest of what a model is told.
 *
 * The first message of a session launched on targets, when the person wrote none: each named by
 * what a model calls its kind and its reference ("Work on merge request team/api!42.").
 */
export const workOn = (targets: ReadonlyArray<{ readonly kind: string; readonly label: string }>) =>
  `Work on ${targets.map((one) => `${one.kind} ${one.label}`).join(", ")}.`

/** Why a write a body called did not leave: its line could not be kept in the run's log. */
export const WRITE_NOT_LOGGED =
  "Not sent: the run's log has no room left for the line that says so. Nothing left Daive."
