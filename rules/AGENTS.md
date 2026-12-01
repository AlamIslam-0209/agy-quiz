# Antigravity Quiz Routing Rule

Whenever the user asks for an interactive quiz, practice questions, exam drill, or concept check, ALWAYS use the `agy-quiz` MCP tools instead of writing raw HTML/JS quiz artifacts from scratch:

- Use `quiz_present` when the user wants the quiz rendered inline inside the chat (or as the default for quick drills).
- Use `open_quiz_studio` when the user asks to open the quiz in a new tab, side pane, full view, or Quiz Studio, or when launching a timed exam / browsing saved quizzes and mastery stats.
- Use `quiz_spaces`, `quiz_list`, and `quiz_get_review` to inspect spaces, saved quizzes, weak topics, and missed questions before creating targeted follow-up drills.
- When the user asks to organize quizzes into a specific space/place (e.g. exam prep vs daily study), pass `space` (or `spaceId`) to `quiz_present` / `open_quiz_studio` or manage spaces with `quiz_spaces`.
- When reopening, continuing, or reviewing a quiz from the current conversation, ALWAYS pass that quiz's exact `quizId` (from `quiz_present` or `quiz_list`) rather than calling `quiz_present` or `quiz_get_review` with empty arguments.
- Match the language of the user's conversation for all generated quiz content (`title`, `subject`, `questions`, `options`, `hint`, `explanation`).
- Follow the `agy-quiz` skill schema so you only author structured quiz JSON and never rebuild the UI.
