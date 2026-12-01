<h1 align="center">Plenum</h1>

<p align="center">
  <b>Your AI coding subscriptions, working as one team.</b><br />
  A desktop app that plans, builds, tests and cross-reviews whole projects with Claude Code, Codex, Antigravity, Copilot, Cursor and more, using the CLIs you already pay for.
</p>

<p align="center">
  <a href="https://github.com/MarcoWithoutPolo/plenum/releases/latest"><b>Download</b></a> ·
  <a href="CHANGELOG.md">What's new</a> ·
  <a href="bench/RESULTS.md">Benchmarks</a>
</p>

<p align="center">
  <a href="https://github.com/MarcoWithoutPolo/plenum/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/MarcoWithoutPolo/plenum/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="https://github.com/MarcoWithoutPolo/plenum/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/MarcoWithoutPolo/plenum?color=7c5cff" /></a>
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-555" />
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue" /></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/project-lanes-dark.png" />
  <img alt="A Plenum project with two lanes: Codex builds two tasks at once while Claude plans and reviews" src="docs/images/project-lanes-light.png" />
</picture>

## What it does

Give Plenum a folder and a goal, and press **Start**. It splits the goal into tasks. For each one, an AI builds it in its own git worktree, your tests run, and a **different** AI reviews the change. Good work lands on a separate branch; nothing reaches your branch or GitHub until you approve it.

- **Projects** run on their own for hours, build independent tasks in parallel, and carry on when an AI runs out of usage by handing its work to the next one.
- **Council:** ask every AI at once and get one merged answer that shows where they agree and where they don't.
- **Chat** with any of them, switching models mid-conversation. Attach files and images to either.
- **Ctrl+K** finds any chat, council, project, task or decision. Each chat, council and project exports as Markdown.
- **Any AI you have:** Claude Code, Codex, Antigravity, GitHub Copilot, Cursor, Grok Build, and local models through Ollama and OpenCode.

|                                                                                                                                                                                                                                                                                                                                                                             |                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/new-project-goal-dark.png" /><img alt="New project: a goal, the Balanced preset and Start" src="docs/images/new-project-goal-light.png" /></picture><br />**A folder, a goal, Start.** Your defaults decide how it runs. Questions land in your Inbox while other work goes on.                   | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/council-dark.png" /><img alt="Council: three answers and a merged answer with citations" src="docs/images/council-light.png" /></picture><br />**A council of models.** One question, every AI, one merged answer with citations.                                          |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/visual-failure-dark.png" /><img alt="A reviewer's visual issue on the screenshot it saw" src="docs/images/visual-failure-light.png" /></picture><br />**It looks at the result.** Web projects are screenshotted and checked for contrast, tap sizes and errors, on the screens they're made for. | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/usage-limit-dark.png" /><img alt="A banner saying Codex is out of usage and its work goes to Claude" src="docs/images/usage-limit-light.png" /></picture><br />**Limits are not failures.** When an AI hits its cap, its work moves to the next AI, and the app tells you. |

## How a project runs

```mermaid
flowchart LR
  G([Goal]) --> P[Plan]
  P --> B[Build<br/>in parallel]
  B --> T[Your tests]
  T -->|fail| B
  T -->|pass| R[Review by a<br/>different AI]
  R -->|changes| B
  R -->|approve| M[(plenum/integration)]
  M -->|goal met| A{{You approve}}
  A --> Y[Your branch<br/>or a pull request]
  B -. question .-> I[[Inbox]]
```

Pick how it runs in Settings → New projects, or per project:

|                | **Fast**                   | **Balanced** (default)                          | **Thorough**                  |
| -------------- | -------------------------- | ----------------------------------------------- | ----------------------------- |
| Reviews        | Tests decide               | By risk: small, safe tasks merge on their tests | Every task, by a different AI |
| Questions      | Agents decide and tell you | In your Inbox, while other work goes on         | Before it starts              |
| Parallel tasks | 3                          | 2                                               | 1                             |

Every preset keeps the same safety net: the last task is checked against the whole goal, a project without tests is always reviewed, and no AI reviews its own work. Changes to security code, secrets, migrations, dependencies or deploy settings always get a full review.

- **Made for:** each web project knows its screens and themes (read from the code, or suggested from the goal), and an **out-of-scope** list every AI sees. Checks cover only what it's made for, and nobody builds what you didn't ask for.
- **Quick task:** a short goal like "fix the footer link" is one task, with no planning.
- **A report** when it's done: what was merged, what each AI did and used, and what got in the way. After a few projects, Plenum estimates how long the next one will take.
- **Crash-safe:** close the app or lose power mid-build, and the interrupted task goes back in the queue.

## Does it beat one AI on its own?

[`bench/`](bench/) gives the same goals to each AI alone and to Plenum, and scores the results with hidden tests no agent sees. In short: Plenum passed every hidden test across the projects, where each AI alone missed some; it's slower than Claude alone, because a second AI reviews every change; and it carries on through usage limits without losing work. Details: [bench/RESULTS.md](bench/RESULTS.md).

## Get started

1. **Install** from the [latest release](https://github.com/MarcoWithoutPolo/plenum/releases/latest): `Plenum-Setup-<version>.exe` (Windows), `.dmg` (macOS), `.AppImage` or `.deb` (Linux). The installers aren't code-signed yet: on Windows choose **More info → Run anyway**; on macOS, right-click Plenum and choose **Open** the first time.
2. **Sign in to at least one AI CLI.** Plenum finds the ones you have and runs each one's own sign-in. It never asks for or stores your passwords, API keys or tokens.

   | AI                 | Install                                                                                   | Sign in                 |
   | ------------------ | ----------------------------------------------------------------------------------------- | ----------------------- |
   | Claude Code        | `npm i -g @anthropic-ai/claude-code`                                                      | `claude`, then `/login` |
   | OpenAI Codex       | `npm i -g @openai/codex`                                                                  | `codex login`           |
   | Google Antigravity | [Install guide](https://antigravity.google/docs/install/)                                 | `agy`                   |
   | GitHub Copilot     | `npm i -g @github/copilot`                                                                | `copilot login`         |
   | Cursor             | [Install guide](https://cursor.com/docs/cli/installation)                                 | `cursor-agent login`    |
   | Grok Build         | [Install guide](https://docs.x.ai/build/overview)                                         | `grok login`            |
   | Local models       | [Ollama](https://ollama.com/download), [OpenCode](https://opencode.ai/docs/cli/) to build | none                    |

   Two or more from different companies unlock councils, independent reviews and backup when one runs out.

3. **New project → a folder, a goal, Start.**

Plenum updates itself (quietly, installed on restart, never mid-build) and keeps your data in `~/.plenum`, backed up before any upgrade changes it. It can keep working with the window closed, from the system tray, and it's an MCP server too: Claude Code can ask a council or queue a task (Settings → About has the line to add it).

Something wrong? **Settings → About → Report a problem** opens a pre-filled issue. Security problems: [report privately](https://github.com/MarcoWithoutPolo/plenum/security/advisories/new).

## Safety

- **Your branch is never touched:** work happens on `plenum/integration` in separate worktrees, and merging, pushing, pull requests and new repositories wait for your approval.
- **Permissions are enforced by each CLI's own sandbox.** Planners and reviewers only read; builders edit files with no network by default.
- **Installs go through you:** an agent asks, you approve, and Plenum runs that exact command.

## From source

Requires Node.js 22.13+ and git.

```bash
git clone https://github.com/MarcoWithoutPolo/plenum.git && cd plenum
npm install
npm run desktop                  # the app, with hot reload (PLENUM_DEMO=1 for the free offline demo)
npm run check                    # lint, format, types, unit tests
npm run e2e                      # drive the real app with Playwright
npm run plenum -- project new ./my-repo --goal "..." --preset balanced   # the CLI
```

`packages/core` is the engine, `apps/desktop` the Electron app, `apps/cli` the `plenum` command. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Copyright © 2026 MarcoWithoutPolo. Free software under the [GNU Affero General Public License, version 3](LICENSE) (AGPL-3.0-only): if you distribute a changed version, or let people use one over a network, you must offer its source under the same license. "Plenum" and its logo are not covered by the license; a fork should use its own name.
