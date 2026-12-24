# Browser

A web page Claude reads, clicks and types in, shown beside the conversation as it happens.

## What Claude can do

In any session, with the tools `browser_…`:

| Tool | What it does |
|---|---|
| `open` | Opens an `http` or `https` address and reads the page |
| `snapshot`, `screenshot`, `log` | Reads the page as text, takes its picture, reads its console and failed requests |
| `wait`, `scroll`, `go` | Waits, scrolls, goes back, forward or reloads |
| `click`, `fill`, `choose`, `press`, `dialog` | Acts on the page |

A page that is not on my machine is read as text written by others: the session is marked so.

## Install it

`daive new` takes care of it. In a project I already have, pnpm first wants an answer about the install script of agent-browser, which only fetches a program pnpm installs anyway. In the project's `pnpm-workspace.yaml`:

```yaml
allowBuilds:
  agent-browser: false
```

Then `pnpm add @daive/plugin-browser`, and its name in `daive.config.ts`.

## The panel

`⌥B` opens it beside the conversation, `⌥⇧B` closes it; the browser goes on. The bar has the address (one I type opens without a card), where the page is (`Local`, `Trusted` or `Outside`), stop, full page. **As text** shows what Claude reads, word for word: it is also what a screen reader can read, since the picture cannot be read.

While a card asks me about an element, the page dims but for that element. A closed panel is opened from the card with **Show it**.

## Taking the page over

**Take over** (or `T`, outside the page) gives me the page once Claude's gesture in flight is done. My mouse and keyboard go to it; `⌥B` leaves it. Claude's calls wait, and so do its readings. **Give it back** ends it. If no panel shows the session for 30 seconds, the page goes back by itself.

Claude then learns that I acted on the page, never what I did nor typed. It reads the page as it is: a value I left in a field that is not a password field is part of that text. A password field reads as dots.

A box of the page (`alert`, `confirm`, `prompt`) blocks it until it is answered: by Claude with `dialog`, or by me while I have the page.

## Limits

- **It is not my browser.** It has its own profile: none of my tabs, cookies or accounts.
- **Local is not a promise.** A server on `localhost` can send anything anywhere.
- **It is not a sandbox.** While a browser is open, any program of my account can drive it, through its socket in `/tmp` and its picture port, which has no token. What I type by taking over is not sent to the other programs watching that port; what Claude types with `fill` is.
- Claude may not run scripts in the page, download nor upload: the program is told to refuse it.
- One tab. Four browsers at once. One closes after 30 minutes without use.
- Without a Chrome on this machine, the page does not open and the panel says why.
- Tried on macOS only.
