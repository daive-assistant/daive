# Domains hold the contracts, connectors feed them

GitLab and GitHub are two plugins today, each with its own merge requests, events, filters, views and pages. So an agent, a rule or a workflow names one forge, and each new tool is written whole. We turn this around: a domain plugin (Issues, Merge Requests, Knowledge) holds the contract and the pages, and a connector implements contracts for one tool. One connector may feed several contracts, and several connectors feed one contract at the same time.

## Considered options

- **One plugin per tool**, as today. Nothing to agree on between tools, but every page and every rule is written once per tool.
- **Only what all tools share.** Simple contracts, but the cycles of Linear or the approval rules of GitLab are lost.
- **Every feature of every tool, as an option of the contract.** Nothing is lost, but the contract knows every tool and changes with each.

What a tool has on its own is an extra, beside the contract.

## Consequences

- A contract may be fed by nobody: a note of mine is an issue that only Daive holds.
- A new issue is created where the project says, unless a step names another tool.
- Any plugin may bring a contract. Daive knows none by name, as it knows no feature.
- A connector brings no agent, script nor workflow. Those that Agents writes today for GitLab and GitHub go away.
- Knowledge is written again without a graph database. What links a PRD to its issues and their merge requests is read from the tools.
- Scripts, agents, workflows, templates, pages, skills, stores and MCP tools are no longer plugins: a domain plugin is made of them, so they belong to the core.
- The names of targets and events change (`gitlab.merge_request`), and with them every file that names one.

## What the prototype showed

A throwaway contract for merge requests, fed by the GitLab and GitHub plugins as they read today, gave the stages, the blocks and the events from one set of rules. On every read of both sandboxes, and on every combination of states tried, it said what each plugin says now, but for the blocks of GitLab below.

- The connector says what is missing before a merge, and the domain derives the rest. Only the tool knows the rules of its branches.
- "Not to be reviewed yet" is a word of the contract. GitHub fills it with its drafts, GitLab with the label of the team.
- Changes requested by a reviewer hold a merge request back on GitLab too. The plugin reads them today and makes nothing of them.
- Unresolved threads hold it back whatever its stage, on GitLab as on GitHub.
- Creating and merging are actions of the contract that no plugin has today. So is the stack, which is read from the branches: one that targets the branch of another.
- Merging acts on the lowest merge request of a stack only. GitHub can merge those below at once, GitLab goes one by one, so this is what both do alike.
- Running one job by hand, the approval rules and the issues a merge closes stay extras.

Not proven: the actions, which were compared on paper, and the replies and pushes, which are read from the discussions.
