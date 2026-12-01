<div align="center">

<img src="./assets/logo.svg" alt="Antigravity Quiz Logo" width="80" height="80" />

# Antigravity Quiz

**A modular, surface-adaptive MCP App quiz engine & study studio for Antigravity.**  
Stop regenerating throwaway HTML widgets — supply structured quiz JSON once and play anywhere: inline in chat, in the side pane, or in a full-page studio tab.

[![Version](https://img.shields.io/badge/version-0.3.0-2563EB?style=flat-square)](./CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-10B981?style=flat-square)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![MCP Apps](https://img.shields.io/badge/MCP%20Apps-SEP--1865-0F172A?style=flat-square)](https://github.com/modelcontextprotocol/ext-apps)
[![Zero External CDN](https://img.shields.io/badge/runtime-self--contained-64748B?style=flat-square)](#privacy--security)

[Features](#features) · [Quick Start](#quick-start) · [Architecture](#architecture) · [Shortcuts](#keyboard-shortcuts) · [Schema & Tools](#schema--tool-reference) · [Contributing](#contributing)

</div>

---

## Why Antigravity Quiz?

When practicing concepts with an AI assistant, regenerating single-use HTML files for every quiz wastes tokens, breaks theme consistency, and loses your score history the moment the chat scrolls past. **Antigravity Quiz** turns quizzes into a first-class, persistent MCP App plugin.

| Capability | Ad-hoc HTML Artifacts | Antigravity Quiz (`agy-quiz`) |
| --- | --- | --- |
| **Token & Generation Cost** | Rewrites 400+ lines of HTML/CSS/JS every time | Sends **only structured quiz JSON** |
| **Display Surfaces** | Fixed single embed or static file | Adapts seamlessly to **Inline Chat**, **Side Pane**, and **Wide Studio** |
| **Persistence & Analytics** | Lost on reload | Local JSON store (`${PLUGIN_DATA}`) with topic mastery & history |
| **Study Workflows** | Basic MCQ only | `mcq`, `true_false`, `multi_select`, Exam timer, Flags & **Retry Missed** |
| **AI Coaching Loop** | Manual copy-paste | One-click **"Ask AI"** & **"Discuss Mistakes in Chat"** |
| **Theme & Localization** | Often hardcoded colors | Host-synced **Light / Dark** themes + **EN / ID** toggle |

---

## Features

- **Minimalist Editorial UI** — High-contrast monochrome surfaces, `1px` hairlines, Cobalt accents, `tabular-nums` telemetry, visible keyboard focus rings, and `prefers-reduced-motion` support.
- **3 Question Types** — Single-choice (`mcq`), True/False (`true_false`), and Multi-select (`multi_select`) with canonical option-shuffling support.
- **Practice & Exam Modes** — Switch between instant-feedback **Practice** (with streaks, hints, and per-question explanations) and timed **Exam** (free navigation, question flagging, and end-of-session grading).
- **Syntax-Highlighted Code Snippets** — Safe DOM-based tokenizer supporting JavaScript, TypeScript, Python, Java, SQL, Bash, and more — complete with line numbers, one-click Copy, and inline `` `code` `` pills.
- **Spaces / Collections & Scoped Analytics** — Organize quizzes into separate custom Spaces (e.g., *Exam Prep*, *Daily Study*, *Interview*) with isolated KPIs, topic mastery rankings, and session history per Space.
- **Topic Mastery & Remedial Drills** — Tracks per-topic accuracy across runs, ranks weakest topics first, and lets you launch a **Retry Missed** session targeting only wrong or skipped questions.
- **Bilingual UI + Language-Adaptive Content** — Ships with an English default UI, host locale auto-detection, and a live **`EN / ID`** toggle, while AI-generated questions automatically match your conversation language.
- **Built-in Quiz Builder** — Create new quizzes via a structured **Form Builder** or **JSON Importer** directly inside Quiz Studio.

---

## Adaptive Surfaces

One self-contained HTML bundle (`dist/app.html`) adapts automatically to wherever it is opened:

| Surface | Trigger | Layout & Behavior |
| --- | --- | --- |
| **Inline Chat** | `quiz_present` | Transparent, flush container inside the chat stream with auto-height resizing, segmented progress bar, and compact library popover. |
| **Side Pane** (`< 900px`) | `open_quiz_studio` or `+` menu | Sticky top segmented navigation (`Play` / `Library` / `Stats` / `+ New`) with collapsible Question Map drawer. |
| **Wide Studio** (`>= 900px`) | Full-tab / Sidebar / Expand | 3-column workspace: **Left Quiz Library** + **Centered Stage** + **Right Question Map & Live Telemetry Rail** (`>= 1140px`). |

---

## Architecture

```mermaid
flowchart LR
    User["User (Chat / Sidebar / + Menu)"] --> Agent["Antigravity Agent (SKILL.md + AGENTS.md)"]
    Agent -->|"quiz_present (JSON)"| Server["agy-quiz_quiz MCP Server (dist/server.mjs)"]
    Agent -->|"open_quiz_studio ({})"| Server
    Agent -->|"quiz_list / quiz_get_review"| Server
    Server -->|"ui://quiz/app.html (Inline)"| InlineUI["Inline Chat Quiz Player"]
    Server -->|"ui://quiz/app.html (Aux / Global)"| StudioUI["Full-Tab / Side-Pane Quiz Studio"]
    InlineUI <-->|"quiz_app_* (App-only RPC)"| Store["Atomic Local Store (${PLUGIN_DATA}/store.json)"]
    StudioUI <-->|"quiz_app_* (App-only RPC)"| Store
    InlineUI -.->|"sendMessage (Ask AI)"| User
```

---

## Quick Start

### Option 1: 1-Prompt AI Install (Fastest)

Clone or point Antigravity directly at this repository with the following prompt:

> *"Clone this `agy-quiz` repository locally, run `npm install && npm run build && npm test && npm run install:plugin`, and refresh the `agy-quiz_quiz` MCP server."*

### Option 2: CLI Install

Requires **Node.js 20+** and **npm**.

```bash
git clone https://github.com/<your-username>/agy-quiz.git
cd agy-quiz
npm install
npm run build
npm test
npm run install:plugin
```

`npm run install:plugin` copies the self-contained plugin manifest, skill, rule, and compiled `dist/` bundle into:

```text
~/.gemini/config/plugins/agy-quiz/
```

Because `mcp_config.json` uses `${PLUGIN_ROOT}` and `${PLUGIN_DATA}`, the installed plugin is **100% portable across Windows, macOS, and Linux** with zero hardcoded paths.

> [!TIP]
> Newly installed plugin tools and skills become active on the **next chat turn** (or immediately after refreshing MCP servers in Antigravity). You can also launch **Quiz Studio** anytime from the `+` pane menu or the left sidebar.

---

## Example Prompts

- **English (Inline Chat)**:
  > *"Test me with a 6-question interactive quiz on TypeScript generics and utility types."*
- **English (Exam Simulation in New Tab)**:
  > *"Open Quiz Studio in a new tab with a 10-minute SQL joins & indexing exam."*
- **Indonesian (Auto-matches Prompt Language)**:
  > *"Buatkan kuis interaktif 5 soal di chat tentang normalisasi database dan indeks SQL."*
- **Mistake Coaching**:
  > *"Check my latest quiz mistakes and build a short remedial drill on my weakest topic."*

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `A` – `F` or `1` – `6` | Select answer option |
| `Enter` | Check Multi-Select answer or advance to next question |
| `←` / `→` | Navigate to previous / next question |
| `H` | Toggle question hint |
| `F` | Flag / unflag current question for review |

---

## Schema & Tool Reference

<details>
<summary><strong>Quiz JSON Schema Example (<code>mcq</code>, <code>true_false</code>, <code>multi_select</code>)</strong></summary>

```json
{
  "title": "Modern JavaScript Essentials",
  "subject": "JavaScript",
  "difficulty": "medium",
  "mode": "practice",
  "timeLimitSec": 0,
  "shuffleQuestions": false,
  "shuffleOptions": true,
  "questions": [
    {
      "type": "mcq",
      "topic": "Immutability",
      "question": "Which method returns a new sorted array without mutating the original?",
      "code": "const nums = [3, 1, 2];\nconst out = nums.toSorted();",
      "language": "javascript",
      "options": ["`sort()`", "`splice()`", "`toSorted()`", "`reverse()`"],
      "answer": 2,
      "hint": "Look for the ES2023 non-mutating counterpart.",
      "explanation": "`toSorted()` returns a new shallow copy sorted in place, leaving `nums` untouched."
    },
    {
      "type": "true_false",
      "topic": "Event Loop",
      "question": "Microtasks such as `Promise.then` callbacks run before the next macrotask.",
      "answer": true,
      "explanation": "The microtask queue is drained completely after the call stack clears and before the next macrotask."
    },
    {
      "type": "multi_select",
      "topic": "Falsy Values",
      "question": "Which values are falsy in JavaScript?",
      "options": ["`0`", "`\"\"`", "`[]`", "`null`"],
      "answer": [0, 1, 3],
      "explanation": "`0`, `\"\"`, and `null` are falsy; empty arrays `[]` are objects and evaluate as truthy."
    }
  ]
}
```

</details>

<details>
<summary><strong>MCP Tools Exposed by <code>agy-quiz_quiz</code></strong></summary>

| Tool | Visibility | Surface | Description |
| --- | --- | --- | --- |
| `quiz_present` | Model | Inline Chat | Create/open a quiz directly inside the conversation. |
| `open_quiz_studio` | Model | Side Pane / Global Tab | Open Quiz Studio (`play`, `library`, `stats`, `create`) or launch timed exams. |
| `quiz_list` | Model | — | List saved quizzes, spaces, best/last scores, and weak topics (filterable by `space` / `subject`). |
| `quiz_spaces` | Model | — | List quiz spaces or create a new space (`action: "list" \| "create"`). |
| `quiz_get_review` | Model | — | Return missed and flagged questions from the latest attempt for AI coaching. |
| `quiz_app_bootstrap` | App-only | Iframe UI | Fetch active quiz, attempt, spaces, library, and scoped mastery stats. |
| `quiz_app_select` | App-only | Iframe UI | Switch quizzes or launch fresh, shuffled, or remedial wrong-only attempts. |
| `quiz_app_save_attempt` | App-only | Iframe UI | Persist answers, flags, hints, and completion state atomically. |
| `quiz_app_create_quiz` | App-only | Iframe UI | Save a quiz built via the Studio Form Builder or JSON Importer. |
| `quiz_app_delete_quiz` | App-only | Iframe UI | Delete a quiz and its attempts from the library. |
| `quiz_app_create_space` / `update_space` / `delete_space` / `move_quiz` | App-only | Iframe UI | Create, rename/recolor, and delete custom spaces, or move quizzes between spaces. |

</details>

<details>
<summary><strong>Repository Structure</strong></summary>

```text
agy-quiz/
├── .github/                 # Issue & Pull Request templates
├── assets/logo.svg          # Vector plugin emblem
├── rules/AGENTS.md          # Always-on routing rule for Antigravity
├── skills/agy-quiz/SKILL.md # Agent instructions & authoring schema
├── shared/quiz-schema.mjs   # Isomorphic validation, shuffling & grading engine
├── server/
│   ├── atomic-fs.mjs        # Atomic JSON file reads & writes
│   ├── store.mjs            # Quiz library, attempts & topic mastery analytics
│   └── index.mjs            # MCP App server (tools + ui://quiz/app.html resource)
├── ui/src/
│   ├── i18n.js              # EN / ID dictionary & host locale detection
│   ├── icons.js             # Zero-dependency inline SVG icons
│   ├── syntax.js            # Safe DOM inline backtick & multi-language highlighter
│   ├── styles.css           # Minimalist Editorial Light & Dark design system
│   └── app.js               # MCP Apps SDK client & adaptive views
├── scripts/
│   ├── build-ui.mjs         # Bundles single-file HTML into dist/app.html
│   ├── build-server.mjs     # Bundles portable Node server into dist/server.mjs
│   └── install-plugin.mjs   # Installs self-contained bundle to ~/.gemini/config/plugins/agy-quiz
├── tests/
│   ├── store.test.mjs       # Schema, empty-state, analytics & remedial unit tests
│   └── server.test.mjs      # In-memory & stdio bundle MCP integration tests
├── mcp_config.json          # Portable MCP config (${PLUGIN_ROOT} / ${PLUGIN_DATA})
├── plugin.json              # Antigravity plugin manifest
├── CHANGELOG.md             # Release history
├── CONTRIBUTING.md          # Contributor setup & engineering standards
├── SECURITY.md              # Privacy & vulnerability reporting policy
└── LICENSE                  # MIT License
```

</details>

---

## Privacy & Security

- **100% Local-First**: All quizzes, attempts, and mastery metrics stay inside `${PLUGIN_DATA}/store.json` on your machine. No external backend or telemetry.
- **Zero External CDNs**: Both `dist/server.mjs` and `dist/app.html` are bundled offline with `esbuild`, complying strictly with MCP App `default-src 'none'` CSP rules.
- **Safe DOM Rendering**: User/AI-authored prompts, options, and code snippets are rendered strictly via `textContent` and DOM node builders — never `innerHTML`.

See [SECURITY.md](./SECURITY.md) for full details.

---

## Contributing & License

Contributions, bug reports, and feature ideas are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request, and check [CHANGELOG.md](./CHANGELOG.md) for release notes.

Licensed under the [MIT License](./LICENSE).
