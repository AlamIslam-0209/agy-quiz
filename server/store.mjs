import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  createFreshAttempt,
  evaluateAttempt,
  hasAnswerValue,
  isAnswerCorrect,
  normalizeQuizInput
} from '../shared/quiz-schema.mjs';
import { readJsonSafe, writeJsonAtomic } from './atomic-fs.mjs';

const MAX_ATTEMPTS = 60;

/**
 * Create a persistent local store for quizzes and user attempts.
 * Starts clean (empty state) on first launch with no hardcoded personal data.
 * @param {string} dataDir
 */
export function createQuizStore(dataDir) {
  const storePath = join(dataDir, 'store.json');

  function loadState() {
    if (!existsSync(storePath)) {
      const initialState = {
        version: 1,
        activeQuizId: null,
        quizzes: [],
        attempts: []
      };
      writeJsonAtomic(storePath, initialState);
      return initialState;
    }

    const parsed = readJsonSafe(storePath, null);
    if (!parsed || !Array.isArray(parsed.quizzes)) {
      const resetState = {
        version: 1,
        activeQuizId: null,
        quizzes: [],
        attempts: []
      };
      writeJsonAtomic(storePath, resetState);
      return resetState;
    }

    return {
      version: 1,
      activeQuizId: parsed.activeQuizId || (parsed.quizzes[0]?.id ?? null),
      quizzes: parsed.quizzes,
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts : []
    };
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

    writeJsonAtomic(storePath, state);
    return state;
  }

  function findLatestAttempt(state, quizId, { onlyInProgress = false } = {}) {
    const candidates = state.attempts
      .filter((a) => a.quizId === quizId && (!onlyInProgress || !a.completedAt))
      .sort((a, b) => Date.parse(b.startedAt || 0) - Date.parse(a.startedAt || 0));
    return candidates[0] || null;
  }

  function buildLibrarySummary(state) {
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

      return {
        id: quiz.id,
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

  function buildGlobalStats(state) {
    const quizMap = new Map(state.quizzes.map((q) => [q.id, q]));
    const completed = state.attempts.filter((a) => a.completedAt && quizMap.has(a.quizId));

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
      totalQuizzes: state.quizzes.length,
      totalAttempts: completed.length,
      totalAnswered,
      overallAccuracyPct: totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0,
      bestStreak,
      weakTopics,
      topicMastery,
      recentAttempts
    };
  }

  function buildSnapshot(state, { quizId, title, strict = false } = {}) {
    if (state.quizzes.length === 0) {
      return {
        activeQuiz: null,
        activeAttempt: null,
        notFound: Boolean(strict && (quizId || title)),
        library: [],
        stats: buildGlobalStats(state)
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
          library: buildLibrarySummary(state),
          stats: buildGlobalStats(state)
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
          library: buildLibrarySummary(state),
          stats: buildGlobalStats(state)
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
      library: buildLibrarySummary(state),
      stats: buildGlobalStats(state)
    };
  }

  return {
    getSnapshot({ quizId, title, strict = false } = {}) {
      const state = loadState();
      return buildSnapshot(state, { quizId, title, strict });
    },

    createQuiz(rawInput, { activate = true, modeOverride } = {}) {
      const state = loadState();
      const normalized = normalizeQuizInput(rawInput);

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

      return buildSnapshot(state, { quizId: normalized.id });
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
        return buildSnapshot(state, { quizId: quiz.id });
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

      return buildSnapshot(state, { quizId: quiz.id });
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

    listQuizzes({ subject, limit = 25 } = {}) {
      const state = loadState();
      let library = buildLibrarySummary(state);
      if (subject && typeof subject === 'string') {
        const needle = subject.trim().toLowerCase();
        library = library.filter((q) => q.subject.toLowerCase().includes(needle));
      }
      const stats = buildGlobalStats(state);
      return {
        activeQuizId: state.activeQuizId,
        quizzes: library.slice(0, Math.max(1, limit)),
        weakTopics: stats.weakTopics,
        overallAccuracyPct: stats.overallAccuracyPct
      };
    },

    getReview(quizId) {
      const state = loadState();
      if (state.quizzes.length === 0) {
        return {
          quizId: null,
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
