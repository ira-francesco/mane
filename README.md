<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg">
  <img src="brand/logo.svg" alt="Mane" height="56">
</picture>

**An editor where you can debug an AI agent the way you debug code.** Click a line the agent wrote, see everything the model had in front of it at that moment, change it, and start again from there.

![A recorded session: a wrong line is clicked, the file that misled the model is switched off, and a second branch comes out right](docs/media/mane.gif)

_A recording of the app: an invented project, real answers of the model from a single attempt. You can follow it yourself, [without an API key](#try-it-without-a-key)._

## The problem

When a coding agent gets something wrong, you usually reword the prompt and hope. You cannot tell which file or instruction led it astray.

In the recording, the agent is asked for a service that loads an invoice. It reads an old service in the project, copies its habits, and hides every error behind `return null`. With Mane you:

1. click the `return null` line;
2. see the step that wrote it, and the exact context sent to the model for that step;
3. switch off the old service and choose **Restart from here**;
4. get a second branch, where the error is thrown;
5. compare the two branches and accept the right one.

The first branch is never changed, and your files on disk change only when you accept.

## Try it without a key

Install Mane or run it from source, then choose **Try a recorded session** on the first screen. It needs no API key, sends nothing and writes nothing to your project.

## Install

You need [Git](https://git-scm.com/downloads): Mane uses it to save the state of the files at every step. To work on your own projects you also need an [Anthropic API key](https://platform.claude.com/), and you pay Anthropic for what the agent uses.

Download the installer from the [releases page](https://github.com/ira-francesco/mane/releases):

| System                 | File   |
| ---------------------- | ------ |
| Windows, x64           | `.exe` |
| macOS, Apple Silicon   | `.dmg` |
| Debian and Ubuntu, x64 | `.deb` |

**The app is not signed by a registered developer, so your system will warn you.** Continue only if you downloaded it from the page above. If you prefer, [run it from source](#run-from-source).

- **Windows:** in the blue "Windows protected your PC" window choose **More info**, then **Run anyway**.
- **macOS:** drag Mane to Applications and open it: macOS blocks it. Within an hour go to **System Settings > Privacy & Security**, scroll to Security, and choose **Open Anyway** ([Apple's guide](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unidentified-developer-mh40616/mac)).
- **Linux:** run `sudo apt install ./` followed by the name of the file you downloaded.

## Run from source

You need Git and [Node.js](https://nodejs.org/) 24.15 or later.

```sh
git clone https://github.com/ira-francesco/mane.git
cd mane
npm ci
npm start
```

`npm start` builds the app every time; the first time it also downloads Electron, so give it a few minutes.

## Your code and your key

- Mane works on a copy of the folder you open. A change reaches the original file only when you accept it.
- What the agent reads is sent to Anthropic, together with your messages. There is no other server and no tracking.
- The agent can read, search and edit files in that copy. It has no terminal and no network access.
- `.git`, `node_modules`, whatever `.gitignore` lists, files over 1 MB and common secret files (`.env*`, `*.pem`, `*.key`, `id_rsa*`, `.npmrc`) are left out of the copy. A secret written in any other file is not recognised.
- The key is stored encrypted by your system. On a Linux system that cannot encrypt it, Mane does not save it and asks again at every start.
- Copies and history stay on your computer: in `%APPDATA%\Mane` on Windows, `~/Library/Application Support/Mane` on macOS, `~/.config/Mane` on Linux.

## Limits

This is a first version.

- **It does not tell you which item caused a mistake.** It shows what the model had in front of it and lets you test your own guess. The strands between a line and its context show how long each text is, not how much it mattered.
- A model can answer differently each time: one restart that comes out right is a clue, not a proof.
- It uses one model, Claude Haiku 5.5, and one agent.
- There are no terminal, extensions, MCP servers or autocomplete.
- In the editor you can change the files that are there, but not create, rename or delete them.
- Opening a folder starts a new session: earlier ones cannot be reopened yet, and their copies are not deleted.

Is it worth looking for the cause in the context? Before building the app I tried five invented cases, each with a file or instruction planted to cause a known mistake, and repeated every request five times. In all five the mistake appeared 5 times out of 5 with that item and never without it. In one of them it also disappeared when a harmless item was removed, so I count four cases out of five. Showing this kind of comparison inside the app is the next step.

## How it is made

TypeScript, Electron, Angular and Monaco. The agent is a small loop of its own, in a package that depends on neither Electron nor Angular. Every request is saved exactly as it was sent, and restarting never changes the steps already saved.

```sh
npm run dev      # the app, reloading as you edit
npm run check    # formatting, lint, types and tests; no network, no costs
npm run package  # the installer for your system, in release/
```

The design notes in [`docs/`](docs) are in Italian: [architecture](docs/architettura.md), [product](docs/prodotto.md) and the [diary of decisions](docs/diario.md).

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
