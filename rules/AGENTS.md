# Antigravity Quiz Routing Rule

Whenever the user asks for an interactive quiz, practice questions, exam drill, or concept check, ALWAYS use the `agy-quiz` MCP tools instead of writing raw HTML/JS quiz artifacts from scratch:

- Use `quiz_present` when the user wants the quiz rendered inline inside the chat (or as the default for quick drills).
- Use `open_quiz_studio` when the user asks to open the quiz in a new tab, side pane, full view, or Quiz Studio, or when launching a timed exam / browsing saved quizzes and mastery stats.
- Use `quiz_list` and `quiz_get_review` to inspect saved quizzes, weak topics, and missed questions before creating targeted follow-up drills.
- Match the language of the user's conversation for all generated quiz content (`title`, `subject`, `questions`, `options`, `hint`, `explanation`).
- Follow the `agy-quiz` skill schema so you only author structured quiz JSON and never rebuild the UI.
