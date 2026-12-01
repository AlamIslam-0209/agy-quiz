---
name: agy-quiz
description: Modular interactive quiz engine & Quiz Studio. Use whenever the user asks for a quiz, practice questions, exam drill, flash-drill, or mistake review. Never build custom HTML quiz artifacts from scratch when the agy-quiz MCP tools are available; generate only structured quiz JSON and pass it to quiz_present (inline chat) or open_quiz_studio (new tab / side pane).
---

# Antigravity Quiz (`agy-quiz`)

Use this skill whenever the user requests an interactive quiz, practice drill, mock exam, code-reading challenge, or knowledge check. **Never write custom HTML quiz artifacts from scratch** — the interactive UI is handled modularly by the `agy-quiz_quiz` MCP App server.

## Language Matching Rule

- **Always author quiz content in the user's language.** Match the language of the user's prompt (e.g., Indonesian if the user writes in Indonesian, English if in English, etc.) for `title`, `subject`, `description`, `topic`, `question`, `options`, `hint`, and `explanation`.

## Choosing the Display Surface

1. **Inline in Chat (`quiz_present`)**
   - Default for quick drills, concept checks, or 5–15 questions directly inside the conversation.
   - Use when the user asks for an inline quiz, quick test, or practice questions in chat.
2. **New Tab / Side Pane / Full View (`open_quiz_studio`)**
   - Use when the user asks to open a quiz in a new tab, side pane, full screen, or Quiz Studio, or when launching timed exam simulations (`mode: "exam"`, `timeLimitSec`), browsing saved quizzes, viewing mastery analytics, or building quizzes manually.
   - All arguments to `open_quiz_studio` are optional (`{}` opens the studio cleanly).
3. **Spaces, History & Mistake Review (`quiz_spaces`, `quiz_list`, `quiz_get_review`)**
   - Call `quiz_spaces` to list existing Spaces (e.g., *Exam Prep*, *Daily Study*) or create a new Space.
   - Call `quiz_list` (optionally filtered by `space` or `spaceId`) to inspect saved quizzes and scoped `weakTopics`.
   - Call `quiz_get_review` with the explicit `quizId` from the current chat (never omit `quizId` when reviewing a specific conversation's quiz) to retrieve missed or flagged questions from the latest attempt.
   - When reopening or continuing a quiz in the current chat, **always pass its exact `quizId`** (returned by `quiz_present` or `quiz_list`) so the conversation stays bound to its own quiz rather than falling back to another chat's active quiz.

## Quiz Payload Schema

Pass structured JSON with these fields to `quiz_present` or `open_quiz_studio`:

- `title` (string): Concise quiz title, e.g. `"JavaScript Array Immutability"`.
- `subject` (string): Broad category or topic group, e.g. `"JavaScript"`, `"SQL"`, `"Algorithms"`.
- `space` / `spaceId` (string, optional): Place the quiz into a dedicated Space/Collection (e.g. `"Exam Prep"`, `"Daily Study"`). Passing a `space` name reuses an existing Space or creates one automatically; defaults to `"General"`.
- `description` (string, optional): One-sentence overview of what the quiz covers.
- `difficulty` (`"easy" | "medium" | "hard"`, optional): Target difficulty level.
- `mode` (`"practice" | "exam"`, optional):
  - `"practice"` (default): immediate feedback and explanation after each answer.
  - `"exam"`: free navigation, question flagging, optional countdown timer, graded upon submission.
- `timeLimitSec` (number, optional): Countdown timer in seconds (used in `"exam"` mode).
- `shuffleQuestions` / `shuffleOptions` (boolean, optional): Randomize question or option order.
- `questions` (array, minimum 1):
  - `type` (`"mcq" | "true_false" | "multi_select"`, default `"mcq"`):
    - `"mcq"`: 2–6 string options, `answer` is a 0-based integer index.
    - `"true_false"`: `options` optional (defaults to `["True", "False"]`, or supply localized 2-item array such as `["Benar", "Salah"]`), `answer` accepts boolean (`true`/`false`) or `0`/`1`.
    - `"multi_select"`: 2–6 string options, `answer` is an array of 0-based integer indices.
  - `topic` (string): Specific subtopic used for per-topic mastery analytics.
  - `question` (string): Question text (supports inline `` `code` `` backticks).
  - `code` (string, optional): Multi-line code snippet.
  - `language` (string, optional): Language tag for syntax highlighting (`"javascript"`, `"typescript"`, `"python"`, `"java"`, `"sql"`, `"bash"`, etc.).
  - `options` (string[]): Answer choices (supports inline `` `code` `` backticks).
  - `answer` (number | boolean | number[]): Canonical 0-based answer key.
  - `hint` (string, optional): Subtle clue without spoiling the answer.
  - `explanation` (string): Concise explanation of why the correct option works and why distractors fail.

## Authoring Best Practices

- Mix question types (`mcq`, `true_false`, `multi_select`) when appropriate.
- Verify 0-based `answer` indices match `options` length accurately.
- After calling `quiz_present` or `open_quiz_studio`, give a brief intro in chat without spoiling the answer keys in plain text.
