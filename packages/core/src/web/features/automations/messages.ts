import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * What the Automations page, the editor of an automation and Settings › Automations say,
 * namespace `web.automations`. Why a firing did not launch is the server's (`core.triggers`).
 */
export const AutomationsWebMessages = defineMessages("web.automations", {
  en: {
    "page.title": "Automations",
    "page.description":
      "They launch an action when an event happens: after my go-ahead, or alone if I chose it.",
    "page.new": "New automation",
    "page.pause": "Pause",
    "page.resume": "Resume",
    "page.limits": "Limits of the automations",
    "page.paused":
      "Automations are paused: nothing starts alone, each launch waits in the queue until I resume.",
    "page.readFailed": "The automations could not be read",
    "page.empty": "No automation yet",
    "page.emptyHelp":
      "An automation watches for an event, such as a run that fails, and launches an action on what it happened to.",

    "waiting.count": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 run waits for my go-ahead",
        other: `${p.count} runs wait for my go-ahead`,
      }),
    "waiting.help": "They wait in the queue of Runs, with what I launch.",
    "waiting.open": "Open the queue",

    "rules.title": "My automations",
    "rules.help": "What I wrote here: each one fires on its events, from the moment it is saved.",
    "rules.empty": "No automation of mine",
    "rules.emptyHelp": "I write one here: an event, the action it launches, and how it starts.",
    "rules.pluginsTitle": "From plugins",
    "rules.pluginsHelp":
      "Rules a plugin saved for me: each one is edited in its plugin, while that plugin is active.",

    "rule.enabled": "Enabled",
    "rule.disabled": "Disabled",
    "rule.enabledNamed": (p: { name: string }) => `Enable ${p.name}`,
    "rule.ofPlugin": (p: { owner: string }) => `From ${p.owner}`,
    "rule.on": "When",
    "rule.conditions": "Conditions",
    "rule.launches": "Launches",
    "rule.actionGone": "not known to Daive now",
    /** A scheduled rule whose runs alone failed 3 times in a row: it asks me first again. */
    "rule.fellBack": "Asks first again",
    "rule.fellBackWhy":
      "3 failures in a row while alone. It waits for my go-ahead until I let it start alone again.",
    "rule.fellBackRun": "Open the run",
    /** A plugin's rule whose plugin is not here now. */
    "rule.ownerGone": "Plugin not here",
    "rule.ownerGoneWhy": (p: { owner: string }) =>
      `${p.owner} is not here: this automation does not start until it is back.`,
    /** How a rule on events gathers them, and its own cap of a day. */
    "rule.pace": "How often",
    /** Events a rule that gathers them holds now, until it is quiet or its run ends. */
    "rule.held": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 event waits", other: `${f.number(p.count)} events wait` }),
    "rule.lastFiring": "Last firing",
    "rule.neverFired": "None recently",
    "rule.edit": "Edit",
    "rule.editNamed": (p: { name: string }) => `Edit ${p.name}`,
    "rule.history": "History",
    "rule.historyNamed": (p: { name: string }) => `History of ${p.name}`,
    "rule.delete": "Delete",
    "rule.confirmDelete": "Delete it",
    "rule.deleted": (p: { name: string }) => `Automation “${p.name}” deleted`,

    "mode.ask": "Asks me first",
    "mode.askHelp":
      "Each launch waits for my go-ahead in the queue of Runs, and in my notifications, until I approve or remove it.",
    "mode.alone": "Alone",
    "mode.aloneHelp":
      "It launches by itself, within the limits of Settings › Automations; beyond them, the launch waits in the queue. My yes holds for what I see here: if its action, inputs, events or place change, it asks me again. A write outside Daive still asks me, each time, unless the action as I approved it declares it.",
    "mode.changed": "Asks me again",
    "mode.unknown": "Action not found",
    "mode.shadow": "Dry run",
    "mode.shadowHelp":
      "It starts by itself and keeps what it would have written, without sending it, for me to look at. After 5 dry runs I have not looked at, it skips what happens until I do. I go live when the proofs are there. Only what goes through Daive is held.",
    "mode.shadowUnavailable": "This kind of action cannot run as a dry run.",
    "rule.goLive": "Go live",
    "rule.goLiveNamed": (p: { name: string }) => `Go live: ${p.name}`,
    "rule.dryRunAgain": "Dry run again",
    "rule.dryRunAgainNamed": (p: { name: string }) => `Make ${p.name} a dry run again`,
    "rule.dryRunAgainDone": (p: { name: string }) => `“${p.name}” is a dry run again`,
    "changed.again": "Let it start alone again",
    "changed.againNamed": (p: { name: string }) => `Let ${p.name} start alone again`,
    "changed.runAgain": "Run, and let it start alone again",
    "changed.runAgainNamed": (p: { name: string }) =>
      `Run ${p.name}, and let its automation start alone again`,
    "allow.confirmed": (p: { rule: string }) => `“${p.rule}” starts alone`,

    "firing.launching": "Launching",
    "firing.launched": "Launched",
    "firing.skipped": "Not launched",
    "firing.on": (p: { event: string }) => `On ${p.event}`,
    "firing.by": (p: { owner: string }) => `Rule of ${p.owner}`,
    "firing.released": "After my go-ahead",
    /** A firing of a rule that starts at a time that took the place of others waiting for me. */
    "firing.replaced": (p: { count: number }, f: Formatters) => `${f.number(p.count)} missed`,
    /** A firing of a rule that gathers its events: how many it stands for. */
    "firing.gathered": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "for 1 event", other: `for ${f.number(p.count)} events` }),
    "firing.openLaunch": "Open launch",
    "firing.openLaunchNamed": (p: { rule: string }) => `Open the launch of ${p.rule}`,
    "firing.seeRun": "See the run",

    "history.title": "History",
    "history.help":
      "What each automation did with an event, the latest first, and why it did not launch.",
    "history.empty": "Nothing yet: each event an automation watches for shows here.",
    "history.more": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 older firing is not shown.",
        other: `${p.count} older firings are not shown.`,
      }),
    "history.filter": "The firings of one automation",
    "history.all": "Every automation",
    "history.clear": "Show all",
    "rule.notFound": "No such automation",
    "rule.notFoundHelp": (p: { rule: string }) =>
      `Daive knows no automation or firing named ${p.rule}: it may have been deleted.`,

    "event.unknown": "an event Daive does not know",
    "condition.yes": "yes",
    "condition.no": "no",
    "condition.text": (p: { value: string }) => `“${p.value}”`,
    "condition.is": (p: { field: string; value: string }) => `${p.field} is ${p.value}`,
    "condition.always": (p: { conditions: string }) => `If ${p.conditions}`,
    "condition.on": (p: { event: string; conditions: string }) =>
      `For “${p.event}”, if ${p.conditions}`,

    "editor.loading": "Loading the automation",
    "editor.newTitle": "New automation",
    "editor.editTitle": "Automation",
    "editor.newDescription": "When an event happens, it launches an action on what it happened to.",
    "editor.editDescription": "Saved, it applies to the events that happen from then on.",
    "editor.readFailed": "The automations could not be read",
    "editor.readFailedHelp": "Daive could not read its automations: I try again once it answers.",
    "editor.notFound": "Automation not found",
    "editor.notFoundHelp": "Daive does not know this automation: it may have been deleted.",
    "editor.back": "See the automations",
    "editor.saved": (p: { name: string }) => `Automation “${p.name}” saved`,
    "editor.save": "Save",
    "editor.create": "Create the automation",
    "editor.close": "Close",
    "editor.seeHistory": "See its history",
    "editor.idle": "A name, an event and an action are enough.",
    "editor.step.when": "Name and event",
    "editor.step.whenHelp": "What I call it, and what it watches for.",
    "editor.step.launch": "Launch",
    "editor.step.launchHelp": "What it launches then, and where.",
    "editor.step.start": "How it starts",
    "editor.step.startHelp": "As a dry run, after my go-ahead, or alone.",
    "editor.step.review": "Review",
    "editor.step.reviewHelp": "What will happen, as it stands.",
    "editor.identity": "Name",
    "editor.identityHelp": "What I call it, and whether it watches.",
    "editor.name": "Name",
    "editor.namePlaceholder": "Fix a failed pipeline",
    "editor.enabled": "Enabled",
    "editor.enabledHelp": "Disabled, it fires on nothing; what already waits stays.",
    "editor.events": "When",
    "editor.eventsHelp":
      "The events it fires on, among everything Daive knows: on what each happened to, when it happened to something.",
    "editor.trigger": "It starts",
    "editor.trigger.event": "An event happens",
    "editor.trigger.schedule": "At a time",
    "editor.scheduleHelp": "When it starts, and what it does with a time Daive could not keep.",
    "editor.late": "If missed",
    "editor.pace": "How often",
    "editor.paceHelp": "At each event, or once for a burst of them.",
    "editor.action": "Launch",
    "editor.actionHelp": "The action it launches, and the inputs I give it.",
    "editor.where": "Where",
    "editor.whereHelp": "Where it runs when an event happens to no target.",
    "backtest.title": "Last 7 days",
    "backtest.help":
      "What it would have done on the events this machine kept. Nothing is launched.",
    "backtest.noEvent": "I pick an event to see what it would have done.",
    "backtest.loading": "Replaying the last 7 days",
    "backtest.error": "Could not replay the last 7 days.",
    "backtest.retry": "Retry",
    "backtest.started": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Would have started once.",
        other: `Would have started ${f.number(p.count)} times.`,
        zero: "Would have started 0 times.",
      }),
    "backtest.zeroHelp": "Its conditions may be too strict, or the event did not happen.",
    "backtest.capped": (p: { count: number; at: number }, f: Formatters) =>
      `${f.date(p.at)}: daily cap reached at ${f.time(p.at)}, ${f.plural(p.count, {
        one: "1 start held back",
        other: `${f.number(p.count)} starts held back`,
      })}.`,
    "backtest.cut": (p: { days: number }, f: Formatters) =>
      p.days < 1
        ? "Only today's events are kept on this machine."
        : `Only ${f.plural(p.days, { one: "1 day", other: `${f.number(p.days)} days` })} of events are kept on this machine.`,
    "backtest.most": "Most on",
    "backtest.times": (p: { label: string; count: number }) => `${p.label} ×${p.count}`,
    "backtest.moments": "When it would have started",
    "backtest.heldByCap": "Held by the daily cap",
    "backtest.dryRunOn": "Dry run on this",
    "backtest.dryRunOnNamed": (p: { event: string; at: number }, f: Formatters) =>
      `Dry run on ${p.event} of ${f.dateTime(p.at)}`,
    "backtest.saveFirst": "Save it first",
    "backtest.noDryRun": "This kind of action cannot run as a dry run.",
    "backtest.dryRunStarted": "Dry run started",
    "backtest.openRun": "Open the run",

    "editor.mode": "How it starts",
    "editor.modeHelp": "After my go-ahead, or alone.",
    "editor.aloneUnknown":
      "Its action is not known to Daive now: it cannot start alone. I choose Asks me first, or wait for its plugin.",

    "events.picker": "The events it fires on",
    "events.failed": "I could not read the events Daive knows.",
    "events.conditions": "Conditions",
    "events.conditionsHelp": "An event only counts when the fields of its data hold these values.",
    "events.since":
      "It only fires on what happens once it is saved: nothing that already happened launches it.",

    "pace.gather": "Start once for a burst of events",
    "pace.gatherHelp":
      "For each target, and never while its run is under way there: what happens meanwhile starts one run after it.",
    "pace.quiet": "Wait until it is quiet for",
    "pace.atMost": "At most",
    "pace.atMostHelp": "It then starts even if it is not quiet.",
    "pace.perDay": "Starts alone, at most",
    "pace.perDayHelp":
      "Beyond, a run waits for my go-ahead. Empty, the limit of Settings › Automations applies.",
    "pace.aDay": "a day",

    "where.label": "Workspace",
    "where.hint":
      "Without one, such an event waits for my go-ahead, unless it happens in a run: then it runs in that run's workspace.",
    "where.scheduleHint": "A scheduled rule needs a workspace: it runs there at each time.",
    "where.none": "None: it waits for my go-ahead",
    "where.pick": "Pick a workspace",
    "where.loading": "Loading the workspaces",
    "where.unavailable": "Its folder cannot be found",
    "where.missing": "Workspace not found",
    "where.missingReason": "This workspace is no longer in Daive",
    "where.failed": "I could not read my workspaces.",

    "summary.title": "What will happen",
    "summary.when": "When",
    "summary.noEvents": "Nothing yet: I pick at least one event.",
    "summary.quoted": (p: { label: string }) => `“${p.label}”`,
    "summary.events": (p: { events: string }) => `At each event ${p.events}.`,
    "summary.conditions": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "One condition filters it.",
        other: `${p.count} conditions filter it.`,
      }),
    "summary.launch": "It launches",
    "summary.noAction": "Nothing yet: I pick an action.",
    "summary.action": (p: { action: string }) => `“${p.action}”, on what the event happened to.`,
    "summary.fixed": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "With 1 input fixed here.",
        other: `With ${p.count} inputs fixed here.`,
      }),
    "summary.untargeted": (p: { workspace: string }) =>
      `For an event on no target, outside a run, it runs in “${p.workspace}”.`,
    "summary.untargetedWaits":
      "For an event on no target, outside a run, it waits for my go-ahead: no workspace is picked.",
    "summary.schedule": (p: { when: string }) => `${p.when}.`,
    "summary.scheduleAction": (p: { action: string }) => `“${p.action}”, in its workspace.`,
    "summary.scheduleWhere": (p: { workspace: string }) => `It runs in “${p.workspace}”.`,
    "summary.scheduleNowhere": "No workspace is picked yet.",
    "summary.how": "How",
    "summary.ask": "Each launch waits for my go-ahead.",
    "summary.alone": "Alone, within the limits of Settings › Automations.",
    "summary.shadow": "A dry run: it starts by itself and holds its writes until I go live.",
    "summary.disabled": "It is disabled: it fires on nothing.",

    "issue.name": "I give it a name.",
    "issue.events": "I pick at least one event.",
    "issue.scheduleWorkspace": "A scheduled rule needs a workspace.",
    "issue.unknownEvent": "One of its events is not known to Daive, or its plugin is not listed.",
    "issue.emptyValue": (p: { field: string }) => `The condition on “${p.field}” needs a value.`,
    "issue.conditionGone": (p: { field: string }) =>
      `One of its events has no field “${p.field}” any more: its condition never holds.`,
    "issue.inputFromGone": (p: { input: string; field: string }) =>
      `“${p.input}” takes the field “${p.field}”, which its events do not all have, or not as it needs it.`,
    "issue.perDay": (p: { min: number; max: number }) =>
      `Its cap of a day is a whole number, from ${p.min} to ${p.max}, or empty.`,
    "issue.action": "I pick the action it launches.",
    "issue.actionGone": "The action it launches is not known to Daive now.",
    "issue.inputWrong": (p: { input: string }) =>
      `“${p.input}” has a value to fix: a field in it is missing or wrong.`,
    "issue.elsewhere": (p: { workspaces: string }) =>
      `The action it launches only runs in ${p.workspaces}.`,
    "issue.actionNotOffered":
      "The action it launches cannot be launched on what its events happen to.",

    "limits.title": "Automations",
    "limits.intro":
      "What holds an automation back from starting alone: beyond a limit, its launch waits in the queue, or for my go-ahead. A launch a plugin makes by itself keeps to the same limits.",
    "limits.seeAutomations": "See the automations",
    "limits.readFailed": "My limits could not be read",
    "limits.failed": "This change could not be saved.",
    "limits.pauseTitle": "Pause",
    "limits.pauseHint": "Everything at once, nothing lost.",
    "limits.paused": "Pause every automation",
    "limits.pausedHelp":
      "Nothing starts alone any more: what an automation or a plugin launches by itself waits in the queue until I resume.",
    "limits.capsTitle": "Limits",
    "limits.capsHint": "Each one holds back an automation that acts alone.",
    "limits.perRuleDay": "Starts alone per day, per automation",
    "limits.perRuleDayHelp": "Beyond, its launches wait for my go-ahead until the next day.",
    "limits.atOnce": "Places of the queue for what starts alone",
    "limits.atOnceHelp":
      "Beyond, what starts alone waits in the queue for a place: twenty failed pipelines do not start twenty runs, and a place stays mine.",
    "limits.perRun": "Starts alone for one run",
    "limits.perRunHelp":
      "Beyond, an automation no longer starts on what happens to that run or its steps.",
    "limits.depth": "Automations in a row",
    "limits.depthHelp":
      "An automation that starts on what another launched, and so on: beyond, the chain stops.",
    "limits.quotaYieldAt": "Leave room for my work above",
    "limits.quotaYieldAtHelp":
      "Past this share of Claude's session or week window, what starts alone waits for it to reset, and what I launch myself goes on. 100 never waits.",
    "limits.starts": "starts",
    "limits.runs": "runs",
    "limits.inARow": "in a row",
    "limits.percent": "%",
    "limits.invalid": (p: { min: number; max: number }) =>
      `A whole number, from ${p.min} to ${p.max}.`,
  },
})
