<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg">
    <img src="brand/logo.svg" alt="Mane" height="72">
  </picture>
</p>

<h3 align="center">Debug an AI agent the way you debug code</h3>

<p align="center">
  Click a line the agent wrote. See everything the model had in front of it.<br>
  Change it, and start again from there.
</p>

<p align="center">
  <a href="https://github.com/ira-francesco/mane/releases/latest"><img src="https://img.shields.io/github/v/release/ira-francesco/mane?style=flat&color=2457D6" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-4B5160?style=flat" alt="Runs on Windows, macOS and Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4B5160?style=flat" alt="License: MIT"></a>
</p>

<p align="center">
  <a href="https://github.com/ira-francesco/mane/releases/latest"><b>Download</b></a> &nbsp;·&nbsp;
  <a href="#install"><b>Install</b></a> &nbsp;·&nbsp;
  <a href="#run-from-source"><b>Run from source</b></a> &nbsp;·&nbsp;
  <a href="#limits"><b>Limits</b></a>
</p>

<p align="center">
  <img src="docs/media/mane.gif" width="960" alt="A wrong line is clicked, the file that misled the model is switched off, and a second branch comes out right">
</p>

<p align="center">
  <sub>The session you find in the app: an invented project, real answers of the model from a single attempt.</sub>
</p>

## Why

When a coding agent gets something wrong, you usually reword the prompt and hope. You cannot tell which file or instruction led it astray.

Above, the agent is asked for a service that loads an invoice. It reads an old service in the project, copies its habits, and hides every error behind `return null`. Mane takes you from that line back to the old service, and lets you try again without it.

## Features

<table>
<tr>
<td width="42%" valign="middle">

### From a line to its context

Click a line to open the step that wrote it, with every message, file and search result sent to the model. The raw request is one click away.

</td>
<td width="58%"><img src="docs/media/trace.png" alt="The line return null, linked to the items the model had in front of it"></td>
</tr>
<tr>
<td width="42%" valign="middle">

### Change it and restart

Switch off a file or edit a message, then restart from that step. The files go back to how they were at that moment.

</td>
<td width="58%"><img src="docs/media/switch-off.png" alt="The old service switched off, and the button to restart from here"></td>
</tr>
<tr>
<td width="42%" valign="middle">

### Compare the branches

Restarting opens a new branch and leaves the first one as it was. Put them side by side and see what changed.

</td>
<td width="58%"><img src="docs/media/compare.png" alt="Two branches side by side: one throws the error, the other returns null"></td>
</tr>
<tr>
<td width="42%" valign="middle">

### Decide what reaches your files

The agent works on a copy. Accept or reject each block: only what you accept is written to your project.

</td>
<td width="58%"><img src="docs/media/accept.png" alt="The right version of the file, with the buttons to accept or reject it"></td>
</tr>
</table>

## Try it without a key

Open Mane and choose **Try a recorded session** on the first screen. You follow the example above yourself: no API key, nothing sent, nothing written to your files.

## Install

1. Install [Git](https://git-scm.com/downloads). Mane uses it to save the state of the files at every step.
2. Download the installer from the [latest release](https://github.com/ira-francesco/mane/releases/latest) and open it as shown below.
3. To work on your own projects, add an [Anthropic API key](https://platform.claude.com/). You pay Anthropic for what the agent uses.

> [!IMPORTANT]
> The app is not signed by a registered developer, so your system will warn you. Continue only if you downloaded it from this repository, or [run it from source](#run-from-source).

| System               | File   | The first time                                                                                                                                                                                                                                               |
| -------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Windows, x64         | `.exe` | In the "Windows protected your PC" window choose **More info**, then **Run anyway**                                                                                                                                                                          |
| macOS, Apple Silicon | `.dmg` | Drag Mane to Applications and open it. When macOS blocks it, go to **System Settings > Privacy & Security** and choose **Open Anyway** ([Apple's guide](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unidentified-developer-mh40616/mac)) |
| Debian, Ubuntu, x64  | `.deb` | In the folder of the download run `sudo apt install ./Mane-*.deb`                                                                                                                                                                                            |

### Run from source

You need Git and [Node.js](https://nodejs.org/) 24.15 or later.

```sh
git clone https://github.com/ira-francesco/mane.git
cd mane
npm ci
npm start
```

`npm start` builds the app every time; the first time it also downloads Electron, so give it a few minutes.

## Your code and your key

- **Sent to Anthropic:** your messages and what the agent reads. There is no other server and no tracking.
- **Left out of the copy:** `.git`, `node_modules`, whatever `.gitignore` lists, files over 1 MB and common secret files (`.env*`, `*.pem`, `*.key`, `id_rsa*`, `.npmrc`). A secret written in any other file is not recognised.
- **The agent** can read, search and edit files in the copy. It has no terminal and no network access.
- **The key** is stored encrypted by your system. On a Linux system that cannot encrypt it, Mane does not save it and asks again at every start.
- **Copies and history** stay on your computer: in `%APPDATA%\Mane` on Windows, `~/Library/Application Support/Mane` on macOS, `~/.config/Mane` on Linux.

## Limits

This is a first version.

- **It does not tell you which item caused a mistake.** It shows what the model had in front of it and lets you test your own guess. The strands between a line and its context show how long each text is, not how much it mattered.
- A model can answer differently each time: one restart that comes out right is a clue, not a proof.
- It uses one model, Claude Haiku 5.5, and one agent.
- There are no terminal, extensions, MCP servers or autocomplete.
- In the editor you can change the files that are there, but not create, rename or delete them.
- Opening a folder starts a new session: earlier ones cannot be reopened yet, and their copies are not deleted.

<details>
<summary><b>Is the cause really in the context? A small experiment</b></summary>

<br>

Before building the app I tried five invented cases, each with a file or instruction planted to cause a known mistake. I sent every request five times: as it was, without the planted item, and without a harmless one. The numbers say how often the mistake appeared.

| Mistake                              | Everything | Without the planted item | Without a harmless item |
| ------------------------------------ | :--------: | :----------------------: | :---------------------: |
| Old state library instead of Signals |    5/5     |           0/5            |           0/5           |
| Amount cut to whole euros            |    5/5     |           0/5            |           5/5           |
| Call to a retired endpoint           |    5/5     |           0/5            |           5/5           |
| Error hidden behind `null`           |    5/5     |           0/5            |           5/5           |
| Admin given to users without a role  |    5/5     |           0/5            |           5/5           |

In the first case the harmless item mattered too, so I count four cases out of five. They are few and made up by me: enough to go on, not to conclude. Showing this comparison inside the app is the next step.

</details>

## Development

TypeScript, Electron, Angular and Monaco. The agent is a small loop of its own, in a package that depends on neither Electron nor Angular.

```sh
npm run dev      # the app, reloading as you edit
npm run check    # formatting, lint, types and tests; no network, no costs
npm run package  # the installer for your system, in release/
```

The design notes are in Italian: [architecture](docs/architettura.md), [product](docs/prodotto.md) and the [diary of decisions](docs/diario.md).

## Inspirations

Going back to an earlier point, or from a line to its origin, is not new. What Mane tries to add is the whole path, from the line to the comparison.

- [AgentStepper](https://arxiv.org/html/2602.06593v1): editable context and changes for each step
- [Rewind](https://github.com/risjai/rewind): branches and restarting with the files restored
- [agent-replay](https://github.com/krishddd/Trajectory_Causal_Attribution): repeating a run to find a cause
- [AgentTM](https://github.com/Jyotishmoy12/AgentTM): the state of the files before and after
- [pi](https://www.mariozechner.at/posts/2025-11-30-pi-coding-agent/): a small core with a context you can observe
- [git-ai](https://github.com/git-ai-project/git-ai): from a line to the AI session that wrote it
- The checkpoints of Claude Code and Cursor

## License

[MIT](LICENSE). The font [Schibsted Grotesk](apps/ui/src/fonts/OFL.txt) (OFL) and the file icons of [Seti UI](apps/ui/src/file-icons/LICENSE.txt) (MIT) keep their own licenses.
