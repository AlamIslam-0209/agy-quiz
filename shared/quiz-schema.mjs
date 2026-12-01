const randomUUID = () => globalThis.crypto.randomUUID();

export const QUESTION_TYPES = ['mcq', 'true_false', 'multi_select'];
export const QUIZ_MODES = ['practice', 'exam'];
export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const DEFAULT_SPACE_ID = 'space_general';
export const SPACE_COLORS = ['#2563EB', '#10B981', '#F59E0B', '#8B5CF6', '#F43F5E', '#0891B2', '#64748B'];

/**
 * Normalize and validate a Space / Collection payload.
 * @param {Record<string, any>} raw
 */
export function normalizeSpaceInput(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Space payload must be an object.');
  }

  const name = String(raw.name ?? '').trim().slice(0, 48);
  if (!name) {
    throw new Error('Space name is required.');
  }

  const rawColor = String(raw.color ?? '').trim();
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : SPACE_COLORS[0];
  const description = String(raw.description ?? '').trim().slice(0, 160);
  const now = new Date().toISOString();
  const id = String(raw.id || '').trim() || `space_${randomUUID().slice(0, 8)}`;

  return {
    id,
    name,
    color,
    description,
    isDefault: Boolean(raw.isDefault),
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now
  };
}

/**
 * Fisher-Yates shuffle returning a new array.
 * @template T
 * @param {readonly T[]} items
 * @param {() => number} [rng]
 * @returns {T[]}
 */
export function shuffleArray(items, rng = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Normalize a single quiz question and validate its options and answer key.
 * @param {Record<string, any>} raw
 * @param {number} index
 */
export function normalizeQuestion(raw, index = 0) {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Question #${index + 1} must be an object.`);
  }

  const rawType = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : 'mcq';
  const type = QUESTION_TYPES.includes(rawType) ? rawType : null;
  if (!type) {
    throw new Error(`Question #${index + 1} has unsupported type "${raw.type}".`);
  }

  const questionText = String(raw.question ?? '').trim();
  if (!questionText) {
    throw new Error(`Question #${index + 1} requires non-empty question text.`);
  }

  let options;
  if (type === 'true_false') {
    const candidate = Array.isArray(raw.options) && raw.options.length === 2
      ? raw.options.map((opt) => String(opt ?? '').trim()).filter(Boolean)
      : ['True', 'False'];
    options = candidate.length === 2 ? candidate : ['True', 'False'];
  } else {
    if (!Array.isArray(raw.options)) {
      throw new Error(`Question #${index + 1} requires an options array.`);
    }
    options = raw.options.map((opt) => String(opt ?? '').trim()).filter(Boolean);
    if (options.length < 2 || options.length > 6) {
      throw new Error(`Question #${index + 1} must have between 2 and 6 non-empty options.`);
    }
  }

  let answer;
  if (type === 'true_false') {
    if (typeof raw.answer === 'boolean') {
      answer = raw.answer ? 0 : 1;
    } else if (Number.isInteger(raw.answer) && (raw.answer === 0 || raw.answer === 1)) {
      answer = raw.answer;
    } else {
      throw new Error(`Question #${index + 1} (true_false) answer must be boolean or 0/1.`);
    }
  } else if (type === 'multi_select') {
    if (!Array.isArray(raw.answer) || raw.answer.length === 0) {
      throw new Error(`Question #${index + 1} (multi_select) requires a non-empty answer index array.`);
    }
    const uniqueSorted = [...new Set(raw.answer.map((n) => Number(n)))].sort((a, b) => a - b);
    for (const idx of uniqueSorted) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) {
        throw new Error(`Question #${index + 1} has out-of-range answer index ${idx}.`);
      }
    }
    answer = uniqueSorted;
  } else {
    const idx = Number(raw.answer);
    if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) {
      throw new Error(`Question #${index + 1} answer index ${raw.answer} is out of range (0..${options.length - 1}).`);
    }
    answer = idx;
  }

  const id = String(raw.id || '').trim() || `q_${randomUUID().slice(0, 8)}`;
  const topic = String(raw.topic || 'General').trim() || 'General';
  const code = typeof raw.code === 'string' ? raw.code.replace(/\r\n/g, '\n').trimEnd() : '';
  const language = typeof raw.language === 'string' ? raw.language.trim().toLowerCase() : '';
  const hint = typeof raw.hint === 'string' ? raw.hint.trim() : '';
  const explanation = String(raw.explanation ?? '').trim() || 'Review the core concept behind this topic.';

  return {
    id,
    type,
    topic,
    question: questionText,
    code,
    language,
    options,
    answer,
    hint,
    explanation
  };
}

/**
 * Normalize and validate an entire quiz payload.
 * @param {Record<string, any>} raw
 */
export function normalizeQuizInput(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Quiz payload must be an object.');
  }

  const title = String(raw.title ?? '').trim();
  if (!title) {
    throw new Error('Quiz title is required.');
  }

  if (!Array.isArray(raw.questions) || raw.questions.length === 0) {
    throw new Error('Quiz must contain at least 1 question.');
  }

  const seenIds = new Set();
  const questions = raw.questions.map((q, i) => {
    const normalized = normalizeQuestion(q, i);
    if (seenIds.has(normalized.id)) {
      normalized.id = `q_${randomUUID().slice(0, 8)}`;
    }
    seenIds.add(normalized.id);
    return normalized;
  });

  const now = new Date().toISOString();
  const id = String(raw.id || '').trim() || `quiz_${randomUUID().slice(0, 8)}`;
  const spaceId = String(raw.spaceId || DEFAULT_SPACE_ID).trim() || DEFAULT_SPACE_ID;
  const subject = String(raw.subject || 'General').trim() || 'General';
  const description = String(raw.description || '').trim();
  const rawDifficulty = String(raw.difficulty || 'medium').trim().toLowerCase();
  const difficulty = DIFFICULTIES.includes(rawDifficulty) ? rawDifficulty : 'medium';
  const rawMode = String(raw.defaultMode || raw.mode || 'practice').trim().toLowerCase();
  const defaultMode = QUIZ_MODES.includes(rawMode) ? rawMode : 'practice';
  const rawTimeLimit = Number(raw.timeLimitSec);
  const timeLimitSec = Number.isFinite(rawTimeLimit) && rawTimeLimit > 0 ? Math.round(rawTimeLimit) : 0;

  return {
    id,
    spaceId,
    title,
    subject,
    description,
    difficulty,
    defaultMode,
    timeLimitSec,
    shuffleQuestions: Boolean(raw.shuffleQuestions),
    shuffleOptions: Boolean(raw.shuffleOptions),
    questions,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now
  };
}

/**
 * Check whether a user answer matches the question's canonical answer key.
 * User answers are always stored as canonical 0-based indices into `question.options`.
 * @param {{ type: string, answer: number | number[] }} question
 * @param {unknown} userAnswer
 * @returns {boolean}
 */
export function isAnswerCorrect(question, userAnswer) {
  if (userAnswer === null || userAnswer === undefined) return false;

  if (question.type === 'multi_select') {
    if (!Array.isArray(userAnswer) || !Array.isArray(question.answer)) return false;
    const expected = [...new Set(question.answer)].sort((a, b) => a - b);
    const actual = [...new Set(userAnswer.map(Number))].filter(Number.isInteger).sort((a, b) => a - b);
    if (expected.length !== actual.length) return false;
    return expected.every((val, idx) => val === actual[idx]);
  }

  if (typeof userAnswer !== 'number' || !Number.isInteger(userAnswer)) return false;
  return userAnswer === question.answer;
}

/**
 * Check if a question has been answered by the user.
 * @param {{ type: string }} question
 * @param {unknown} userAnswer
 * @returns {boolean}
 */
export function hasAnswerValue(question, userAnswer) {
  if (userAnswer === null || userAnswer === undefined) return false;
  if (question.type === 'multi_select') {
    return Array.isArray(userAnswer) && userAnswer.length > 0;
  }
  return typeof userAnswer === 'number' && Number.isInteger(userAnswer);
}

/**
 * Create a fresh attempt object for a quiz, supporting remedial subsets and shuffling.
 * @param {ReturnType<typeof normalizeQuizInput>} quiz
 * @param {Object} [options]
 * @param {'practice' | 'exam'} [options.mode]
 * @param {string[] | null} [options.onlyQuestionIds]
 * @param {boolean} [options.shuffleQuestions]
 * @param {boolean} [options.shuffleOptions]
 * @param {string | null} [options.remedialOfAttemptId]
 * @param {() => number} [options.rng]
 */
export function createFreshAttempt(quiz, options = {}) {
  const rng = options.rng || Math.random;
  const mode = QUIZ_MODES.includes(options.mode) ? options.mode : quiz.defaultMode;
  const subsetSet = Array.isArray(options.onlyQuestionIds) && options.onlyQuestionIds.length > 0
    ? new Set(options.onlyQuestionIds)
    : null;

  let selectedQuestions = subsetSet
    ? quiz.questions.filter((q) => subsetSet.has(q.id))
    : [...quiz.questions];

  if (selectedQuestions.length === 0) {
    selectedQuestions = [...quiz.questions];
  }

  const shouldShuffleQuestions = options.shuffleQuestions ?? quiz.shuffleQuestions;
  const shouldShuffleOptions = options.shuffleOptions ?? quiz.shuffleOptions;

  if (shouldShuffleQuestions && selectedQuestions.length > 1) {
    selectedQuestions = shuffleArray(selectedQuestions, rng);
  }

  /** @type {Record<string, number[]>} */
  const optionOrders = {};
  for (const q of selectedQuestions) {
    const baseOrder = q.options.map((_, i) => i);
    if (shouldShuffleOptions && q.type !== 'true_false') {
      optionOrders[q.id] = shuffleArray(baseOrder, rng);
    } else {
      optionOrders[q.id] = baseOrder;
    }
  }

  return {
    id: `att_${randomUUID().slice(0, 10)}`,
    quizId: quiz.id,
    mode,
    startedAt: new Date().toISOString(),
    completedAt: null,
    currentIndex: 0,
    questionIds: selectedQuestions.map((q) => q.id),
    optionOrders,
    answers: {},
    flags: {},
    hintsUsed: {},
    timeSpentSec: 0,
    remedialOfAttemptId: options.remedialOfAttemptId || null
  };
}

/**
 * Evaluate an attempt against its quiz questions.
 * @param {ReturnType<typeof normalizeQuizInput>} quiz
 * @param {ReturnType<typeof createFreshAttempt>} attempt
 */
export function evaluateAttempt(quiz, attempt) {
  const questionMap = new Map(quiz.questions.map((q) => [q.id, q]));
  const orderedQuestions = (attempt?.questionIds?.length
    ? attempt.questionIds.map((id) => questionMap.get(id)).filter(Boolean)
    : quiz.questions);

  const answers = attempt?.answers || {};
  let answered = 0;
  let correct = 0;
  let wrong = 0;
  let currentStreak = 0;
  let maxStreak = 0;

  /** @type {Map<string, { topic: string, total: number, answered: number, correct: number, wrong: number }>} */
  const topicBuckets = new Map();
  /** @type {string[]} */
  const wrongQuestionIds = [];

  for (const q of orderedQuestions) {
    const topicName = q.topic || 'General';
    if (!topicBuckets.has(topicName)) {
      topicBuckets.set(topicName, { topic: topicName, total: 0, answered: 0, correct: 0, wrong: 0 });
    }
    const bucket = topicBuckets.get(topicName);
    bucket.total += 1;

    const userAnswer = answers[q.id];
    if (!hasAnswerValue(q, userAnswer)) {
      currentStreak = 0;
      if (attempt?.completedAt) {
        wrongQuestionIds.push(q.id);
      }
      continue;
    }

    answered += 1;
    bucket.answered += 1;

    if (isAnswerCorrect(q, userAnswer)) {
      correct += 1;
      bucket.correct += 1;
      currentStreak += 1;
      if (currentStreak > maxStreak) maxStreak = currentStreak;
    } else {
      wrong += 1;
      bucket.wrong += 1;
      currentStreak = 0;
      wrongQuestionIds.push(q.id);
    }
  }

  const total = orderedQuestions.length;
  const unanswered = Math.max(0, total - answered);
  const accuracyPct = total > 0 ? Math.round((correct / total) * 100) : 0;

  const byTopic = [...topicBuckets.values()].map((b) => ({
    ...b,
    accuracyPct: b.total > 0 ? Math.round((b.correct / b.total) * 100) : 0
  }));

  return {
    total,
    answered,
    correct,
    wrong,
    unanswered,
    accuracyPct,
    currentStreak,
    maxStreak,
    byTopic,
    wrongQuestionIds
  };
}
