# Skills

A skill is a folder with a `SKILL.md`: instructions Claude Code loads when they are useful, or when I type `/` and its name. **Skills**, in the menu, shows every skill my sessions can use, tells which ones have a problem, lets me write them, and makes one an [agent](#agent).

Daive keeps no copy of a skill: the page reads the folders Claude Code reads, and follows them as they change. A save writes the skill's own file, and nothing is written without my gesture: a save, a creation, a deletion I confirm, or what I ask Claude for in the editor.

## Where they come from {#places}

| Place | Folder | Can I edit it here? |
| --- | --- | --- |
| **Mine** | `skills/` of Claude Code's own folder (`~/.claude`) | Yes |
| **claude.ai** | `skills/synced/` of that folder | No: the next sync would overwrite my changes |
| A **workspace** | `.claude/skills/` of its main folder | Yes. The file is in the repository: I commit it myself |
| **Plugins** | The Claude Code plugins I installed for all my projects and did not turn off | No |

A folder that is a link leading out of these places is read but never written. A workspace's `SKILL.md` that is a link out of the workspace is not even read, and its row says so.

A session in a worktree runs with the skills of its workspace's main folder, not with those of its branch.

## The list {#list}

Each row shows the command, what it expects after its name, where it comes from, how it runs and when it changed. Its chevron unfolds the detail: the folder, the arguments, the tools it uses without asking, the files, and its problems.

How a skill runs:

- **Auto**: Claude loads it when its description matches, and `/name` runs it;
- **Manual**: only `/name` runs it;
- **Claude only**: Claude loads it, and it is not in the `/` menu;
- **Inactive**: neither.

**To fix** keeps the skills with a problem: a frontmatter that does not read, a name Claude Code refuses, no description, a command the skill runs that its tools do not allow. A skill of a workspace that has the name of one of mine is **hidden** by it: Claude Code takes mine.

The search reads the name, the description and the tools. The search and the filters stay in the address, so that I can come back to them or keep a link.

**Delete** removes the skill's folder and its files, once I confirm. For a folder that is a link, only the link goes. The deletion is refused when the skill changed since the page showed it.

## Write a skill {#editor}

The editor has a form for every field Claude Code knows, in five steps: **Identity** (its name, its description, who runs it), **Instructions** (with the files beside `SKILL.md`), **How it runs** (its model, its tools, the files that call for it), **Advanced** and **Review**. The line of steps at the top opens any of them at once; **Review** says in a line what each holds, and is where a new skill is created. A saved one has **Save** at every step.

It shows what will be written before I save. What it does not know in the frontmatter, comments included, stays as I wrote it. A frontmatter that does not read opens as text, with the reason.

Changing the name renames the folder. A save is refused when the file changed since I opened it: I reload it first.

**New skill** offers three ways to start:

- **Create with Claude**: I give a name and say what it should do. Claude writes the skill in the panel beside the editor, and the form follows;
- **Write it myself**: an empty form;
- **Pick a starting point**: a ready-made skill to change, such as a command I run, reference knowledge or a skill with a script.

A new skill is a **draft** from its first change: Daive keeps it apart, where Claude Code does not see it. **Create the skill** moves it, with its files, to my skills or to a workspace's. The page lists my drafts above the skills.

### With Claude {#author}

The panel beside the editor is a session of Claude Code in the skill's own folder. It is there for each skill I can edit. While Claude writes, the skill can't be renamed or deleted.

Two settings, in Settings › Plugins › Skills: the first message of **Create with Claude**, and what this session may do without asking (**Ask me** by default).

## Call one in a session {#complete}

Typing `/` in a session's message offers the skills this session can run, with what each expects after its name. The palette finds them too, and opens their editor.

## Make it an agent {#agent}

**Make it an agent** turns a skill that runs with `/` into an agent of the [Agents](../../../agents/docs/en/index.md) plugin, which this one needs. An agent is launched on a workspace with a button, by a script, a workflow, a schedule or an automation, and leaves a run.

The dialog shows the agent before anything is written:

- its first message, `/name` with an input for each argument. The inputs come from the skill's named arguments, else from its argument hint, else from `$ARGUMENTS` in its instructions;
- its model and effort, those of the skill;
- its autonomy, **Ask me**, and whether it may reach other systems, which is so when the skill runs a shell;
- **what this skill runs without asking me**: its allowed tools, and the commands its instructions run as they load. Claude Code allows them while the skill is active, whatever the agent's autonomy.

**Create the agent** writes `agents/<name>.json` in the project and opens it in Agents. It never replaces an agent: when the name is taken, the new one gets a number. When the skill changed since the dialog showed it, nothing is written and the dialog shows the agent as it would be now.

The agent runs the skill as it is on that day. Its name, inputs, model and effort were copied: changing them in the skill later does not change the agent. A skill of a workspace exists only there: launched on another workspace, its agent does not find it.

## What it does not do

- A plugin's skill folders other than `skills/`, and a plugin installed for one project only, are not listed.
- Daive does not check what a skill asks Claude to do. A workspace's skill may have been written by someone else: I read it before I run it or make it an agent.
