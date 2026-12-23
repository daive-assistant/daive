import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import {
  changed,
  emptied,
  limited,
  many,
  pageEdited,
  propertyRemoved,
  propertyRenamed,
  rowTrashed,
  statusMoved,
  unansweredNext,
  unshared,
  up,
} from "../src/sandbox/cues.ts"
import { answer, FAKE_VERSION } from "../src/sandbox/fake.ts"
import { type FakeNotion, pageNamed, urlOf, userMention } from "../src/sandbox/state.ts"
import {
  ANA,
  BOARD_ADDRESS,
  BOARD_ROWS,
  EVERY_COLUMN,
  EXPORT_RULES,
  FAKE_CONNECTION_TOKEN,
  FAKE_TOKEN,
  initialWorld,
  LOGIN_NEED,
  ME,
  NOTES,
  OTHER_ROWS,
  PASSKEY,
  REQUESTS,
  SALARY,
  TASKS,
  taskId,
  VISIBLE_COLUMNS,
} from "../src/sandbox/world.ts"
import { parseAddress } from "../src/shared/address.ts"
import { fakeNotion } from "./fakeNotion.ts"

const START = Date.parse("2026-12-23T10:00:30.500Z")
const NOW = Date.parse("2026-12-23T12:34:56.789Z")
const world = initialWorld(START)

/** What the fake says, loosely typed: each test names what it reads. */
// biome-ignore lint/suspicious/noExplicitAny: the JSON of an answer
type Loose = any

const ask = (
  method: string,
  url: string,
  body: unknown = null,
  on: FakeNotion = world,
  more: { readonly token?: string | null; readonly version?: string | null; now?: number } = {},
) => {
  const token = more.token === undefined ? FAKE_TOKEN : more.token
  const found = answer(on, {
    method,
    url,
    authorization: token === null ? null : `Bearer ${token}`,
    version: more.version === undefined ? FAKE_VERSION : more.version,
    body,
    now: more.now ?? NOW,
  })
  return { ...found, body: found.body as Loose }
}

const TASK = taskId(31)
const TEXT = `/v1/pages/${TASK}/markdown`
const QUERY = `/v1/data_sources/${TASKS.source}/query`
const BOARD = { property: TASKS.team, multi_select: { contains: "Web" } }

const replace = (old: string, next: string, on = world, id = TASK) =>
  ask(
    "PATCH",
    `/v1/pages/${id}/markdown`,
    {
      type: "update_content",
      update_content: { content_updates: [{ old_str: old, new_str: next }] },
    },
    on,
  )
const insert = (content: string, position: unknown = { type: "end" }, on = world, id = TASK) =>
  ask(
    "PATCH",
    `/v1/pages/${id}/markdown`,
    { type: "insert_content", insert_content: { content, position } },
    on,
  )

describe("the fake Notion's reads", () => {
  it("says whose token it is, and refuses another, and a request without its version", () => {
    const mine = ask("GET", "/v1/users/me")
    expect(mine.body.bot.owner).toMatchObject({ type: "user", user: { id: ME.id, name: ME.name } })
    expect(mine.body.bot.workspace_name).toBe("Acme")
    expect(
      ask("GET", "/v1/users/me", null, world, { token: FAKE_CONNECTION_TOKEN }).body.bot.owner,
    ).toEqual({ type: "workspace", workspace: true })
    for (const token of [null, "other"]) {
      const refused = ask("GET", "/v1/users/me", null, world, { token })
      expect([refused.status, refused.body.object, refused.body.code]).toEqual([
        401,
        "error",
        "unauthorized",
      ])
    }
    expect(ask("GET", "/v1/users/me", null, world, { version: null }).body.code).toBe(
      "missing_version",
    )
  })

  it("follows an address to its view, whose only filter is a quick one", () => {
    const address = parseAddress(BOARD_ADDRESS)
    expect(address).toEqual({ id: TASKS.database, view: TASKS.board })
    const view = ask("GET", `/v1/views/${address?.view}`).body
    expect(view).toMatchObject({
      object: "view",
      name: "Sprint board",
      data_source_id: TASKS.source,
      parent: { database_id: TASKS.database },
      filter: null,
      quick_filters: { [TASKS.team]: { multi_select: { contains: "Web" } } },
    })
    expect(ask("GET", `/v1/views?database_id=${TASKS.database}`).body.results).toEqual([
      { object: "view", id: TASKS.board },
      { object: "view", id: TASKS.mine },
    ])
    expect(ask("GET", `/v1/databases/${TASKS.database}`).body.data_sources).toEqual([
      { id: TASKS.source, name: "Tasks" },
    ])
    const { properties } = ask("GET", `/v1/data_sources/${TASKS.source}`).body
    expect(properties.Status.id).toBe(TASKS.status)
    expect(properties.Status.status.groups.map((one: Loose) => one.name)).toEqual([
      "To-do",
      "In progress",
      "Complete",
    ])
    expect(properties.Status.status.groups.map((one: Loose) => one.option_ids.length)).toEqual([
      2, 3, 1,
    ])
  })

  it("gives the rows of the view, its quick filter left out all of them", () => {
    const board = ask("POST", QUERY, { filter: { and: [BOARD] } }).body
    expect(board.results).toHaveLength(BOARD_ROWS)
    expect(ask("POST", QUERY, {}).body.results).toHaveLength(BOARD_ROWS + OTHER_ROWS)
    const dates = board.results.map((one: Loose) => one.last_edited_time)
    expect(dates).toEqual(dates.toSorted().toReversed())
    const mine = ask("GET", `/v1/views/${TASKS.mine}`).body
    expect(
      ask("POST", QUERY, { filter: mine.filter }).body.results.map((one: Loose) => one.id),
    ).toEqual([taskId(34), taskId(40)])
  })

  it("gives a listed page its title alone, one read by its id everything, or what is named", () => {
    const alone = ask("GET", `/v1/pages/${TASK}`).body
    expect(Object.keys(alone.properties)).toEqual(
      expect.arrayContaining(["Name", "Status", "Assignee", "ID"]),
    )
    expect(alone.url).toBe(urlOf({ id: TASK, title: "Export as CSV" }))
    expect(Object.keys(ask("POST", QUERY, {}).body.results[0].properties)).toEqual(["Name"])
    const params = new URLSearchParams(
      ["title", TASKS.status, TASKS.person, TASKS.key].map((id) => ["filter_properties", id]),
    )
    const { properties } = ask("GET", `/v1/pages/${TASK}?${params}`).body
    expect(properties.Status).toMatchObject({ id: TASKS.status, status: { name: "In progress" } })
    expect(properties.Assignee.people).toMatchObject([{ id: ANA.id, name: "Ana" }])
    expect(properties.ID.unique_id).toEqual({ prefix: "TASK", number: 31 })
    expect(ask("GET", `/v1/pages/${TASK}?filter_properties=none`).status).toBe(400)
  })

  it("gives a title in pieces, and a part only of a long relation", () => {
    const { title } = ask("GET", `/v1/pages/${taskId(35)}`).body.properties.Name
    expect(title.map((one: Loose) => one.type)).toEqual(["text", "mention"])
    const related = ask(
      "GET",
      `/v1/pages/${taskId(34)}?${new URLSearchParams({ filter_properties: TASKS.related })}`,
    ).body.properties.Related
    expect([related.relation.length, related.has_more]).toEqual([25, true])
  })

  it("gives its rows page by page", () => {
    const held = many(world, NOW, { count: 230 })
    const ids: Array<string> = []
    let cursor: string | null = null
    let pages = 0
    do {
      const body: Loose = { filter: BOARD, ...(cursor === null ? {} : { start_cursor: cursor }) }
      const found: Loose = ask("POST", QUERY, body, held).body
      ids.push(...found.results.map((one: Loose) => one.id))
      expect(found.has_more).toBe(found.next_cursor !== null)
      cursor = found.next_cursor
      pages++
    } while (cursor !== null)
    expect([pages, ids.length, new Set(ids).size]).toEqual([3, 230, 230])
    expect(ask("POST", QUERY, { page_size: 101 }).status).toBe(400)
  })

  it("refuses a filter it does not know, or nested more than two levels deep", () => {
    const refused = (filter: unknown) => ask("POST", QUERY, { filter })
    const view = ask("GET", `/v1/views/${REQUESTS.view}`).body
    const requests = `/v1/data_sources/${REQUESTS.source}/query`
    expect(ask("POST", requests, { filter: view.filter }).body.results).toHaveLength(2)
    expect(ask("POST", requests, { filter: { and: [view.filter] } }).body.code).toBe(
      "validation_error",
    )
    expect(refused({ property: "gone", status: { equals: "Done" } }).status).toBe(400)
    expect(refused({ property: TASKS.status, status: { equals: "Nowhere" } }).status).toBe(400)
    expect(refused({ property: TASKS.status, select: { equals: "Done" } }).status).toBe(400)
    expect(refused({ property: TASKS.status, status: { like: "Done" } }).status).toBe(400)
    expect(refused({}).status).toBe(400)
    const done = refused({ property: TASKS.status, status: { group_equals: "Complete" } })
    expect(done.body.results).toHaveLength(5)
  })

  it("tells a page from a database, and says nothing of what I cannot see", () => {
    expect(ask("GET", `/v1/pages/${TASKS.database}`).body.code).toBe("validation_error")
    expect(ask("GET", `/v1/databases/${TASK}`).body.code).toBe("validation_error")
    const hidden = unshared(world)
    for (const path of [
      `/v1/databases/${TASKS.database}`,
      `/v1/data_sources/${TASKS.source}`,
      `/v1/views/${TASKS.board}`,
      `/v1/pages/${TASK}`,
      TEXT,
    ]) {
      const gone = ask("GET", path, null, hidden)
      expect([gone.status, gone.body.code]).toEqual([404, "object_not_found"])
    }
  })

  it("searches titles only", () => {
    const found = (words: string) =>
      ask("POST", "/v1/search", { query: words }).body.results.map((one: Loose) => one.id)
    expect(found("export rules")).toEqual([EXPORT_RULES.id])
    expect(found("order of the screen")).toEqual([])
    expect(found("tasks")).toEqual([TASKS.source])
    expect(found("salary")).toEqual([SALARY.id])
  })

  it("gives the open comments, and the transcript of a meeting only when asked", () => {
    const comments = ask("GET", `/v1/comments?block_id=${TASK}`).body.results
    expect(comments.map((one: Loose) => one.display_name.resolved_name)).toEqual(["Bob", "Ana"])
    expect(comments[1].discussion_id).toBe(comments[0].discussion_id)
    const meeting = world.pages.find((one) => one.transcript !== undefined)?.id
    const text = (query: string) =>
      ask("GET", `/v1/pages/${meeting}/markdown${query}`).body.markdown
    expect(text("")).not.toContain("Bob: then")
    expect(text("?include_transcript=true")).toContain("Bob: then")
  })
})

describe("the fake Notion's writes", () => {
  it("replaces a text that is there once, and refuses it absent or there twice", () => {
    const done = replace(EVERY_COLUMN, VISIBLE_COLUMNS)
    expect(done.status).toBe(200)
    expect(done.wrote).toEqual({ kind: "page.text", page: TASK })
    expect(done.body).toMatchObject({ object: "page_markdown", truncated: false })
    expect(done.body.markdown).toContain(VISIBLE_COLUMNS)

    const absent = replace("Never written.", "x")
    expect([absent.status, absent.body.code, absent.wrote]).toEqual([400, "validation_error", null])
    expect(absent.body.message).toContain("No matches found for Never written..")
    expect(absent.body.additional_data.tool_error_code).toBe("invalid_input")
    expect(absent.world).toBe(world)
    const twice = replace("export", "x")
    expect(twice.status).toBe(400)
    expect(twice.body.message).toContain("Multiple matches found")
    // Someone changed the page meanwhile: the text is not there any more.
    expect(replace(EVERY_COLUMN, "x", pageEdited(world, NOW)).status).toBe(400)
  })

  it("adds a text at the end, or after a heading that is there once", () => {
    expect(insert("Last line.").body.markdown).toMatch(/\n\nLast line\.$/)
    const after = insert("- Two.", { type: "after_content", anchor: "## Decisions" })
    expect(after.body.markdown).toContain("## Decisions\n\n- Two.\n\n- One file")
    expect(insert("x", { type: "after_content", anchor: "## Nowhere" }).status).toBe(400)
    expect(insert("x", { type: "after_content", anchor: "Decisions" }).status).toBe(400)
    // An empty page.
    expect(insert("First.", { type: "end" }, world, taskId(41)).body.markdown).toBe("First.")
  })

  it("takes writes on a locked page", () => {
    const id = taskId(36)
    expect(ask("GET", `/v1/pages/${id}`).body.is_locked).toBe(true)
    expect(insert("Still written.", { type: "end" }, world, id).status).toBe(200)
  })

  it("makes a mention of the bare address of a page, but not in a link, code or a comment", () => {
    const url = urlOf(SALARY)
    const text = insert(`See ${url}, [here](${url}) or \`${url}\`. Ask @Ana.`).body.markdown
    expect(text.match(/<mention /g)).toHaveLength(2)
    expect(text).toContain(`>${SALARY.title}</mention>, [here](${url}) or \`${url}\`. Ask @Ana.`)
    const comment = ask("POST", "/v1/comments", { parent: { page_id: TASK }, markdown: url })
    expect(comment.body.rich_text).toMatchObject([{ type: "text", plain_text: url }])
  })

  it("notes whom a write notifies, a silent one nobody", () => {
    const ana = `user://${ANA.id}`
    expect(insert(`${userMention(ANA)} asked.`).world.notified).toEqual([
      { page: TASK, who: ana, by: "page.text" },
    ])
    expect(insert(`\\${userMention(ANA)} and @Ana asked.`).world.notified).toEqual([])
    const people = (mode: string) =>
      ask("PATCH", `/v1/pages/${taskId(41)}`, {
        properties: { [TASKS.person]: { people: [{ id: ANA.id }] } },
        notifications: { mode },
      }).world.notified
    expect(people("default")).toHaveLength(1)
    expect(people("silent")).toEqual([])
  })

  it("dates to the minute, moved by a text and never by a comment", () => {
    const editedAt = (on: FakeNotion) =>
      ask("GET", `/v1/pages/${TASK}`, null, on).body.last_edited_time
    const before = editedAt(world)
    expect(before).toMatch(/:00\.000Z$/)
    const comment = ask("POST", "/v1/comments", { parent: { page_id: TASK }, markdown: "Seen." })
    expect(comment.body).toMatchObject({
      object: "comment",
      created_time: "2026-12-23T12:34:00.000Z",
      display_name: { resolved_name: ME.name },
    })
    expect(editedAt(comment.world)).toBe(before)
    expect(editedAt(insert("More.").world)).toBe("2026-12-23T12:34:00.000Z")
    // An answer joins the thread; one to a thread that is not there is refused.
    const reply = (discussion_id: string) =>
      ask("POST", "/v1/comments", { discussion_id, markdown: "Thanks." }, comment.world)
    expect(reply(comment.body.discussion_id).body.discussion_id).toBe(comment.body.discussion_id)
    expect(reply(TASK).status).toBe(404)
  })

  it("creates a row with its key, and a page under another, which then names it", () => {
    const title = { title: [{ text: { content: "New one" } }] }
    const row = ask("POST", `/v1/pages?filter_properties=${TASKS.key}`, {
      parent: { data_source_id: TASKS.source },
      properties: { title },
      markdown: "Text.",
      notifications: { mode: "silent" },
    })
    expect(row.body.parent).toMatchObject({ type: "data_source_id", database_id: TASKS.database })
    expect(row.body.properties.ID.unique_id.number).toBe(42)
    const under = ask("POST", "/v1/pages", {
      parent: { page_id: LOGIN_NEED.id },
      properties: { title },
    })
    expect(under.body.properties.title.title[0].plain_text).toBe("New one")
    const text = ask("GET", `/v1/pages/${LOGIN_NEED.id}/markdown`, null, under.world).body.markdown
    expect(text).toContain(">New one</page>")
  })

  it("refuses what would delete a page, and any field it does not know", () => {
    const { markdown } = pageNamed(world, LOGIN_NEED.id)
    const child = markdown.slice(markdown.indexOf("<page "))
    expect(child).toContain(PASSKEY.title)
    expect(replace(child, "", world, LOGIN_NEED.id).status).toBe(400)
    expect(ask("PATCH", TEXT, { type: "replace_content", replace_content: {} }).status).toBe(400)
    expect(ask("PATCH", `/v1/pages/${TASK}`, { in_trash: true }).status).toBe(400)
    expect(ask("DELETE", `/v1/pages/${TASK}`).status).toBe(400)
  })

  it("sets properties, refuses an unknown status, and adds an unknown choice as Notion does", () => {
    const set = (properties: unknown) => ask("PATCH", `/v1/pages/${TASK}`, { properties })
    const done = set({ [TASKS.status]: { status: { name: "Done" } }, [TASKS.due]: { date: null } })
    expect(pageNamed(done.world, TASK).properties[TASKS.status]).toBe("Done")
    expect(pageNamed(done.world, TASK).properties[TASKS.due]).toBeUndefined()
    expect(set({ [TASKS.status]: { status: { name: "Nowhere" } } }).status).toBe(400)
    expect(set({ [TASKS.key]: { unique_id: { number: 2 } } }).status).toBe(400)
    expect(set({ Gone: { number: 2 } }).status).toBe(400)
    const added = set({ [TASKS.priority]: { select: { name: "Urgent" } } })
    const { properties } = ask("GET", `/v1/data_sources/${TASKS.source}`, null, added.world).body
    expect(properties.Priority.select.options).toHaveLength(4)
  })
})

describe("the fake Notion when it does not answer", () => {
  it("asks to wait with a 429 or a 529, until it is over", () => {
    for (const status of [429, 529] as const) {
      const held = limited(world, NOW, { status, seconds: 30 })
      const found = ask("GET", TEXT, null, held)
      expect([found.status, found.headers["retry-after"]]).toEqual([status, "30"])
      expect(found.body.code).toBe(status === 429 ? "rate_limited" : "service_overload")
      expect(ask("GET", TEXT, null, held, { now: NOW + 30_000 }).status).toBe(200)
      expect(ask("GET", TEXT, null, up(held)).status).toBe(200)
    }
  })

  it("answers one write with a 503: saved and told, saved and untold, or lost", () => {
    const note = (on: FakeNotion) =>
      ask(
        "POST",
        "/v1/pages",
        {
          parent: { data_source_id: NOTES.source },
          properties: { title: { title: [{ text: { content: "Kept" } }] } },
        },
        on,
      )
    const kept = (on: FakeNotion) => on.pages.filter((one) => one.title === "Kept")
    const told = note(unansweredNext(world, "saved"))
    expect(told.status).toBe(503)
    expect(told.body.code).toBe("service_unavailable")
    expect(told.body.additional_data.committed_resource_id).toBe(kept(told.world)[0]?.id)
    expect(told.wrote?.kind).toBe("page.create")
    // Once: a second sending makes a second page.
    expect(kept(note(told.world).world)).toHaveLength(2)

    const untold = note(unansweredNext(world, "saved-untold"))
    expect([untold.status, untold.body.additional_data]).toEqual([503, undefined])
    expect(kept(untold.world)).toHaveLength(1)
    const lost = note(unansweredNext(world, "lost"))
    expect([lost.status, lost.wrote, kept(lost.world).length]).toEqual([503, null, 0])

    // A change is told as saved, but without an id; a read is answered as usual.
    const changedText = insert("More.", { type: "end" }, unansweredNext(world, "saved"))
    expect(changedText.status).toBe(503)
    expect(changedText.body.additional_data.committed_resource_id).toBeUndefined()
    expect(ask("GET", TEXT, null, unansweredNext(world, "saved")).status).toBe(200)
  })
})

describe("the cues of the fake Notion", () => {
  it("move what it says, each play of an edit being another change", () => {
    const text = (on: FakeNotion) => pageNamed(on, "TASK-31").markdown
    const once = pageEdited(world, NOW)
    expect(text(once)).toContain(VISIBLE_COLUMNS)
    const twice = pageEdited(once, NOW)
    expect(new Set([text(world), text(once), text(twice), text(pageEdited(twice, NOW))]).size).toBe(
      4,
    )
    expect(pageNamed(statusMoved(world, NOW), "TASK-31").properties[TASKS.status]).toBe("In review")
    expect(() => statusMoved(world, NOW, { status: "Nowhere" })).toThrow()
    expect(() => pageEdited(world, NOW, { page: "TASK-999" })).toThrow()
    expect(pageNamed(changed(world, NOW, { text: "Words" }), "TASK-33").title).toBe("Words")
  })

  it("take rows and properties away", () => {
    const rows = (on: FakeNotion) => ask("POST", QUERY, { filter: BOARD }, on).body.results.length
    const trashed = rowTrashed(world, NOW)
    expect(rows(trashed)).toBe(BOARD_ROWS - 1)
    expect(ask("GET", `/v1/pages/${taskId(40)}`, null, trashed).body.in_trash).toBe(true)
    expect(rows(emptied(world, NOW))).toBe(0)
    expect(rows(many(world, NOW, { count: 5 }))).toBe(5)
    const names = (on: FakeNotion) =>
      ask("GET", `/v1/data_sources/${TASKS.source}`, null, on).body.properties
    expect(names(propertyRemoved(world)).Status).toBeUndefined()
    expect(names(propertyRenamed(world)).Progress.id).toBe(TASKS.status)
  })
})

describe("the fake Notion served", () => {
  it.live("counts what it is asked by route, and notes the writes it takes alone", () =>
    Effect.gen(function* () {
      const fake = yield* fakeNotion
      const send = (method: string, path: string, body?: unknown) =>
        Effect.promise(async () => {
          const response = await fetch(`${fake.url}${path}`, {
            method,
            headers: {
              authorization: `Bearer ${FAKE_TOKEN}`,
              "notion-version": FAKE_VERSION,
              "content-type": "application/json",
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          })
          return { status: response.status, headers: response.headers, body: await response.json() }
        })
      yield* send("GET", TEXT)
      yield* send("GET", TEXT)
      expect(yield* fake.askedOf("GET /v1/pages/{id}/markdown")).toBe(2)
      expect(yield* fake.askedOf("POST /v1/search")).toBe(0)

      const update = (old_str: string) => ({
        type: "update_content",
        update_content: { content_updates: [{ old_str, new_str: VISIBLE_COLUMNS }] },
      })
      expect((yield* send("PATCH", TEXT, update("Never written."))).status).toBe(400)
      expect(fake.writes).toEqual([])
      expect((yield* send("PATCH", TEXT, update(EVERY_COLUMN))).status).toBe(200)
      expect(fake.writes).toMatchObject([
        {
          plugin: "notion",
          kind: "page.text",
          entity: { kind: "notion.page", id: TASK },
          body: update(EVERY_COLUMN),
        },
      ])
      yield* fake.change((held, now) => limited(held, now, { status: 529, seconds: 9 }))
      const slowed = yield* send("GET", TEXT)
      expect([slowed.status, Number(slowed.headers.get("retry-after")) > 0]).toEqual([529, true])
    }),
  )
})
