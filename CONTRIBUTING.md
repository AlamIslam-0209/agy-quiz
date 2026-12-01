# Contributing to Antigravity Quiz (`agy-quiz`)

Thank you for your interest in contributing to **Antigravity Quiz**!

## Development Setup

Requires **Node.js 20+** and **npm**.

```bash
git clone https://github.com/<your-username>/agy-quiz.git
cd agy-quiz
npm install
npm run build
npm test
```

To test your changes live inside Antigravity:

```bash
npm run install:plugin
```

Then refresh the `agy-quiz_quiz` MCP server or start a new conversation turn.

## Project Conventions

1. **Zero External Runtime Assets**
   - Keep `ui/src/` free of external CDN `<script>` or `<link>` dependencies so `dist/app.html` works under strict MCP App CSP (`default-src 'none'`).
2. **Safe DOM Construction**
   - Never pass quiz content, prompts, or code snippets through `innerHTML`. Use DOM helpers (`createElement`, `textContent`) and `renderInlineText` / `buildCodeBlock`.
3. **Isomorphic Shared Logic**
   - Keep `shared/quiz-schema.mjs` free of Node-only built-ins so both the MCP server and the browser UI bundle share identical validation and grading logic.
4. **Accessibility & Theming**
   - Preserve Light and Dark theme parity via semantic CSS custom properties (`--color-*` fallbacks).
   - Keep visible `:focus-visible` outlines, `aria-label` attributes on icon-only controls, `prefers-reduced-motion` support, and SVG-only iconography (no emoji icons).
5. **Localization (`EN / ID`)**
   - Add any new UI strings to both `en` and `id` dictionaries in `ui/src/i18n.js`.

## Pull Request Checklist

- [ ] `npm run build` succeeds cleanly (`dist/app.html` stays well below 10 MiB).
- [ ] `npm test` passes with zero skipped or failing tests.
- [ ] `mcp_config.json` and source files contain no hardcoded local paths or personal data.
- [ ] `CHANGELOG.md` is updated under `[Unreleased]` if adding a user-facing feature or fix.
