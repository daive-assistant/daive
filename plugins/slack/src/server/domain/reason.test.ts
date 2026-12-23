import { describe, expect, it } from "@effect/vitest"
import { channelsNamedIn, mentionsOf, reasonOf } from "./reason.ts"

const ME = "U0ADA"
const why = (text: string, more: { mine?: boolean; inMyThread?: boolean } = {}) =>
  reasonOf({ mine: false, inMyThread: false, me: ME, text, ...more })

describe("why a message is for me", () => {
  it("names me, with or without the name Slack may add", () => {
    expect(why("<@U0ADA> you wrote it, right?")).toBe("mentioned")
    expect(why("ask <@U0ADA|ada>")).toBe("mentioned")
  })

  it("does not take everyone, a group or someone else for me", () => {
    for (const text of [
      "<!here> lunch",
      "<!channel> the build is red",
      "<!everyone>",
      "<!subteam^S0TEAM|@backend> have a look",
      "<@U0ANA> yours",
      "<@U0ADA2> not me either",
      "@ada, U0ADA",
      "&lt;@U0ADA&gt; quoted",
    ]) {
      expect(why(text), text).toBeNull()
    }
  })

  it("replies in a thread I wrote in, and says first that it names me", () => {
    expect(why("is it done?", { inMyThread: true })).toBe("replied")
    expect(why("<!here> done", { inMyThread: true })).toBe("replied")
    expect(why("<@U0ADA> done?", { inMyThread: true })).toBe("mentioned")
  })

  it("is never what I wrote", () => {
    expect(why("<@U0ADA> note to self", { mine: true, inMyThread: true })).toBeNull()
  })
})

describe("the people a text names", () => {
  it("are given once each, without the groups", () => {
    expect(
      mentionsOf("<@U0ANA> and <@W0LEO|leo>, <@U0ANA>, <!here>, <#C0BACKEND|backend>"),
    ).toEqual(["U0ANA", "W0LEO"])
  })
})

describe("the channels a text names", () => {
  it("are given by id, with or without the name Slack may add", () => {
    expect(
      channelsNamedIn("<#C0BACKEND|backend>, <#G0OPS|> and <#C0DESIGN>, not #C0X nor <@U0ANA>"),
    ).toEqual(["C0BACKEND", "G0OPS", "C0DESIGN"])
  })
})
