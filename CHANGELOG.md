# Changelog

## 1.5.0 (2026-12-01)

**Relay.** Work carries on from one AI to the next when one runs out, and an outside checker goes over the result.

- **Relay is the new default.** A relay is a conversation in a folder: say what you want done, and one AI works on it
  on its own branch (`plenum/relay-…`), with your tests after every turn. Your branch is untouched until you
  **Apply** (merge, or a pull request).
- **Handovers:** when the AI runs out of usage mid-work, the next in your order carries on from the same files, with a
  brief of everything so far: your messages, its checklist, the files changed, the steps it was cut off in, and
  "check what the last step did first". It stays with the AI that took over; when that one runs out, the work goes
  back to your first choice if it can work again (a setting).
- **The bar under the message box:** who works now and the relay order, the checker, tests, permissions. A switch you
  make is noted in the thread.
- **The outside checker:** when the work is done (or on Check now), an AI from another company sweeps the whole change
  and leaves notes: must fix, should fix, small. Tick the ones to send (must-fix are ticked), edit any, send them
  to the AI or dismiss them. Nothing is sent without you.
- **Rewind** to any step: the branch and the thread go back with it.
- **Lanes** is the pipeline as before (planner, parallel tasks, a review per task), now under **New with lanes**. A
  builder that runs out keeps its work so far, and the next builder continues it instead of starting over.
- `plenum relay new | send | check | show | list` in the terminal. Exports include a relay's thread.
- Existing projects open as before, as lanes projects.

## 1.4.0 (2026-12-01)

**Reports.** What a project did, what it used, and how long the next one should take.

- **The report:** what was merged, failed or skipped, how long the project took and how many lines changed; per AI,
  its requests (planning, building, reviewing), time and tokens; the decisions made for the project; and what got
  in the way (failed tests, review changes, visual problems, usage limits, questions). It opens by itself when a
  project finishes, and it's part of the Markdown export. It comes from the project's own log: nothing is guessed.
- **Time estimates:** once you have three finished projects, a project that's waiting shows about how long its
  remaining tasks should take, from your own history.
- **Usage → By project:** requests, time and tokens per project, for the last day or week.

## 1.3.0 (2026-12-01)

**Conversations.** Chats and councils take files, and everything you've asked is one search away.

- **Attach files and images** to a chat or a council question: the paperclip, drag and drop, or paste. Text and
  code go into the prompt; images go to the AIs that can see them (through their CLI's own image option), and an AI
  that can't is told an image was attached. Files stay in Plenum's data folder; Plenum uploads nothing itself.
- **Ctrl+K:** jump to any screen or recent conversation, and search every chat, council, project, task and
  decision by its words (Ctrl+F opens it too).
- **Export as Markdown:** a chat, a council, or a whole project (its goal, what it's made for, decisions and
  tasks).
- **Agreement:** under a council's merged answer, the points the AIs agreed on and the ones they didn't.
- **Ask one member again:** re-run a single AI's answer in a council, and the merged answer is redone with it.

## 1.2.0 (2026-12-01)

**Made for.** Each web project knows what it's built for, and what's out of scope.

- **Made for:** the screens (computer, tablet, phone) and themes (light, dark) a web project is for. Plenum reads
  them from the code (a viewport tag means phones, dark styles mean dark; pages without a viewport tag are
  computer-only), or the planner suggests them from the goal; otherwise computer and phone, light. Change them in
  the project's settings; adding one offers its task ("Add a dark mode", "Make it work on phones").
- **Screenshots and checks follow it:** only the targeted sizes (tablet added) and themes are shot and checked,
  and tap sizes only on phones and tablets. An office dashboard is never checked on a phone.
- **A logic-only change takes no screenshots:** when a task changed no markup, styles, components, templates or
  assets, the screenshots are skipped.
- **Out of scope:** a short list ("No login", "English only") every AI sees; reviewers never ask for anything on it.
- **Start like your last project:** copies its targets, out-of-scope list, design direction and decisions.
- A shorter README.

## 1.1.0 (2026-12-01)

**Simpler.** A new project is a folder, a goal and **Start**.

- **Settings → New projects:** your defaults for every new project, set once: a preset, the team (the best AI for
  each job, or your own order), permissions, the projects folder, and whether to suggest Quick task. A project copies
  them when it's made, so changing them never touches a project that already exists.
- **Three presets** instead of a dozen settings: **Fast** (tests decide, agents decide and tell you, three tasks at
  once), **Balanced** (reviews by risk, questions in the Inbox, two at once) and **Thorough** (every task reviewed,
  questions before it starts, one at a time). Customize changes any of it for one project.
- **Review by risk** (Balanced): when a task's tests pass, a small change with nothing sensitive merges on its
  tests, a medium one gets a light review, and a risky one a full review. Security and payment code, secrets,
  migrations, dependencies, CI and deploy settings, big changes and tasks the planner rated high are always risky.
  The log says which it was and why.
- **Start at once:** Fast and Balanced projects start immediately. The planner's first look happens inside the run:
  its draft tasks are queued, its questions go to the Inbox, and only the tasks that need an answer wait for it.
  With "Decide and tell me" the recommended answers are taken and noted as assumptions. Thorough keeps the questions
  step before Start. If you leave "done when" empty, the planner drafts it.
- **Quick task:** a short goal that reads like one change ("fix the footer link") is one task, with no planning.
  If it turns out bigger, **Make it a full project** hands it to the planner.
- The project page says how a project runs (its preset, or Custom), and project settings start with the preset.
- `plenum project new` takes `--preset` and `--quick`, and otherwise uses your defaults.
- Projects made before 1.1 open unchanged, shown as Custom.

## 1.0.1

The first update: making sure updates work, plus fixes found in the first days of 1.0.

- **Your data from before the rename is back.** 1.0.0 kept your `~/.conclave` folder but opened a new, empty
  database in it, so earlier chats and projects seemed gone. Nothing was lost: 1.0.1 opens the old one.
- **Previews of JavaScript projects work.** Plenum's own copies of a project never had its packages, so a Vite or
  Next dev server couldn't start: no preview, no screenshots, and tests that need packages failed. Once you allow a
  project's preview, Plenum installs its packages there (`npm ci`, or the project's package manager) and every task
  uses them.
- **The preview asks early.** A web project whose preview you haven't allowed now asks on its page as soon as it has
  a dev command, instead of after everything is built.
- **Report a problem:** Settings → About saves the logs (keys and tokens removed) and opens a new GitHub issue with
  your Plenum version and system filled in. Nothing else goes in the link, and the log stays on your computer until
  you attach it yourself.
- **Windows: nothing left running.** A server an AI started in the background and forgot to stop used to keep
  running after its step (a known limit in 1.0). AI runs and test commands now run in a Windows job object, so
  whatever they start ends with them.
- **Long runs use less memory:** each step used to leave a little behind for as long as its project ran.
- Issue templates for bug reports, feature ideas and "an AI CLI changed".

The "Fast" and "Thorough" team presets promised for 1.0.1 are part of 1.1 instead, together with a third, "Balanced",
and a much shorter New project dialog.

## 1.0.0 (2026-11-08)

The first public release. Plenum runs the AI coding CLIs you already use and are signed in to (Claude Code, Codex,
Gemini/Antigravity, Copilot, Cursor and more) as one team: chat with any of them, ask several at once as a council,
or hand a project to the brain, which plans, builds, tests, reviews and merges on its own branch until the goal is met.
Plenum never asks for or stores your passwords or API keys; each CLI signs in with its own login.

Plenum was built under the working name Conclave. If you ran a preview, your projects and settings in
`~/.conclave` are picked up as they are; uninstall the old "Conclave" app by hand.

**New in 1.0**

- **First run:** finds the AIs installed on your computer, signs you in through each one's own CLI, and suggests a
  team.
- **A measured default team:** Claude plans and reviews, Codex builds, picked by benchmark runs rather than guesses
  (`bench/RESULTS.md`).
- **Review effort:** keep full reviews, use lighter reviewers, or **Tests only**, where a task whose tests pass merges
  without a review (the last task is still checked against the goal).
- **Accounts:** one card per AI with its default model and effort, and which AI new chats start with.
- **Council:** skip an AI that's taking too long and merge now, without losing the other answers.
- **Background mode and tray:** projects keep running with the window closed.
- **MCP server:** Claude Code or any MCP client can ask a council or hand a project a task.
- **Appearance and accessibility:** text size, high contrast, reduced motion, focus outlines, screen-reader
  announcements and keyboard shortcuts.
- **Shared plans:** Cursor and Grok are treated as one plan when they share a subscription.
- **Upgrades keep your data:** a backup before every database change, tested from every earlier version; Export logs
  for bug reports.
- **Installers** for Windows, macOS and Linux, with updates from this repository's releases.

**Reliability**

- Every P0 and P1 bug found while testing 1.0 is fixed with a test.
- A 24-hour soak: 11,250 tasks with simulated crashes, usage limits and slow answers, and the engine killed outright
  every 2 hours. Every restart recovered. The one task it lost and the leftover folders it found are fixed, and a
  confirmation soak passed 960 of 960 tasks across 11 kills.
- A run can no longer hang on a server an AI forgot to stop, and a scratch file in the system temp folder no longer
  stops a good build.

**Known limits**

- The installers aren't code-signed, so Windows and macOS warn on first run.
- Tested hands-on on Windows; the macOS and Linux builds come from the same code but haven't had the same run.
- Cursor builds at permission levels 1, 2 and 5 only.
- On Windows, a server an AI started and forgot to stop can outlive its run.

**Not yet:** "Fast" and "Thorough" team presets (1.0.1), code signing, a mobile or web client.
