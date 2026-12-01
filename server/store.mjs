import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_SPACE_ID,
  SPACE_COLORS,
  createFreshAttempt,
  evaluateAttempt,
  hasAnswerValue,
  isAnswerCorrect,
  normalizeQuizInput,
  normalizeSpaceInput
} from '../shared/quiz-schema.mjs';
import { readJsonSafe, writeJsonAtomic } from './atomic-fs.mjs';

const MAX_ATTEMPTS = 60;

function createDefaultSpace(now = new Date().toISOString()) {
  return {
    id: DEFAULT_SPACE_ID,
    name: 'General',
    color: SPACE_COLORS[0],
    description: '',
    isDefault: true,
    createdAt: now,
    updatedAt: now
  };
}

/**
 * Create a persistent local store for spaces, quizzes, and user attempts.
 * Starts clean (empty quiz library with default General space) and automatically
 * migrates v1 stores without data loss.
 * @param {string} dataDir
 */
export function createQuizStore(dataDir) {
  const storePath = join(dataDir, 'store.json');

  function ensureSpacesAndMigrate(rawState) {
    const now = new Date().toISOString();
    let changed = rawState.version !== 2;

    const rawSpaces = Array.isArray(rawState.spaces) ? rawState.spaces : [];
    /** @type {ReturnType<typeof normalizeSpaceInput>[]} */
    const spaces = [];
    const seenSpaceIds = new Set();

    for (const sp of rawSpaces) {
      try {
        const norm = normalizeSpaceInput(sp);
        if (!seenSpaceIds.has(norm.id)) {
          seenSpaceIds.add(norm.id);
          spaces.push(norm);
        }
      } catch {
        changed = true;
      }
    }

    if (!seenSpaceIds.has(DEFAULT_SPACE_ID)) {
      spaces.unshift(createDefaultSpace(now));
      seenSpaceIds.add(DEFAULT_SPACE_ID);
      changed = true;
    }

    const validSpaceIds = new Set(spaces.map((s) => s.id));
    const quizzes = (Array.isArray(rawState.quizzes) ? rawState.quizzes : []).map((q) => {
      if (!q.spaceId || !validSpaceIds.has(q.spaceId)) {
        changed = true;
        return { ...q, spaceId: DEFAULT_SPACE_ID };
      }
      return q;
    });

    const state = {
      version: 2,
      activeQuizId: rawState.activeQuizId || (quizzes[0]?.id ?? null),
      spaces,
      quizzes,
      attempts: Array.isArray(rawState.attempts) ? rawState.attempts : []
    };

    if (changed) {
      writeJsonAtomic(storePath, state);
    }

    return state;
  }

  function loadState() {
    if (!existsSync(storePath)) {
      const initialState = {
        version: 2,
        activeQuizId: null,
        spaces: [createDefaultSpace()],
        quizzes: [],
        attempts: []
      };
      writeJsonAtomic(storePath, initialState);
      return initialState;
    }

    const parsed = readJsonSafe(storePath, null);
    if (!parsed || !Array.isArray(parsed.quizzes)) {
      const resetState = {
        version: 2,
        activeQuizId: null,
        spaces: [createDefaultSpace()],
        quizzes: [],
        attempts: []
      };
      writeJsonAtomic(storePath, resetState);
      return resetState;
    }

    return ensureSpacesAndMigrate(parsed);
  }

  function saveState(state) {
    if (state.attempts.length > MAX_ATTEMPTS) {
      const latestByQuiz = new Map();
      for (const att of state.attempts) {
        const prev = latestByQuiz.get(att.quizId);
        const attTime = Date.parse(att.completedAt || att.startedAt || 0);
        const prevTime = prev ? Date.parse(prev.completedAt || prev.startedAt || 0) : -1;
        if (!prev || attTime >= prevTime) {
          latestByQuiz.set(att.quizId, att);
        }
      }
      const protectedIds = new Set([...latestByQuiz.values()].map((a) => a.id));
      const sorted = [...state.attempts].sort(
        (a, b) => Date.parse(b.completedAt || b.startedAt || 0) - Date.parse(a.completedAt || a.startedAt || 0)
      );
      const kept = [];
      for (const att of sorted) {
        if (kept.length < MAX_ATTEMPTS || protectedIds.has(att.id)) {
          kept.push(att);
        }
      }
      state.attempts = kept;
    }

    state.version = 2;
    writeJsonAtomic(storePath, state);
    return state;
  }

  function resolveOrCreateSpace(state, { spaceId, space } = {}) {
    if (spaceId && state.spaces.some((s) => s.id === spaceId)) {
      return state.spaces.find((s) => s.id === spaceId);
    }

    if (space && typeof space === 'string' && space.trim()) {
      const targetName = space.trim();
      const needle = targetName.toLowerCase();
      const existing = state.spaces.find((s) => s.name.trim().toLowerCase() === needle);
      if (existing) return existing;

      const color = SPACE_COLORS[state.spaces.length % SPACE_COLORS.length];
      const created = normalizeSpaceInput({ name: targetName, color });
      state.spaces.push(created);
      return created;
    }

    return state.spaces.find((s) => s.id === DEFAULT_SPACE_ID) || state.spaces[0];
  }

  function findLatestAttempt(state, quizId, { onlyInProgress = false } = {}) {
    const candidates = state.attempts
      .filter((a) => a.quizId === quizId && (!onlyInProgress || !a.completedAt))
      .sort((a, b) => Date.parse(b.startedAt || 0) - Date.parse(a.startedAt || 0));
    return candidates[0] || null;
  }

  function buildLibrarySummary(state) {
    const spaceMap = new Map(state.spaces.map((s) => [s.id, s]));
    const sortedQuizzes = [...state.quizzes].sort(
      (a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0)
    );

    return sortedQuizzes.map((quiz) => {
      const quizAttempts = state.attempts
        .filter((a) => a.quizId === quiz.id)
        .sort((a, b) => Date.parse(b.startedAt || 0) - Date.parse(a.startedAt || 0));

      const completedAttempts = quizAttempts.filter((a) => a.completedAt);
      const evals = completedAttempts.map((a) => ({
        attempt: a,
        evalResult: evaluateAttempt(quiz, a)
      }));

      const bestScorePct = evals.length > 0
        ? Math.max(...evals.map((e) => e.evalResult.accuracyPct))
        : null;
      const latestCompleted = evals[0] || null;
      const latestAttempt = quizAttempts[0] || null;
      const latestEval = latestAttempt ? evaluateAttempt(quiz, latestAttempt) : null;
      const spaceObj = spaceMap.get(quiz.spaceId) || spaceMap.get(DEFAULT_SPACE_ID);

      return {
        id: quiz.id,
        spaceId: spaceObj?.id || DEFAULT_SPACE_ID,
        spaceName: spaceObj?.name || 'General',
        spaceColor: spaceObj?.color || SPACE_COLORS[0],
        title: quiz.title,
        subject: quiz.subject,
        description: quiz.description,
        difficulty: quiz.difficulty,
        questionCount: quiz.questions.length,
        defaultMode: quiz.defaultMode,
        timeLimitSec: quiz.timeLimitSec,
        updatedAt: quiz.updatedAt,
        bestScorePct,
        lastScorePct: latestCompleted ? latestCompleted.evalResult.accuracyPct : null,
        attemptsCount: completedAttempts.length,
        hasInProgress: Boolean(latestAttempt && !latestAttempt.completedAt),
        wrongCount: latestEval ? latestEval.wrongQuestionIds.length : 0,
        latestAttemptId: latestAttempt ? latestAttempt.id : null
      };
    });
  }

  function buildStatsForQuizzes(quizzes, attempts) {
    const quizMap = new Map(quizzes.map((q) => [q.id, q]));
    const completed = attempts.filter((a) => a.completedAt && quizMap.has(a.quizId));

    let totalAnswered = 0;
    let totalCorrect = 0;
    let bestStreak = 0;
    /** @type {Map<string, { topic: string, subject: string, total: number, correct: number }>} */
    const topicAgg = new Map();

    for (const att of completed) {
      const quiz = quizMap.get(att.quizId);
      const ev = evaluateAttempt(quiz, att);
      totalAnswered += ev.answered;
      totalCorrect += ev.correct;
      if (ev.maxStreak > bestStreak) bestStreak = ev.maxStreak;

      for (const t of ev.byTopic) {
        const key = `${quiz.subject}::${t.topic}`;
        if (!topicAgg.has(key)) {
          topicAgg.set(key, { topic: t.topic, subject: quiz.subject, total: 0, correct: 0 });
        }
        const entry = topicAgg.get(key);
        entry.total += t.total;
        entry.correct += t.correct;
      }
    }

    const topicMastery = [...topicAgg.values()]
      .map((entry) => ({
        ...entry,
        accuracyPct: entry.total > 0 ? Math.round((entry.correct / entry.total) * 100) : 0
      }))
      .sort((a, b) => a.accuracyPct - b.accuracyPct || b.total - a.total);

    const weakTopics = topicMastery.filter((t) => t.accuracyPct < 75).slice(0, 6);

    const recentAttempts = [...completed]
      .sort((a, b) => Date.parse(b.completedAt || 0) - Date.parse(a.completedAt || 0))
      .slice(0, 10)
      .map((att) => {
        const quiz = quizMap.get(att.quizId);
        const ev = evaluateAttempt(quiz, att);
        return {
          attemptId: att.id,
          quizId: quiz.id,
          spaceId: quiz.spaceId || DEFAULT_SPACE_ID,
          quizTitle: quiz.title,
          subject: quiz.subject,
          mode: att.mode,
          completedAt: att.completedAt,
          correct: ev.correct,
          total: ev.total,
          accuracyPct: ev.accuracyPct,
          maxStreak: ev.maxStreak
        };
      });

    return {
      totalQuizzes: quizzes.length,
      totalAttempts: completed.length,
      totalAnswered,
      overallAccuracyPct: totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0,
      bestStreak,
      weakTopics,
      topicMastery,
      recentAttempts
    };
  }

  function buildStatsBySpace(state) {
    /** @type {Record<string, ReturnType<typeof buildStatsForQuizzes>>} */
    const map = {};
    for (const sp of state.spaces) {
      const spaceQuizzes = state.quizzes.filter((q) => (q.spaceId || DEFAULT_SPACE_ID) === sp.id);
      map[sp.id] = buildStatsForQuizzes(spaceQuizzes, state.attempts);
    }
    return map;
  }

  function buildSpacesSummary(state, statsBySpace) {
    return state.spaces.map((sp) => {
      const spStats = statsBySpace[sp.id] || buildStatsForQuizzes([], []);
      return {
        ...sp,
        quizCount: spStats.totalQuizzes,
        completedAttempts: spStats.totalAttempts,
        accuracyPct: spStats.overallAccuracyPct
      };
    });
  }

  function buildSnapshot(state, { quizId, title, strict = false } = {}) {
    const stats = buildStatsForQuizzes(state.quizzes, state.attempts);
    const statsBySpace = buildStatsBySpace(state);
    const spaces = buildSpacesSummary(state, statsBySpace);
    const library = buildLibrarySummary(state);

    if (state.quizzes.length === 0) {
      return {
        activeQuiz: null,
        activeAttempt: null,
        notFound: Boolean(strict && (quizId || title)),
        spaces,
        library,
        stats,
        statsBySpace
      };
    }

    let activeQuiz = null;
    if (quizId) {
      activeQuiz = state.quizzes.find((q) => q.id === quizId) || null;
      if (!activeQuiz && strict) {
        return {
          activeQuiz: null,
          activeAttempt: null,
          notFound: true,
          spaces,
          library,
          stats,
          statsBySpace
        };
      }
    } else if (title && String(title).trim()) {
      const needle = String(title).trim().toLowerCase();
      const sorted = [...state.quizzes].sort(
        (a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0)
      );
      activeQuiz = sorted.find((q) => q.title.trim().toLowerCase() === needle) || null;
      if (!activeQuiz && strict) {
        return {
          activeQuiz: null,
          activeAttempt: null,
          notFound: true,
          spaces,
          library,
          stats,
          statsBySpace
        };
      }
    }

    if (!activeQuiz) {
      activeQuiz = state.quizzes.find((q) => q.id === state.activeQuizId) || state.quizzes[0];
    }

    let activeAttempt = findLatestAttempt(state, activeQuiz.id);

    if (!activeAttempt) {
      activeAttempt = createFreshAttempt(activeQuiz);
      state.attempts.push(activeAttempt);
      saveState(state);
    }

    return {
      activeQuiz,
      activeAttempt,
      notFound: false,
      spaces,
      library,
      stats,
      statsBySpace
    };
  }

  return {
    getSnapshot({ quizId, title, strict = false } = {}) {
      const state = loadState();
      return buildSnapshot(state, { quizId, title, strict });
    },

    listSpaces() {
      const state = loadState();
      const statsBySpace = buildStatsBySpace(state);
      return buildSpacesSummary(state, statsBySpace);
    },

    createSpace(rawInput) {
      const state = loadState();
      const color = rawInput?.color || SPACE_COLORS[state.spaces.length % SPACE_COLORS.length];
      const normalized = normalizeSpaceInput({ ...rawInput, color, isDefault: false });
      const needle = normalized.name.toLowerCase();
      if (state.spaces.some((s) => s.name.trim().toLowerCase() === needle)) {
        throw new Error(`Space "${normalized.name}" already exists.`);
      }
      state.spaces.push(normalized);
      saveState(state);
      return {
        createdSpace: normalized,
        ...buildSnapshot(state)
      };
    },

    updateSpace(spaceId, patch = {}) {
      const state = loadState();
      const target = state.spaces.find((s) => s.id === spaceId);
      if (!target) {
        throw new Error(`Space "${spaceId}" was not found.`);
      }

      const nextName = patch.name !== undefined ? String(patch.name).trim().slice(0, 48) : target.name;
      if (!nextName) {
        throw new Error('Space name is required.');
      }

      const needle = nextName.toLowerCase();
      if (state.spaces.some((s) => s.id !== spaceId && s.name.trim().toLowerCase() === needle)) {
        throw new Error(`Space "${nextName}" already exists.`);
      }

      target.name = nextName;
      if (patch.color && /^#[0-9a-fA-F]{6}$/.test(String(patch.color).trim())) {
        target.color = String(patch.color).trim();
      }
      if (patch.description !== undefined) {
        target.description = String(patch.description).trim().slice(0, 160);
      }
      target.updatedAt = new Date().toISOString();
      saveState(state);

      return buildSnapshot(state);
    },

    deleteSpace(spaceId) {
      const state = loadState();
      if (spaceId === DEFAULT_SPACE_ID) {
        throw new Error('Default General space cannot be deleted.');
      }
      const exists = state.spaces.some((s) => s.id === spaceId);
      if (!exists) {
        throw new Error(`Space "${spaceId}" was not found.`);
      }

      for (const quiz of state.quizzes) {
        if (quiz.spaceId === spaceId) {
          quiz.spaceId = DEFAULT_SPACE_ID;
        }
      }
      state.spaces = state.spaces.filter((s) => s.id !== spaceId);
      saveState(state);

      return buildSnapshot(state);
    },

    moveQuiz(quizId, spaceId) {
      const state = loadState();
      const quiz = state.quizzes.find((q) => q.id === quizId);
      if (!quiz) {
        throw new Error(`Quiz "${quizId}" was not found.`);
      }
      const targetSpace = state.spaces.find((s) => s.id === spaceId);
      if (!targetSpace) {
        throw new Error(`Space "${spaceId}" was not found.`);
      }
      quiz.spaceId = targetSpace.id;
      quiz.updatedAt = new Date().toISOString();
      saveState(state);

      return buildSnapshot(state, { quizId: quiz.id, strict: true });
    },

    createQuiz(rawInput, { activate = true, modeOverride } = {}) {
      const state = loadState();
      const targetSpace = resolveOrCreateSpace(state, {
        spaceId: rawInput?.spaceId,
        space: rawInput?.space
      });
      const normalized = normalizeQuizInput({
        ...rawInput,
        spaceId: targetSpace.id
      });

      const existingIdx = state.quizzes.findIndex((q) => q.id === normalized.id);
      if (existingIdx >= 0) {
        state.quizzes[existingIdx] = normalized;
      } else {
        state.quizzes.push(normalized);
      }

      if (activate) {
        state.activeQuizId = normalized.id;
      }

      const freshAttempt = createFreshAttempt(normalized, {
        mode: modeOverride || normalized.defaultMode,
        shuffleQuestions: normalized.shuffleQuestions,
        shuffleOptions: normalized.shuffleOptions
      });
      state.attempts.push(freshAttempt);
      saveState(state);

      return buildSnapshot(state, { quizId: normalized.id, strict: true });
    },

    selectQuiz(quizId, {
      startFresh = false,
      mode,
      onlyWrongFromAttemptId,
      shuffleQuestions,
      shuffleOptions
    } = {}) {
      const state = loadState();
      const quiz = state.quizzes.find((q) => q.id === quizId);
      if (!quiz) {
        throw new Error(`Quiz "${quizId}" was not found.`);
      }

      state.activeQuizId = quiz.id;

      let onlyQuestionIds = null;
      if (onlyWrongFromAttemptId) {
        const sourceAttempt = state.attempts.find((a) => a.id === onlyWrongFromAttemptId && a.quizId === quiz.id);
        if (sourceAttempt) {
          const ev = evaluateAttempt(quiz, sourceAttempt);
          if (ev.wrongQuestionIds.length > 0) {
            onlyQuestionIds = ev.wrongQuestionIds;
          }
        }
      }

      const existingInProgress = (!startFresh && !onlyQuestionIds)
        ? findLatestAttempt(state, quiz.id, { onlyInProgress: true })
        : null;

      if (existingInProgress && (!mode || existingInProgress.mode === mode)) {
        saveState(state);
        return buildSnapshot(state, { quizId: quiz.id, strict: true });
      }

      const freshAttempt = createFreshAttempt(quiz, {
        mode: mode || quiz.defaultMode,
        onlyQuestionIds,
        shuffleQuestions: shuffleQuestions ?? quiz.shuffleQuestions,
        shuffleOptions: shuffleOptions ?? quiz.shuffleOptions,
        remedialOfAttemptId: onlyQuestionIds ? onlyWrongFromAttemptId : null
      });
      state.attempts.push(freshAttempt);
      saveState(state);

      return buildSnapshot(state, { quizId: quiz.id, strict: true });
    },

    saveAttempt(quizId, attemptPayload, { updateActive = true } = {}) {
      const state = loadState();
      const quiz = state.quizzes.find((q) => q.id === quizId);
      if (!quiz) {
        throw new Error(`Quiz "${quizId}" was not found.`);
      }
      if (!attemptPayload || typeof attemptPayload !== 'object' || !attemptPayload.id) {
        throw new Error('Attempt payload must include an attempt id.');
      }

      const validQuestionIds = new Set(quiz.questions.map((q) => q.id));
      const cleanQuestionIds = Array.isArray(attemptPayload.questionIds)
        ? attemptPayload.questionIds.filter((id) => validQuestionIds.has(id))
        : quiz.questions.map((q) => q.id);

      const cleanAttempt = {
        id: String(attemptPayload.id),
        quizId: quiz.id,
        mode: attemptPayload.mode === 'exam' ? 'exam' : 'practice',
        startedAt: attemptPayload.startedAt || new Date().toISOString(),
        completedAt: attemptPayload.completedAt || null,
        currentIndex: Math.max(0, Math.min(Number(attemptPayload.currentIndex) || 0, Math.max(0, cleanQuestionIds.length - 1))),
        questionIds: cleanQuestionIds.length > 0 ? cleanQuestionIds : quiz.questions.map((q) => q.id),
        optionOrders: attemptPayload.optionOrders && typeof attemptPayload.optionOrders === 'object' ? attemptPayload.optionOrders : {},
        answers: attemptPayload.answers && typeof attemptPayload.answers === 'object' ? attemptPayload.answers : {},
        flags: attemptPayload.flags && typeof attemptPayload.flags === 'object' ? attemptPayload.flags : {},
        hintsUsed: attemptPayload.hintsUsed && typeof attemptPayload.hintsUsed === 'object' ? attemptPayload.hintsUsed : {},
        timeSpentSec: Math.max(0, Number(attemptPayload.timeSpentSec) || 0),
        remedialOfAttemptId: attemptPayload.remedialOfAttemptId || null
      };

      const idx = state.attempts.findIndex((a) => a.id === cleanAttempt.id);
      if (idx >= 0) {
        state.attempts[idx] = cleanAttempt;
      } else {
        state.attempts.push(cleanAttempt);
      }

      quiz.updatedAt = new Date().toISOString();
      if (updateActive) {
        state.activeQuizId = quiz.id;
      }
      saveState(state);

      return buildSnapshot(state, { quizId: quiz.id, strict: true });
    },

    deleteQuiz(quizId) {
      const state = loadState();
      const exists = state.quizzes.some((q) => q.id === quizId);
      if (!exists) {
        throw new Error(`Quiz "${quizId}" was not found.`);
      }

      state.quizzes = state.quizzes.filter((q) => q.id !== quizId);
      state.attempts = state.attempts.filter((a) => a.quizId !== quizId);
      if (state.activeQuizId === quizId) {
        state.activeQuizId = state.quizzes[0]?.id ?? null;
      }
      saveState(state);

      return buildSnapshot(state, { quizId: state.activeQuizId });
    },

    listQuizzes({ subject, space, spaceId, limit = 25 } = {}) {
      const state = loadState();
      let resolvedSpaceId = null;
      if (spaceId) {
        resolvedSpaceId = spaceId;
      } else if (space && typeof space === 'string' && space.trim()) {
        const needle = space.trim().toLowerCase();
        const found = state.spaces.find((s) => s.name.trim().toLowerCase() === needle);
        resolvedSpaceId = found ? found.id : '__NO_MATCH__';
      }

      let library = buildLibrarySummary(state);
      if (resolvedSpaceId) {
        library = library.filter((q) => q.spaceId === resolvedSpaceId);
      }
      if (subject && typeof subject === 'string') {
        const needle = subject.trim().toLowerCase();
        library = library.filter((q) => q.subject.toLowerCase().includes(needle));
      }

      const statsBySpace = buildStatsBySpace(state);
      const scopedQuizzes = resolvedSpaceId
        ? state.quizzes.filter((q) => (q.spaceId || DEFAULT_SPACE_ID) === resolvedSpaceId)
        : state.quizzes;
      const scopedStats = buildStatsForQuizzes(scopedQuizzes, state.attempts);

      return {
        activeQuizId: state.activeQuizId,
        spaceId: resolvedSpaceId,
        spaces: buildSpacesSummary(state, statsBySpace),
        quizzes: library.slice(0, Math.max(1, limit)),
        weakTopics: scopedStats.weakTopics,
        overallAccuracyPct: scopedStats.overallAccuracyPct
      };
    },

    getReview(quizId) {
      const state = loadState();
      if (state.quizzes.length === 0) {
        return {
          quizId: null,
          spaceId: null,
          title: '',
          subject: '',
          hasAttempt: false,
          missedQuestions: [],
          flaggedQuestions: []
        };
      }

      const targetId = quizId && state.quizzes.some((q) => q.id === quizId)
        ? quizId
        : state.activeQuizId;
      const quiz = state.quizzes.find((q) => q.id === targetId) || state.quizzes[0];
      const latestAttempt = findLatestAttempt(state, quiz.id);

      if (!latestAttempt) {
        return {
          quizId: quiz.id,
          spaceId: quiz.spaceId || DEFAULT_SPACE_ID,
          title: quiz.title,
          subject: quiz.subject,
          hasAttempt: false,
          missedQuestions: [],
          flaggedQuestions: []
        };
      }

      const evaluation = evaluateAttempt(quiz, latestAttempt);
      const qMap = new Map(quiz.questions.map((q) => [q.id, q]));
      const missedQuestions = [];
      const flaggedQuestions = [];

      for (const qId of latestAttempt.questionIds) {
        const q = qMap.get(qId);
        if (!q) continue;
        const userAnswer = latestAttempt.answers?.[qId];
        const answered = hasAnswerValue(q, userAnswer);
        const correct = answered ? isAnswerCorrect(q, userAnswer) : false;
        const isFlagged = Boolean(latestAttempt.flags?.[qId]);

        const detail = {
          id: q.id,
          topic: q.topic,
          type: q.type,
          question: q.question,
          options: q.options,
          correctAnswer: q.answer,
          userAnswer: userAnswer ?? null,
          explanation: q.explanation
        };

        if ((answered && !correct) || (latestAttempt.completedAt && !answered)) {
          missedQuestions.push(detail);
        }
        if (isFlagged) {
          flaggedQuestions.push(detail);
        }
      }

      return {
        quizId: quiz.id,
        spaceId: quiz.spaceId || DEFAULT_SPACE_ID,
        title: quiz.title,
        subject: quiz.subject,
        hasAttempt: true,
        attemptId: latestAttempt.id,
        mode: latestAttempt.mode,
        completedAt: latestAttempt.completedAt,
        evaluation,
        missedQuestions,
        flaggedQuestions
      };
    }
  };
}
