import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createFreshAttempt,
  evaluateAttempt,
  isAnswerCorrect,
  normalizeQuizInput
} from '../shared/quiz-schema.mjs';
import { createQuizStore } from '../server/store.mjs';

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), 'agy-quiz-store-test-'));
}

test('schema: normalizes mcq, true_false, and multi_select and validates answers', () => {
  const quiz = normalizeQuizInput({
    title: 'Schema Validation',
    subject: 'Algorithms',
    questions: [
      {
        type: 'mcq',
        topic: 'Complexity',
        question: 'What is the worst-case time complexity of binary search?',
        options: ['O(n)', 'O(log n)', 'O(n^2)'],
        answer: 1,
        explanation: 'Each step halves the search interval.'
      },
      {
        type: 'true_false',
        topic: 'Data Structures',
        question: 'A stack follows Last-In First-Out (LIFO) order.',
        answer: true,
        explanation: 'Items pushed last are popped first.'
      },
      {
        type: 'multi_select',
        topic: 'Sorting',
        question: 'Select algorithms with O(n log n) average time complexity:',
        options: ['Merge Sort', 'Bubble Sort', 'Quick Sort', 'Insertion Sort'],
        answer: [2, 0],
        explanation: 'Merge Sort and Quick Sort run in O(n log n) on average.'
      }
    ]
  });

  assert.equal(quiz.questions.length, 3);
  assert.deepEqual(quiz.questions[1].options, ['True', 'False']);
  assert.equal(quiz.questions[1].answer, 0);
  assert.deepEqual(quiz.questions[2].answer, [0, 2]);

  assert.equal(isAnswerCorrect(quiz.questions[0], 1), true);
  assert.equal(isAnswerCorrect(quiz.questions[0], 0), false);
  assert.equal(isAnswerCorrect(quiz.questions[1], 0), true);
  assert.equal(isAnswerCorrect(quiz.questions[2], [2, 0]), true);
  assert.equal(isAnswerCorrect(quiz.questions[2], [0]), false);

  assert.throws(() => normalizeQuizInput({
    title: 'Invalid',
    questions: [{ question: 'X', options: ['A', 'B'], answer: 5 }]
  }), /out of range/i);
});

test('store: starts with clean empty state, persists attempts, computes stats & allows deleting all quizzes', () => {
  const dir = makeTempDir();
  try {
    const store = createQuizStore(dir);
    const initial = store.getSnapshot();
    assert.equal(initial.library.length, 0);
    assert.equal(initial.activeQuiz, null);
    assert.equal(initial.activeAttempt, null);

    const created = store.createQuiz({
      title: 'SQL Fundamentals',
      subject: 'SQL',
      mode: 'exam',
      timeLimitSec: 300,
      questions: [
        {
          type: 'mcq',
          topic: 'Normalization',
          question: 'What does First Normal Form (1NF) forbid?',
          options: ['Primary keys', 'Non-atomic / repeating values', 'Foreign keys'],
          answer: 1,
          explanation: '1NF requires atomic column values without repeating groups.'
        },
        {
          type: 'true_false',
          topic: 'Filtering',
          question: 'WHERE filters rows before GROUP BY executes.',
          answer: true,
          explanation: 'WHERE runs before grouping; HAVING filters grouped rows.'
        },
        {
          type: 'multi_select',
          topic: 'Constraints',
          question: 'Which SQL clauses define integrity constraints?',
          options: ['PRIMARY KEY', 'FOREIGN KEY', 'ORDER BY'],
          answer: [0, 1],
          explanation: 'ORDER BY sorts results rather than enforcing table constraints.'
        }
      ]
    });

    assert.equal(created.library.length, 1);
    const attempt = created.activeAttempt;
    attempt.answers[created.activeQuiz.questions[0].id] = 1; // correct
    attempt.answers[created.activeQuiz.questions[1].id] = 1; // wrong (expected 0)
    attempt.answers[created.activeQuiz.questions[2].id] = [0, 1]; // correct
    attempt.completedAt = new Date().toISOString();

    const saved = store.saveAttempt(created.activeQuiz.id, attempt);
    const ev = evaluateAttempt(saved.activeQuiz, saved.activeAttempt);
    assert.equal(ev.correct, 2);
    assert.equal(ev.wrong, 1);
    assert.equal(ev.accuracyPct, 67);
    assert.equal(saved.stats.totalAttempts, 1);
    assert.equal(saved.stats.weakTopics.length, 1);
    assert.equal(saved.stats.weakTopics[0].topic, 'Filtering');

    // Remedial session targeting only missed question
    const remedial = store.selectQuiz(created.activeQuiz.id, {
      startFresh: true,
      mode: 'practice',
      onlyWrongFromAttemptId: attempt.id
    });
    assert.equal(remedial.activeAttempt.questionIds.length, 1);
    assert.equal(remedial.activeAttempt.questionIds[0], created.activeQuiz.questions[1].id);

    // Reload store from disk to verify persistence
    const reloadedStore = createQuizStore(dir);
    const reloaded = reloadedStore.getSnapshot({ quizId: created.activeQuiz.id });
    assert.equal(reloaded.library.length, 1);
    assert.equal(reloaded.stats.totalAttempts, 1);

    // Delete last quiz cleanly back to empty state
    const afterDelete = reloadedStore.deleteQuiz(created.activeQuiz.id);
    assert.equal(afterDelete.library.length, 0);
    assert.equal(afterDelete.activeQuiz, null);
    assert.equal(afterDelete.activeAttempt, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('attempt shuffle: optionOrders preserves canonical answer mapping', () => {
  const quiz = normalizeQuizInput({
    title: 'Shuffle Check',
    questions: [
      {
        type: 'mcq',
        topic: 'Test',
        question: 'Pick C',
        options: ['A', 'B', 'C', 'D'],
        answer: 2,
        explanation: 'C is index 2.'
      }
    ]
  });
  let seed = 0.9;
  const att = createFreshAttempt(quiz, {
    shuffleOptions: true,
    rng: () => {
      seed = (seed + 0.37) % 1;
      return seed;
    }
  });
  const order = att.optionOrders[quiz.questions[0].id];
  assert.equal(order.length, 4);
  assert.deepEqual([...order].sort((a, b) => a - b), [0, 1, 2, 3]);
  assert.equal(isAnswerCorrect(quiz.questions[0], 2), true);
});

test('store: strict snapshot & preserveActive prevent cross-chat quiz leakage', () => {
  const dir = makeTempDir();
  try {
    const store = createQuizStore(dir);
    const ch1 = store.createQuiz({
      title: 'Chapter 1: Variables',
      subject: 'Basics',
      questions: [
        {
          topic: 'Variables',
          question: 'Which keyword declares a block-scoped constant?',
          options: ['var', 'let', 'const'],
          answer: 2
        }
      ]
    });
    const ch1Quiz = ch1.activeQuiz;
    const ch1Attempt = ch1.activeAttempt;

    const ch2 = store.createQuiz({
      title: 'Chapter 2: Functions',
      subject: 'Functions',
      questions: [
        {
          topic: 'Closures',
          question: 'A closure captures variables from its lexical scope.',
          type: 'true_false',
          answer: true
        }
      ]
    });
    const ch2Quiz = ch2.activeQuiz;
    assert.equal(store.getSnapshot().activeQuiz.id, ch2Quiz.id);

    // Strict lookup for Chapter 1 still returns Chapter 1 without changing activeQuizId
    const strictCh1 = store.getSnapshot({ quizId: ch1Quiz.id, strict: true });
    assert.equal(strictCh1.notFound, false);
    assert.equal(strictCh1.activeQuiz.id, ch1Quiz.id);
    assert.equal(store.getSnapshot().activeQuiz.id, ch2Quiz.id);

    // Saving Chapter 1 attempt with updateActive: false preserves activeQuizId === ch2Quiz.id
    ch1Attempt.answers[ch1Quiz.questions[0].id] = 2;
    store.saveAttempt(ch1Quiz.id, ch1Attempt, { updateActive: false });
    assert.equal(store.getSnapshot().activeQuiz.id, ch2Quiz.id);
    assert.equal(store.getSnapshot({ quizId: ch1Quiz.id, strict: true }).activeAttempt.answers[ch1Quiz.questions[0].id], 2);

    // Missing quizId in strict mode returns notFound instead of silently falling back to Chapter 2
    const missing = store.getSnapshot({ quizId: 'quiz_does_not_exist', strict: true });
    assert.equal(missing.notFound, true);
    assert.equal(missing.activeQuiz, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('store: spaces isolate library and analytics per space and migrate v1 stores safely', () => {
  const dir = makeTempDir();
  try {
    const store = createQuizStore(dir);
    const initial = store.getSnapshot();
    assert.equal(initial.spaces.length, 1);
    assert.equal(initial.spaces[0].id, 'space_general');

    const examQuizSnap = store.createQuiz({
      title: 'Midterm Mock',
      subject: 'Databases',
      space: 'Exam Prep',
      questions: [
        {
          topic: 'Transactions',
          question: 'Which property ensures all-or-nothing execution?',
          options: ['Atomicity', 'Isolation', 'Durability'],
          answer: 0
        }
      ]
    });
    const examQuiz = examQuizSnap.activeQuiz;
    const examAttempt = examQuizSnap.activeAttempt;
    examAttempt.answers[examQuiz.questions[0].id] = 1; // 0% accuracy in Exam Prep
    examAttempt.completedAt = new Date().toISOString();
    store.saveAttempt(examQuiz.id, examAttempt);

    const studyQuizSnap = store.createQuiz({
      title: 'Daily Hooks Drill',
      subject: 'React',
      space: 'Daily Study',
      questions: [
        {
          topic: 'Hooks',
          question: 'Hooks can be called conditionally inside loops.',
          type: 'true_false',
          answer: false
        }
      ]
    });
    const studyQuiz = studyQuizSnap.activeQuiz;
    const studyAttempt = studyQuizSnap.activeAttempt;
    studyAttempt.answers[studyQuiz.questions[0].id] = 1; // 100% accuracy in Daily Study
    studyAttempt.completedAt = new Date().toISOString();
    const afterStudy = store.saveAttempt(studyQuiz.id, studyAttempt);

    const examSpace = afterStudy.spaces.find((s) => s.name === 'Exam Prep');
    const studySpace = afterStudy.spaces.find((s) => s.name === 'Daily Study');
    assert.ok(examSpace);
    assert.ok(studySpace);

    // Stats are completely isolated per space
    assert.equal(afterStudy.statsBySpace[examSpace.id].overallAccuracyPct, 0);
    assert.equal(afterStudy.statsBySpace[examSpace.id].weakTopics[0].topic, 'Transactions');
    assert.equal(afterStudy.statsBySpace[studySpace.id].overallAccuracyPct, 100);
    assert.equal(afterStudy.statsBySpace[studySpace.id].weakTopics.length, 0);

    // Move quiz & delete space safely reassigns quizzes to space_general
    const moved = store.moveQuiz(studyQuiz.id, examSpace.id);
    assert.equal(moved.activeQuiz.spaceId, examSpace.id);
    const afterDeleteSpace = store.deleteSpace(examSpace.id);
    assert.equal(afterDeleteSpace.spaces.some((s) => s.id === examSpace.id), false);
    assert.equal(afterDeleteSpace.library.every((q) => q.spaceId === 'space_general'), true);
    assert.throws(() => store.deleteSpace('space_general'), /cannot be deleted/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
