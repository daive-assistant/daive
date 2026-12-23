import { literal, type SessionSummary } from "@daive/sdk/contracts"
import { FileTooNew, PluginFiles } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { Approvals } from "../src/server/application/Approvals.ts"
import { digestOfFingerprints } from "../src/server/application/folderFiles.ts"
import {
  APPROVALS_FILE,
  APPROVALS_SPEC,
  ApprovalsFile,
  admissionOf,
  approvalOf,
  changeSince,
  FILES_SHOWN,
  filesLine,
  isApproved,
  START_OPERATION,
  type Start,
  saveApprovalOf,
  startedByOf,
  startPreview,
  withApproval,
} from "../src/server/domain/approvals.ts"
import type { FileFingerprint } from "../src/shared/folderDigest.ts"
import { authorOf, fakeSessions, keyOf, memoryFiles } from "./fixtures/fakes.ts"

const SAVED: ReadonlyArray<FileFingerprint> = [
  { path: "script.json", hash: "j1" },
  { path: "script.ts", hash: "t1" },
]

/** The folder after a `git pull` that changed the program and brought a helper. */
const PULLED: ReadonlyArray<FileFingerprint> = [
  { path: "lib/helper.ts", hash: "h1" },
  { path: "script.json", hash: "j1" },
  { path: "script.ts", hash: "t2" },
]

/** A write a script declares, as a card names it. */
const LABELS = { function: "gitlab.add_labels", label: literal("Add labels") }

const withApprovals = <A, E>(
  body: (files: ReturnType<typeof memoryFiles>) => Effect.Effect<A, E, Approvals>,
  seed: Readonly<Record<string, unknown>> = {},
  sessions: () => ReadonlyArray<SessionSummary> = () => [],
) => {
  const files = memoryFiles(seed)
  return body(files).pipe(
    Effect.provide(
      Approvals.layer.pipe(
        Layer.provide(
          Layer.merge(Layer.succeed(PluginFiles, files.service), fakeSessions(sessions)),
        ),
      ),
    ),
  )
}

describe("who may start a script, and which of its writes leave without asking", () => {
  const me = { behind: "me", gesture: true, byTool: false } as const
  /** Behind me with no gesture of mine on this very run: a step of a run of mine. */
  const step = { behind: "me", gesture: false, byTool: false } as const
  /** Behind me, but Claude called the tool that launched it. */
  const tool = { behind: "me", gesture: false, byTool: true } as const
  /** Nobody watching: a rule or a plugin alone, and a step of the run of either. */
  const alone = (["rule", "nobody"] as const).flatMap((behind) =>
    [false, true].map((one) => ({ behind, gesture: one, byTool: false })),
  )
  const declaring = [false, true]
  const of = (
    who: Pick<Start, "behind" | "gesture" | "byTool">,
    approved: boolean,
    writes: boolean,
  ) => admissionOf({ ...who, approved, writes })

  it("starts a folder as I approved it, its writes approved, whoever launched it", () => {
    for (const who of [me, step, tool, ...alone]) {
      for (const writes of declaring) {
        assert.deepStrictEqual(of(who, true, writes), {
          _tag: "start",
          record: false,
          writes: true,
        })
      }
    }
  })

  it("asks me before my own launch of another folder, when it declares writes", () => {
    assert.deepStrictEqual(of(me, false, true), { _tag: "ask" })
  })

  it("starts and approves another folder I launch, when it declares none", () => {
    assert.deepStrictEqual(of(me, false, false), { _tag: "start", record: true, writes: false })
  })

  it("starts a step of my run, approving nothing: each of its writes asks", () => {
    for (const writes of declaring) {
      assert.deepStrictEqual(of(step, false, writes), {
        _tag: "start",
        record: false,
        writes: false,
      })
    }
  })

  it("asks me before a tool Claude calls starts a folder not as I approved it", () => {
    for (const writes of declaring) {
      assert.deepStrictEqual(of(tool, false, writes), { _tag: "ask" })
    }
  })

  it("asks me before a rule or a plugin alone starts a folder not as I approved it", () => {
    for (const who of alone) {
      for (const writes of declaring) {
        assert.deepStrictEqual(of(who, false, writes), { _tag: "ask" })
      }
    }
  })
})

describe("the approvals, as data", () => {
  const empty = APPROVALS_SPEC.empty
  const approved = withApproval(empty, "ready", {
    digest: digestOfFingerprints(SAVED),
    files: [...SAVED],
    at: 10,
  })

  it("approve a script as one digest of its folder, and no other", () => {
    assert.isFalse(isApproved(empty, "ready", digestOfFingerprints(SAVED)))
    assert.isTrue(isApproved(approved, "ready", digestOfFingerprints(SAVED)))
    assert.isFalse(isApproved(approved, "ready", digestOfFingerprints(PULLED)))
    assert.isFalse(isApproved(approved, "other", digestOfFingerprints(SAVED)))
    // A name that is a property of every object is not a script I approved.
    assert.isUndefined(approvalOf(approved, "constructor"))
    assert.isFalse(isApproved(approved, "__proto__", digestOfFingerprints(SAVED)))
  })

  it("keep one approval per script: the latest replaces the one before", () => {
    const again = withApproval(approved, "ready", {
      digest: digestOfFingerprints(PULLED),
      files: [...PULLED],
      at: 20,
    })
    assert.deepStrictEqual(Object.keys(again.scripts), ["ready"])
    assert.isFalse(isApproved(again, "ready", digestOfFingerprints(SAVED)))
    assert.isTrue(isApproved(again, "ready", digestOfFingerprints(PULLED)))
  })

  it("are a versioned file of the plugin's data, private to me", () => {
    assert.strictEqual(APPROVALS_FILE, "approvals.json")
    assert.strictEqual(APPROVALS_SPEC.version, 1)
    assert.strictEqual(APPROVALS_SPEC.mode, 0o600)
    assert.deepStrictEqual(Schema.decodeUnknownSync(ApprovalsFile)(approved), approved)
    assert.throws(() => Schema.decodeUnknownSync(ApprovalsFile)({ version: 2, scripts: {} }))
  })

  it("name the files that changed since, or every file of a script never approved", () => {
    assert.deepStrictEqual(changeSince(approvalOf(approved, "ready"), PULLED), {
      unseen: false,
      files: ["lib/helper.ts", "script.ts"],
    })
    assert.deepStrictEqual(changeSince(undefined, PULLED), {
      unseen: true,
      files: ["lib/helper.ts", "script.json", "script.ts"],
    })
    // A file that went counts as changed.
    assert.deepStrictEqual(
      changeSince(approvalOf(approved, "ready"), [{ path: "script.ts", hash: "t1" }]).files,
      ["script.json"],
    )
  })

  it("say what a save approves beyond what the editor shows, and what of it changed", () => {
    const shown = ["script.json", "script.ts"]
    const folder: ReadonlyArray<FileFingerprint> = [
      { path: "lib/format.ts", hash: "f1" },
      ...PULLED,
    ]
    const since = changeSince(approvalOf(approved, "ready"), folder)
    assert.deepStrictEqual(saveApprovalOf("d", folder, since, shown, [LABELS]), {
      digest: "d",
      unseen: false,
      approved: false,
      shownChanged: ["script.ts"],
      others: [
        { path: "lib/format.ts", changed: true },
        { path: "lib/helper.ts", changed: true },
      ],
      writes: [LABELS],
    })
    // Approved with them: none changed since.
    const again = withApproval(approved, "ready", {
      digest: digestOfFingerprints(folder),
      files: [...folder],
      at: 2,
    })
    const asApproved = saveApprovalOf(
      "d",
      folder,
      changeSince(approvalOf(again, "ready"), folder),
      shown,
      [],
    )
    assert.deepStrictEqual(asApproved.others, [
      { path: "lib/format.ts", changed: false },
      { path: "lib/helper.ts", changed: false },
    ])
    assert.isTrue(asApproved.approved)
    assert.deepStrictEqual(asApproved.shownChanged, [])
    // Never approved: every one is new to me.
    assert.deepStrictEqual(saveApprovalOf("d", PULLED, changeSince(undefined, PULLED), shown, []), {
      digest: "d",
      unseen: true,
      approved: false,
      shownChanged: ["script.json", "script.ts"],
      others: [{ path: "lib/helper.ts", changed: true }],
      writes: [],
    })
    // Only what the editor shows: nothing more is approved.
    assert.deepStrictEqual(
      saveApprovalOf("d", SAVED, changeSince(approvalOf(approved, "ready"), SAVED), shown, [])
        .others,
      [],
    )
    // A file that went: the folder is no longer as approved, though nothing shown changed.
    const went = [{ path: "script.ts", hash: "t1" }]
    const after = saveApprovalOf(
      "d",
      went,
      changeSince(approvalOf(approved, "ready"), went),
      shown,
      [],
    )
    assert.isFalse(after.approved)
    assert.deepStrictEqual(after.shownChanged, [])
  })

  it("list a long change in one line that says how many more there are", () => {
    const many = Array.from({ length: FILES_SHOWN + 3 }, (_, index) => `f${index}.ts`)
    assert.strictEqual(filesLine(["a.ts", "b.ts"]), "a.ts, b.ts")
    assert.isTrue(filesLine(many).endsWith(`f${FILES_SHOWN - 1}.ts, +3`))
  })

  it("draw the card a run waits on: who started it, what changed, what it would write", () => {
    const changed = startPreview({
      name: "ready",
      change: { unseen: false, files: ["lib/helper.ts", "script.ts"] },
      editor: "/p/scripts/s/ready",
      writes: [LABELS],
      variables: [],
      secrets: [],
      launchedBy: { _tag: "Trigger", trigger: "gitlab/pushed" },
    })
    assert.strictEqual(changed.operation, START_OPERATION)
    assert.deepStrictEqual(changed.label, {
      key: "scripts.guard.changed",
      params: { name: "ready" },
    })
    assert.strictEqual(changed.text, "[ready](#/p/scripts/s/ready)")
    assert.isNull(changed.target)
    assert.deepStrictEqual(changed.facts, [
      { label: { key: "scripts.guard.byPlugin" }, value: "gitlab/pushed" },
      { label: { key: "scripts.guard.files" }, value: "lib/helper.ts, script.ts" },
      // By its label, and by the name script.json says it with.
      {
        label: { key: "scripts.guard.write", params: { label: literal("Add labels") } },
        value: "gitlab.add_labels",
      },
    ])

    // My own launch: nobody else to name.
    const unseen = startPreview({
      name: "ready",
      change: { unseen: true, files: ["script.json", "script.ts"] },
      editor: "/p/scripts/s/ready",
      writes: [],
      variables: [],
      secrets: [],
      launchedBy: { _tag: "Me" },
    })
    assert.strictEqual(keyOf(unseen.label), "scripts.guard.unseen")
    assert.deepStrictEqual(
      unseen.facts.map((fact) => keyOf(fact.label)),
      ["scripts.guard.files"],
    )
  })

  it("name who started a run: my automation, or the plugin whose trigger or rule did", () => {
    const rule = { _tag: "Rule", event: "e", depth: 1 } as const
    assert.deepStrictEqual(
      startedByOf({ ...rule, rule: "core/label-mine", name: "Label when approved" }),
      { label: { key: "scripts.guard.byAutomation" }, value: "Label when approved" },
    )
    // A rule with no name, or a run kept without it: by its id.
    for (const name of [undefined, " "]) {
      assert.deepStrictEqual(
        startedByOf({ ...rule, rule: "core/label-mine", ...(name === undefined ? {} : { name }) }),
        { label: { key: "scripts.guard.byAutomation" }, value: "label-mine" },
      )
    }
    assert.deepStrictEqual(startedByOf({ ...rule, rule: "gitlab/nightly", name: "Nightly" }), {
      label: { key: "scripts.guard.byPlugin" },
      value: "Nightly",
    })
    assert.isNull(startedByOf({ _tag: "Me" }))
  })
})

describe("the approvals, as a file of this machine", () => {
  it.effect("approves nothing until told, then exactly the folder it was given", () =>
    withApprovals((files) =>
      Effect.gen(function* () {
        const approvals = yield* Approvals
        assert.isFalse(yield* approvals.isApproved("ready", SAVED))
        assert.deepStrictEqual(yield* approvals.changeOf("ready", SAVED), {
          unseen: true,
          files: ["script.json", "script.ts"],
        })
        // Reading writes nothing.
        assert.strictEqual(files.writes.size, 0)

        yield* approvals.approve("ready", SAVED)
        assert.isTrue(yield* approvals.isApproved("ready", SAVED))
        assert.isFalse(yield* approvals.isApproved("ready", PULLED))
        assert.isFalse(yield* approvals.isApproved("other", SAVED))
        assert.deepStrictEqual(yield* approvals.changeOf("ready", PULLED), {
          unseen: false,
          files: ["lib/helper.ts", "script.ts"],
        })

        // One file, `approvals.json`: the script, the digest of every file of its folder, when.
        assert.deepStrictEqual([...files.held.keys()], [APPROVALS_FILE])
        const kept = files.held.get(APPROVALS_FILE) as ApprovalsFile
        assert.strictEqual(kept.version, 1)
        assert.strictEqual(kept.scripts.ready?.digest, digestOfFingerprints(SAVED))
        assert.deepStrictEqual(kept.scripts.ready?.files, [...SAVED])
        assert.isNumber(kept.scripts.ready?.at)
      }),
    ),
  )

  it.effect("approves nothing while Claude is in a turn in the script, and says why", () => {
    let sessions: ReadonlyArray<SessionSummary> = [authorOf("ready", "running")]
    return withApprovals(
      (files) =>
        Effect.gen(function* () {
          const approvals = yield* Approvals
          const refused = yield* Effect.flip(approvals.approve("ready", SAVED))
          assert.strictEqual(keyOf(refused.message), "scripts.guard.authorWriting")
          // Waiting on my answer to one of its requests, it is still in its turn.
          sessions = [authorOf("ready", "waiting")]
          yield* Effect.flip(approvals.approve("ready", SAVED))
          assert.strictEqual(files.writes.size, 0)
          assert.isFalse(yield* approvals.isApproved("ready", SAVED))

          // Another script's Claude, or its own once the turn ended, keeps nothing from it.
          sessions = [authorOf("other", "running"), authorOf("ready", "idle")]
          yield* approvals.approve("ready", SAVED)
          assert.isTrue(yield* approvals.isApproved("ready", SAVED))
        }),
      {},
      () => sessions,
    )
  })

  it.effect("reads what an earlier run of Daive approved", () =>
    withApprovals(
      () =>
        Effect.gen(function* () {
          const approvals = yield* Approvals
          assert.isTrue(yield* approvals.isApproved("ready", SAVED))
        }),
      {
        [APPROVALS_FILE]: {
          version: 1,
          scripts: {
            ready: { digest: digestOfFingerprints(SAVED), files: [...SAVED], at: 1 },
          },
        },
      },
    ),
  )

  it.effect("approves nothing, and overwrites nothing, when a newer Daive wrote the file", () =>
    Effect.gen(function* () {
      let opened = 0
      const tooNew = PluginFiles.of({
        file: () => {
          opened += 1
          return Effect.fail(new FileTooNew({ path: "/data/approvals.json", found: 2, known: 1 }))
        },
        remove: () => Effect.die("never removed"),
      })
      yield* Effect.gen(function* () {
        const approvals = yield* Approvals
        yield* approvals.approve("ready", SAVED)
        assert.isFalse(yield* approvals.isApproved("ready", SAVED))
        assert.isTrue((yield* approvals.changeOf("ready", SAVED)).unseen)
      }).pipe(
        Effect.provide(
          Approvals.layer.pipe(
            Layer.provide(Layer.merge(Layer.succeed(PluginFiles, tooNew), fakeSessions())),
          ),
        ),
      )
      assert.strictEqual(opened, 1)
    }),
  )
})
