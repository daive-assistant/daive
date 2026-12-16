import { Schema } from "effect"

/**
 * Who wrote a value. It decides how a value reaches a model, and later what an unattended run
 * may read.
 * - `own`: the person, Daive, or a computation (ids, counts, states, URLs of the instance).
 * - `team`: colleagues (titles, descriptions, threads, labels and branches of a merge request).
 * - `outside`: anyone (public issue trackers, error reports). A session that read such a value is
 *   marked `readOutside`: every write toward the outside asks first.
 */
export const Trust = Schema.Literals(["own", "team", "outside"])
export type Trust = typeof Trust.Type

/** A trust on a target whose text came from outside: `team` becomes `outside`, never higher. */
export const lowered = (trust: Trust, outside: boolean | undefined): Trust =>
  outside === true && trust === "team" ? "outside" : trust

const RANK: Readonly<Record<Trust, number>> = { own: 0, team: 1, outside: 2 }

/** The least trusted of `trusts`; `own` for none. */
export const lowestTrust = (trusts: ReadonlyArray<Trust>): Trust =>
  trusts.reduce<Trust>((lowest, trust) => (RANK[trust] > RANK[lowest] ? trust : lowest), "own")
