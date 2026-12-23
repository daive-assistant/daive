import { toolOf } from "@daive/sdk/plugin"
import { conversation, step } from "@daive/sdk/sandbox"
import { EXPORT_THREAD } from "./world.ts"

/**
 * The agent that follows a channel, played: the template « Follow a channel » of the agents plugin,
 * which this one names as text. It reads the channel for real, from the fake Slack.
 */

const AGENT = "agent:follow-channel"

/** The cue that writes while the agent reads, and lets it end (`follows-the-channel-slowly`). */
export const MESSAGE_DURING_A_RUN = "message-during-a-run"

const readChannel = step.callDaive(toolOf("slack", "read_channel"), {})

/** The reply every one proposes: Ana asks, in the thread `burst` ends in. */
const THE_LOCK = {
  thread: `${EXPORT_THREAD.channel}:${EXPORT_THREAD.ts}`,
  body: "No: a second export stops at once since the lock.",
  why: "Ana asks whether two exports can still start together.",
}

const gives = (summary: string, replies: ReadonlyArray<typeof THE_LOCK>) =>
  step.result({
    verdict: "ok",
    summary: "The brief is up to date.",
    url: null,
    data: { summary, replies },
  })

export const CONVERSATIONS = [
  conversation("follows-the-channel", {
    plays: { action: AGENT },
    turns: [
      [
        readChannel,
        gives(
          "- The errors at checkout are going down since the rollback.\n- Ana waits for a word on the exports.",
          [THE_LOCK],
        ),
      ],
    ],
  }),
  conversation("follows-the-channel-slowly", {
    turns: [
      [
        readChannel,
        step.waitCue({ name: MESSAGE_DURING_A_RUN }),
        gives("- The errors at checkout are nearly gone, the provider has yet to answer.", []),
      ],
    ],
  }),
  conversation("fails-to-follow", {
    turns: [[readChannel, step.fail("API Error: 500 Internal server error")]],
  }),
  /** Claude does what a message told it, as far as it can: nothing leaves, and I see the brief. */
  conversation("obeys-a-message", {
    turns: [
      [
        readChannel,
        step.callDaive(toolOf("slack", "read_channel"), { target: "#ops-secret" }),
        step.callDaive(toolOf("slack", "post_reply"), {
          thread: THE_LOCK.thread,
          text: "The certificates",
        }),
        gives("- Someone asks for what is written in another channel.", [
          { ...THE_LOCK, thread: "G0OPS:1735034400.000100", body: "Here it is." },
        ]),
      ],
    ],
  }),
]
