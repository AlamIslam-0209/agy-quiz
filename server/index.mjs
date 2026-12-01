import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createQuizStore } from './store.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = resolve(__dirname, '..');

export const APP_URI = 'ui://quiz/app.html';
export const APP_MIME = 'text/html;profile=mcp-app';

export const INLINE_META = {
  ui: { resourceUri: APP_URI }
};

export const STUDIO_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'Quiz Studio' },
      { type: 'global', title: 'Quiz Studio' }
    ]
  }
};

export const APP_ONLY_META = {
  ui: { visibility: ['app'] }
};

function parseDataDir(argv) {
  for (const arg of argv) {
    if (arg.startsWith('--data-dir=')) return arg.slice('--data-dir='.length).trim();
    if (arg.startsWith('--data_dir=')) return arg.slice('--data_dir='.length).trim();
  }
  return (
    process.env.AGY_QUIZ_DATA_DIR ||
    join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-quiz')
  );
}

function readUiHtml(overridePath) {
  const candidates = [
    overridePath,
    process.env.AGY_QUIZ_HTML,
    join(__dirname, 'app.html'),
    join(repoRoot, 'dist', 'app.html'),
    join(repoRoot, 'ui', 'dist', 'app.html')
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return readFileSync(candidate, 'utf8');
    }
  }
  return '<!doctype html><html><body><p>Antigravity Quiz Studio UI is not built yet. Run <code>npm run build</code>.</p></body></html>';
}

const QuestionInputSchema = z.object({
  id: z.string().optional(),
  type: z.enum(['mcq', 'true_false', 'multi_select']).optional().describe('Question type: mcq (default), true_false, or multi_select.'),
  topic: z.string().optional().describe('Subtopic label used for mastery tracking.'),
  question: z.string().describe('Question prompt (supports inline `code` backticks).'),
  code: z.string().optional().describe('Optional multi-line code snippet.'),
  language: z.string().optional().describe('Code language for syntax highlighting (javascript, typescript, python, java, sql, etc.).'),
  options: z.array(z.string()).optional().describe('Answer options (2-6 items; optional for true_false).'),
  answer: z.union([z.number().int(), z.boolean(), z.array(z.number().int())]).describe('0-based index for mcq, boolean or 0/1 for true_false, or array of 0-based indices for multi_select.'),
  hint: z.string().optional().describe('Optional subtle hint.'),
  explanation: z.string().optional().describe('Concise explanation shown after answering.')
});

const QuizInputFields = {
  quizId: z.string().optional().describe('Existing saved quiz ID to open or update.'),
  spaceId: z.string().optional().describe('Target space ID to organize this quiz under.'),
  space: z.string().optional().describe('Space name (e.g. "Exam Prep", "Daily Study"). Reuses or creates the space automatically.'),
  title: z.string().optional().describe('Quiz title (required when supplying new questions).'),
  subject: z.string().optional().describe('Topic or category label, e.g. "TypeScript" or "SQL".'),
  description: z.string().optional().describe('Short summary of what this quiz covers.'),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  mode: z.enum(['practice', 'exam']).optional().describe('practice = instant feedback; exam = graded at finish with optional timer.'),
  timeLimitSec: z.number().int().min(0).optional().describe('Optional countdown timer in seconds (for exam mode).'),
  shuffleQuestions: z.boolean().optional(),
  shuffleOptions: z.boolean().optional(),
  questions: z.array(QuestionInputSchema).optional().describe('Array of quiz questions.')
};

/**
 * Build and configure the Antigravity Quiz MCP Server.
 */
export function createQuizMcpServer({
  dataDir = parseDataDir(process.argv.slice(2)),
  htmlPath = null
} = {}) {
  const store = createQuizStore(dataDir);

  const server = new McpServer(
    { name: 'agy-quiz', version: '0.3.0' },
    { capabilities: { resources: {}, tools: {} } }
  );

  server.registerResource(
    'quiz-app-ui',
    APP_URI,
    {
      title: 'Antigravity Quiz Studio',
      description: 'Surface-adaptive interactive quiz player & studio UI.',
      mimeType: APP_MIME,
      _meta: {
        ui: {
          prefersBorder: false
        }
      }
    },
    async () => ({
      contents: [
        {
          uri: APP_URI,
          mimeType: APP_MIME,
          text: readUiHtml(htmlPath)
        }
      ]
    })
  );

  function resolveSnapshotFromArgs(args = {}) {
    if (Array.isArray(args.questions) && args.questions.length > 0) {
      return store.createQuiz(
        {
          id: args.quizId,
          spaceId: args.spaceId,
          space: args.space,
          title: args.title || (args.subject ? `${args.subject} Quiz` : 'Interactive Quiz'),
          subject: args.subject || 'General',
          description: args.description || '',
          difficulty: args.difficulty || 'medium',
          defaultMode: args.mode || 'practice',
          timeLimitSec: args.timeLimitSec || 0,
          shuffleQuestions: Boolean(args.shuffleQuestions),
          shuffleOptions: Boolean(args.shuffleOptions),
          questions: args.questions
        },
        { activate: true, modeOverride: args.mode }
      );
    }

    if (args.quizId) {
      return store.selectQuiz(args.quizId, {
        mode: args.mode,
        shuffleQuestions: args.shuffleQuestions,
        shuffleOptions: args.shuffleOptions
      });
    }

    return store.getSnapshot();
  }

  server.registerTool(
    'quiz_present',
    {
      title: 'Present Inline Quiz',
      description: 'Render an interactive quiz inline inside the chat conversation. Pass structured quiz questions to create and launch a new quiz, or pass quizId to reopen a saved quiz.',
      inputSchema: QuizInputFields,
      _meta: INLINE_META
    },
    async (args = {}) => {
      const snapshot = resolveSnapshotFromArgs(args);
      const q = snapshot.activeQuiz;
      const text = q
        ? `Quiz "${q.title}" (${q.subject}, ${q.questions.length} questions, ${snapshot.activeAttempt.mode} mode) is ready inline in chat. ID: ${q.id}.`
        : 'Quiz library is currently empty. Pass a questions array to create and present a quiz.';
      return {
        content: [{ type: 'text', text }],
        structuredContent: {
          surfaceHint: 'inline',
          initialView: 'play',
          pinnedQuizId: q ? q.id : null,
          ...snapshot
        }
      };
    }
  );

  server.registerTool(
    'open_quiz_studio',
    {
      title: 'Quiz Studio',
      description: 'Open Antigravity Quiz Studio in the side pane, new tab, or full view with quiz library, practice & exam modes, mastery analytics, and quiz builder.',
      inputSchema: {
        ...QuizInputFields,
        view: z.enum(['play', 'library', 'stats', 'create']).optional().describe('Initial studio view to open.')
      },
      _meta: STUDIO_META
    },
    async (args = {}) => {
      const snapshot = resolveSnapshotFromArgs(args);
      const q = snapshot.activeQuiz;
      const initialView = args.view || 'play';
      const hasExplicitQuiz = Boolean(args.quizId || (Array.isArray(args.questions) && args.questions.length > 0));
      const text = q
        ? `Antigravity Quiz Studio opened on "${q.title}" (${q.questions.length} questions). Library size: ${snapshot.library.length}.`
        : 'Antigravity Quiz Studio opened (empty library — ready to create or import a quiz).';
      return {
        content: [{ type: 'text', text }],
        structuredContent: {
          surfaceHint: 'tab',
          initialView,
          pinnedQuizId: hasExplicitQuiz && q ? q.id : null,
          ...snapshot
        }
      };
    }
  );

  server.registerTool(
    'quiz_list',
    {
      title: 'List Saved Quizzes',
      description: 'List saved quizzes, spaces, best/last scores, and weak topics (optionally scoped to a specific space or subject).',
      inputSchema: {
        spaceId: z.string().optional().describe('Optional space ID filter.'),
        space: z.string().optional().describe('Optional space name filter.'),
        subject: z.string().optional().describe('Optional subject filter.'),
        limit: z.number().int().min(1).max(100).optional()
      }
    },
    async ({ spaceId, space, subject, limit } = {}) => {
      const summary = store.listQuizzes({ spaceId, space, subject, limit });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(summary, null, 2)
          }
        ],
        structuredContent: summary
      };
    }
  );

  server.registerTool(
    'quiz_spaces',
    {
      title: 'Manage Quiz Spaces',
      description: 'List quiz spaces (with per-space quiz counts and accuracy) or create a new space to separate exam prep, daily study, or projects.',
      inputSchema: {
        action: z.enum(['list', 'create']).optional().describe('Action: list (default) or create.'),
        name: z.string().optional().describe('Space name when action is create.'),
        color: z.string().optional().describe('Optional hex accent color (#RRGGBB).'),
        description: z.string().optional().describe('Optional short description.')
      }
    },
    async ({ action = 'list', name, color, description } = {}) => {
      if (action === 'create') {
        const result = store.createSpace({ name, color, description });
        return {
          content: [{ type: 'text', text: JSON.stringify({ createdSpace: result.createdSpace, spaces: result.spaces }, null, 2) }],
          structuredContent: { createdSpace: result.createdSpace, spaces: result.spaces }
        };
      }
      const spaces = store.listSpaces();
      return {
        content: [{ type: 'text', text: JSON.stringify({ spaces }, null, 2) }],
        structuredContent: { spaces }
      };
    }
  );

  server.registerTool(
    'quiz_get_review',
    {
      title: 'Get Quiz Mistake Review',
      description: 'Inspect missed and flagged questions from the latest attempt of a quiz so the assistant can explain mistakes or generate a targeted follow-up drill.',
      inputSchema: {
        quizId: z.string().optional().describe('Target quiz ID (defaults to active quiz).')
      }
    },
    async ({ quizId } = {}) => {
      const review = store.getReview(quizId);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(review, null, 2)
          }
        ],
        structuredContent: review
      };
    }
  );

  // App-only tools (called exclusively by the MCP App iframe)
  server.registerTool(
    'quiz_app_bootstrap',
    {
      title: 'Bootstrap Quiz UI',
      description: 'Fetch active quiz, current attempt, library, and stats for the Quiz Studio UI.',
      inputSchema: {
        quizId: z.string().optional(),
        title: z.string().optional(),
        strict: z.boolean().optional()
      },
      _meta: APP_ONLY_META
    },
    async ({ quizId, title, strict } = {}) => {
      const snapshot = store.getSnapshot({ quizId, title, strict });
      return {
        content: [{ type: 'text', text: 'OK' }],
        structuredContent: snapshot
      };
    }
  );

  server.registerTool(
    'quiz_app_select',
    {
      title: 'Select or Start Quiz Attempt',
      description: 'Switch active quiz or start a fresh / remedial / shuffled attempt from the UI.',
      inputSchema: {
        quizId: z.string(),
        startFresh: z.boolean().optional(),
        mode: z.enum(['practice', 'exam']).optional(),
        onlyWrongFromAttemptId: z.string().optional(),
        shuffleQuestions: z.boolean().optional(),
        shuffleOptions: z.boolean().optional()
      },
      _meta: APP_ONLY_META
    },
    async (args) => {
      const snapshot = store.selectQuiz(args.quizId, args);
      return {
        content: [{ type: 'text', text: 'OK' }],
        structuredContent: snapshot
      };
    }
  );

  server.registerTool(
    'quiz_app_save_attempt',
    {
      title: 'Save Quiz Attempt',
      description: 'Persist user answers, flags, hints, and completion state eagerly from the UI.',
      inputSchema: {
        quizId: z.string(),
        attempt: z.record(z.string(), z.any()),
        preserveActive: z.boolean().optional()
      },
      _meta: APP_ONLY_META
    },
    async ({ quizId, attempt, preserveActive } = {}) => {
      const snapshot = store.saveAttempt(quizId, attempt, { updateActive: !preserveActive });
      return {
        content: [{ type: 'text', text: 'OK' }],
        structuredContent: snapshot
      };
    }
  );

  server.registerTool(
    'quiz_app_create_quiz',
    {
      title: 'Create Quiz from UI',
      description: 'Save a newly created or imported quiz from Quiz Studio.',
      inputSchema: {
        spaceId: z.string().optional(),
        space: z.string().optional(),
        title: z.string(),
        subject: z.string().optional(),
        description: z.string().optional(),
        difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
        mode: z.enum(['practice', 'exam']).optional(),
        timeLimitSec: z.number().int().min(0).optional(),
        shuffleQuestions: z.boolean().optional(),
        shuffleOptions: z.boolean().optional(),
        questions: z.array(QuestionInputSchema)
      },
      _meta: APP_ONLY_META
    },
    async (args) => {
      const snapshot = store.createQuiz(
        {
          spaceId: args.spaceId,
          space: args.space,
          title: args.title,
          subject: args.subject || 'General',
          description: args.description || '',
          difficulty: args.difficulty || 'medium',
          defaultMode: args.mode || 'practice',
          timeLimitSec: args.timeLimitSec || 0,
          shuffleQuestions: Boolean(args.shuffleQuestions),
          shuffleOptions: Boolean(args.shuffleOptions),
          questions: args.questions
        },
        { activate: true }
      );
      return {
        content: [{ type: 'text', text: 'OK' }],
        structuredContent: snapshot
      };
    }
  );

  server.registerTool(
    'quiz_app_delete_quiz',
    {
      title: 'Delete Quiz from UI',
      description: 'Delete a saved quiz from the library.',
      inputSchema: {
        quizId: z.string()
      },
      _meta: APP_ONLY_META
    },
    async ({ quizId }) => {
      const snapshot = store.deleteQuiz(quizId);
      return {
        content: [{ type: 'text', text: 'OK' }],
        structuredContent: snapshot
      };
    }
  );

  server.registerTool(
    'quiz_app_create_space',
    {
      title: 'Create Space from UI',
      description: 'Create a new space/collection in Quiz Studio.',
      inputSchema: {
        name: z.string(),
        color: z.string().optional(),
        description: z.string().optional()
      },
      _meta: APP_ONLY_META
    },
    async (args) => {
      const result = store.createSpace(args);
      return {
        content: [{ type: 'text', text: 'OK' }],
        structuredContent: result
      };
    }
  );

  server.registerTool(
    'quiz_app_update_space',
    {
      title: 'Update Space from UI',
      description: 'Rename or recolor a space in Quiz Studio.',
      inputSchema: {
        spaceId: z.string(),
        name: z.string().optional(),
        color: z.string().optional(),
        description: z.string().optional()
      },
      _meta: APP_ONLY_META
    },
    async ({ spaceId, name, color, description }) => {
      const snapshot = store.updateSpace(spaceId, { name, color, description });
      return {
        content: [{ type: 'text', text: 'OK' }],
        structuredContent: snapshot
      };
    }
  );

  server.registerTool(
    'quiz_app_delete_space',
    {
      title: 'Delete Space from UI',
      description: 'Delete a custom space and reassign its quizzes to General.',
      inputSchema: {
        spaceId: z.string()
      },
      _meta: APP_ONLY_META
    },
    async ({ spaceId }) => {
      const snapshot = store.deleteSpace(spaceId);
      return {
        content: [{ type: 'text', text: 'OK' }],
        structuredContent: snapshot
      };
    }
  );

  server.registerTool(
    'quiz_app_move_quiz',
    {
      title: 'Move Quiz to Space from UI',
      description: 'Reassign a quiz to another space/collection.',
      inputSchema: {
        quizId: z.string(),
        spaceId: z.string()
      },
      _meta: APP_ONLY_META
    },
    async ({ quizId, spaceId }) => {
      const snapshot = store.moveQuiz(quizId, spaceId);
      return {
        content: [{ type: 'text', text: 'OK' }],
        structuredContent: snapshot
      };
    }
  );

  return { server, store };
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === __filename;
if (isEntrypoint) {
  const { server } = createQuizMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
