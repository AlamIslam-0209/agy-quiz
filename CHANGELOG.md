# Changelog

All notable changes to **Antigravity Quiz (`agy-quiz`)** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.0] - 2026-12-02

### Added
- **Spaces / Collections & Scoped Analytics**: Organize quizzes into dedicated Spaces (e.g., *Exam Prep*, *Daily Study*, *Interview*) with color-coded dots, inline create/edit/delete controls, 1-click quiz moving, and completely **isolated KPIs, topic mastery, and recent runs per Space** (`statsBySpace`).
- **New MCP Tools**: Added `quiz_spaces` (list/create spaces from chat) and app-only tools `quiz_app_create_space`, `quiz_app_update_space`, `quiz_app_delete_space`, and `quiz_app_move_quiz`, plus `space` / `spaceId` parameters on `quiz_present`, `open_quiz_studio`, and `quiz_list`.
- **Automatic v1 → v2 Store Migration**: Existing `store.json` files migrate non-destructively with a default `General` space (`space_general`), preserving all saved quizzes and attempt history.

## [0.2.2] - 2026-12-02

### Fixed
- **Cross-Chat Inline Quiz Pinning**: Fixed a race condition where inline chat quiz embeds called `quiz_app_bootstrap({})` without a `quizId` and overwrote the conversation's quiz with another chat's `activeQuizId`.
- **Strict Store Lookup**: `getSnapshot({ quizId, title, strict: true })` now pins exact quizzes and returns `notFound: true` when missing rather than silently substituting an unrelated quiz.
- **Inline Save Isolation**: Saving inline answers passes `preserveActive: true` so interacting with an older chat's quiz no longer hijacks the active quiz in other chats or Quiz Studio.

## [0.2.1] - 2026-12-02

### Fixed
- Fixed flex-column collapse bug in the Form Builder (`renderCreateView`) caused by a nested `.stage-container` missing `width: 100%`.

### Added
- **Dynamic Multi-Column Responsive Layouts (`@container stage`)**: Expanded Studio views to `max-width: 1140px` (`.stage-wide`) with CSS Container Queries that scale smoothly across wide screens, side panes, and inline chat.
- **Split Form Builder & Live JSON Preview**: Sticky left metadata/outline sidebar in Form Builder, 2x2 option grids, and a live parsed question preview pane in JSON Import mode.
- **Adaptive Option & Bento Grids**: Short and True/False options automatically arrange into 2 columns in Play mode, and Stats & Results views display side-by-side bento panels on wide viewports.

## [0.2.0] - 2026-12-02

### Added
- **Minimalist Editorial UI Redesign**: Neutral Light/Dark monochrome surfaces, `1px` hairlines, Cobalt accents, monospace telemetry labels, visible `:focus-visible` outlines, and `prefers-reduced-motion` support.
- **Bilingual UI (`EN / ID`)**: Automatic locale detection from host/browser context with a live `EN / ID` toggle and language-adaptive AI authoring instructions in `SKILL.md` and `AGENTS.md`.
- **Clean Empty State**: First-run empty state with quick-create, JSON import, and starter chat prompt actions.
- **Portable Self-Contained Build**: Added `scripts/build-server.mjs` to bundle `dist/server.mjs` alongside `dist/app.html`, enabling `${PLUGIN_ROOT}` portability across Windows, macOS, and Linux.
- **GitHub Community Files**: Added `LICENSE` (MIT), `.gitignore`, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, and `.github/` templates.

### Changed
- Removed hardcoded starter quiz data so new installations begin cleanly with an empty library.
- Updated `store.deleteQuiz()` to allow deleting down to zero quizzes cleanly.
- Expanded `tests/server.test.mjs` to verify `dist/server.mjs` booting end-to-end over stdio.

## [0.1.0] - 2026-12-01

### Added
- Initial release of `agy-quiz` MCP App plugin with `quiz_present` (inline chat) and `open_quiz_studio` (side pane & global tab).
- Support for `mcq`, `true_false`, and `multi_select` question types, Practice & Exam modes, syntax-highlighted code blocks, topic mastery analytics, remedial wrong-only drills, and AI chat review bridge.
