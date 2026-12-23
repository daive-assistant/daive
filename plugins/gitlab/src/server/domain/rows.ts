import type { Batch, BatchRow, Row } from "@daive/sdk/server"
import { Option, Schema } from "effect"
import {
  Discussion,
  MergeRequest,
  MergeRequestFacts,
  type MergeRequestItem,
} from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import { blocksOf, type StageSettings, stageOf, stagesOf } from "./stages.ts"

/**
 * What the plugin keeps of a merge request in the store, and how a read becomes a batch. Pure.
 *
 * A merge request's row holds the fields the store declares (`store.ts`), then what the page shows
 * of it: the model, its description, its facts. Its discussions and its head pipeline are rows it
 * owns. `me` is who read it (its role is mine), `summary` what the lists said of it then
 * (`freshness.ts`).
 */
export const MergeRequestRow = Schema.Struct({
  project: Schema.Number,
  iid: Schema.Number,
  reference: Schema.String,
  author: Schema.String,
  state: Schema.String,
  draft: Schema.Boolean,
  labels: Schema.Array(Schema.String),
  updatedAt: Schema.String,
  me: Schema.String,
  summary: Schema.String,
  mergeRequest: MergeRequest,
  description: Schema.String,
  descriptionCut: Schema.Boolean,
  facts: MergeRequestFacts,
  discussionsCut: Schema.Boolean,
  pipelineId: Schema.NullOr(Schema.Number),
})
export type MergeRequestRow = typeof MergeRequestRow.Type

/**
 * A head pipeline's row: what reads its jobs needs. Its id is `<merge request id>:<pipeline id>`
 * (`pipelineRowIdOf`): two merge requests of the same commit share a head pipeline, and each owns
 * a row of its own.
 */
export const PipelineRow = Schema.Struct({
  pipelineId: Schema.Number,
  status: Schema.String,
  projectId: Schema.Number,
  url: Schema.NullOr(Schema.String),
})
export type PipelineRow = typeof PipelineRow.Type

const decodeMergeRequestRow = Schema.decodeUnknownOption(MergeRequestRow)
const decodeDiscussion = Schema.decodeUnknownOption(Discussion)
const decodePipeline = Schema.decodeUnknownOption(PipelineRow)

/** The id of the row of the head pipeline `pipelineId` of the merge request `mergeRequestId`. */
export const pipelineRowIdOf = (mergeRequestId: string, pipelineId: number): string =>
  `${mergeRequestId}:${pipelineId}`

/** A merge request's row as the plugin wrote it; `null` when it no longer decodes. */
export const mergeRequestRowOf = (row: Row): MergeRequestRow | null =>
  Option.getOrNull(decodeMergeRequestRow(row.data))

/** A discussion's row (the discussion itself, `resolved` declared); `null` when it no longer decodes. */
export const discussionOf = (row: Row): Discussion | null =>
  Option.getOrNull(decodeDiscussion(row.data))

/** A pipeline's row; `null` when it no longer decodes. */
export const pipelineRowOf = (row: Row): PipelineRow | null =>
  Option.getOrNull(decodePipeline(row.data))

/** A merge request read in full, with what its row keeps beside it. */
export interface ReadEntry {
  readonly mergeRequest: MergeRequest
  readonly description: string
  readonly descriptionCut: boolean
  readonly discussions: ReadonlyArray<Discussion>
  readonly discussionsCut: boolean
  readonly facts: MergeRequestFacts
  readonly pipelineId: number | null
  readonly summary: string
}

/** What a merge request's row holds of a full read, by `me`. */
export const mergeRequestRowOfRead = (read: ReadEntry, me: string): MergeRequestRow => {
  const mr = read.mergeRequest
  return {
    project: mr.projectId,
    iid: mr.iid,
    reference: referenceOf(mr),
    author: mr.author,
    state: mr.state,
    draft: mr.draft,
    labels: mr.labels,
    updatedAt: mr.updatedAt,
    me,
    summary: read.summary,
    mergeRequest: mr,
    description: read.description,
    descriptionCut: read.descriptionCut,
    facts: read.facts,
    discussionsCut: read.discussionsCut,
    pipelineId: read.pipelineId,
  }
}

/** The row of a merge request read in full, its discussions and its pipeline under it. */
export const rowOfRead = (read: ReadEntry, me: string): BatchRow => {
  const mr = read.mergeRequest
  return {
    id: mr.id,
    data: mergeRequestRowOfRead(read, me),
    children: {
      discussion: read.discussions.map((discussion) => ({
        id: discussion.id,
        data: discussion,
      })),
      pipeline:
        read.pipelineId === null
          ? []
          : [
              {
                id: pipelineRowIdOf(mr.id, read.pipelineId),
                data: {
                  pipelineId: read.pipelineId,
                  status: mr.pipeline,
                  projectId: mr.projectId,
                  url: mr.pipelineUrl,
                } satisfies PipelineRow,
              },
            ],
    },
  }
}

/**
 * A full batch of a read: the merge requests read again, those kept (by id, their rows in
 * `known`), and the projects and authors of both. Every row the instance still has is listed, so
 * what is not here leaves it.
 */
export const batchOf = (input: {
  readonly reads: ReadonlyArray<ReadEntry>
  readonly kept: ReadonlyArray<string>
  readonly known: ReadonlyMap<string, MergeRequestRow>
  readonly me: string
}): Batch => {
  const keptRows = input.kept.flatMap((id) => {
    const row = input.known.get(id)
    return row === undefined ? [] : [{ id, row }]
  })
  const models = [
    ...input.reads.map((read) => read.mergeRequest),
    ...keptRows.map(({ row }) => row.mergeRequest),
  ]
  const projects = new Map<number, { path: string; defaultBranch: string | null }>()
  const users = new Map<string, { name: string; avatarUrl: string | null }>()
  for (const mr of models) {
    projects.set(mr.projectId, { path: mr.project, defaultBranch: mr.defaultBranch })
    users.set(mr.author, { name: mr.extras.author.name, avatarUrl: mr.extras.author.avatarUrl })
  }
  return {
    full: true,
    rows: {
      merge_request: [
        ...input.reads.map((read) => rowOfRead(read, input.me)),
        ...keptRows.map(({ id }) => ({ id, kept: true as const })),
      ],
      project: [...projects].map(([id, data]) => ({ id, data })),
      user: [...users].map(([id, data]) => ({ id, data })),
    },
  }
}

/**
 * A partial batch of a read of some merge requests: those read again, with their projects and
 * authors as `batchOf` gives them, and those that left (`gone`, by id).
 */
export const rowsBatchOf = (input: {
  readonly reads: ReadonlyArray<ReadEntry>
  readonly gone: ReadonlyArray<string>
  readonly me: string
}): Batch => ({
  full: false,
  rows: batchOf({ reads: input.reads, kept: [], known: new Map(), me: input.me }).rows,
  gone: { merge_request: input.gone },
})

/** A merge request as a list shows it, at the stage the settings of now give it. */
export const itemOf = (
  row: MergeRequestRow,
  fetchedAt: number,
  settings: StageSettings,
  filters: (mr: MergeRequest, stages: ReadonlyArray<string>) => ReadonlyArray<string>,
): MergeRequestItem => {
  const mr = row.mergeRequest
  return {
    mergeRequest: mr,
    stage: stageOf(mr, settings),
    blocks: blocksOf(mr, settings),
    filters: filters(mr, stagesOf(mr, settings)),
    fetchedAt,
  }
}

/** The latest activity first. */
export const byActivity = (a: MergeRequestItem, b: MergeRequestItem): number =>
  b.mergeRequest.updatedAt.localeCompare(a.mergeRequest.updatedAt)
