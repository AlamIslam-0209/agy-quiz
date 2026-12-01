import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from '@modelcontextprotocol/ext-apps';
import {
  DEFAULT_SPACE_ID,
  SPACE_COLORS,
  evaluateAttempt,
  hasAnswerValue,
  isAnswerCorrect
} from '../../shared/quiz-schema.mjs';
import { detectLocale, t } from './i18n.js';
import { svgIcon } from './icons.js';
import { buildCodeBlock, renderInlineText } from './syntax.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const uiState = {
  locale: detectLocale(),
  localeOverridden: false,
  snapshot: null,
  surfaceHint: null, // 'inline' | 'tab'
  activeView: 'play', // 'play' | 'library' | 'stats' | 'create'
  activeSpaceId: 'all', // 'all' | spaceId
  spaceForm: null, // null | { mode: 'create' | 'edit', spaceId?: string, name: string, color: string }
  pendingDeleteSpaceId: null,
  statsSubjectFilter: null,
  boundQuizId: null,
  hasToolResult: false,
  pendingToolInput: null,
  bootstrapSeq: 0,
  dirtyLocalAttempt: false,
  showSummary: false,
  showHint: false,
  showInlineLibrary: false,
  showPaneMap: false,
  multiDrafts: {}, // { [questionId]: number[] }
  capabilities: { canMessage: false, canUpdateContext: false },
  searchQuery: '',
  subjectFilter: null,
  pendingDeleteId: null,
  createMode: 'form', // 'form' | 'json'
  jsonDraft: '',
  jsonError: '',
  formDraft: createEmptyFormDraft(),
  toast: null
};

let toastTimer = null;
let saveTimer = null;
let saveInFlight = false;
let saveQueued = false;
let lastSurface = '';
let lastWideRail = window.innerWidth >= 1140;

const tr = (key, vars) => t(uiState.locale, key, vars);

function createEmptyFormDraft() {
  return {
    title: '',
    subject: '',
    spaceId: '',
    description: '',
    difficulty: 'medium',
    mode: 'practice',
    timeLimitMin: 0,
    questions: [createBlankQuestionDraft()]
  };
}

function createBlankQuestionDraft() {
  return {
    type: 'mcq',
    topic: '',
    question: '',
    code: '',
    language: '',
    options: ['', '', '', ''],
    answer: 0,
    multiAnswers: [0],
    hint: '',
    explanation: ''
  };
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') {
      node.className = v;
    } else if (k === 'style' && typeof v === 'object') {
      Object.assign(node.style, v);
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'disabled' || k === 'checked' || k === 'selected') {
      node[k] = Boolean(v);
    } else if (k === 'value') {
      node.value = v;
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' || typeof child === 'number'
      ? document.createTextNode(String(child))
      : child);
  }
  return node;
}

function showToast(text, isError = false) {
  uiState.toast = { text, isError };
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    uiState.toast = null;
    render();
  }, 2600);
  render();
}

async function copyText(text, btnEl) {
  try {
    await navigator.clipboard.writeText(text);
    if (btnEl) {
      const prev = btnEl.textContent;
      btnEl.textContent = tr('copied');
      setTimeout(() => {
        btnEl.textContent = prev;
      }, 1400);
    }
  } catch {
    showToast(tr('copyError'), true);
  }
}

function toggleLocale() {
  uiState.localeOverridden = true;
  uiState.locale = uiState.locale === 'en' ? 'id' : 'en';
  document.documentElement.lang = uiState.locale;
  render();
}

function renderLocaleButton() {
  return el(
    'button',
    {
      type: 'button',
      className: 'locale-toggle',
      title: tr('langToggleTitle'),
      'aria-label': tr('langToggleTitle'),
      'aria-pressed': String(uiState.locale === 'id'),
      onClick: toggleLocale
    },
    uiState.locale.toUpperCase()
  );
}

function computeSurfaceMode() {
  if (uiState.surfaceHint === 'inline') return 'inline';
  return window.innerWidth >= 900 ? 'studio-wide' : 'studio-pane';
}

function applyHostContext(ctx) {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.dataset.theme = ctx.theme;
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
  if (!uiState.localeOverridden && ctx.locale) {
    uiState.locale = detectLocale(ctx.locale);
    document.documentElement.lang = uiState.locale;
  }
  if (!uiState.surfaceHint && ctx.containerDimensions?.maxHeight) {
    uiState.surfaceHint = 'inline';
  }
}

const app = new App({ name: 'Antigravity Quiz Studio', version: '0.3.0' }, {});

function getSpaces(snap) {
  return Array.isArray(snap?.spaces) ? snap.spaces : [];
}

function findSpace(snap, spaceId) {
  const spaces = getSpaces(snap);
  return spaces.find((s) => s.id === spaceId) || spaces.find((s) => s.id === DEFAULT_SPACE_ID) || spaces[0] || null;
}

function displaySpaceName(space) {
  if (!space) return tr('defaultSpaceName');
  if (space.id === DEFAULT_SPACE_ID && space.name === 'General') return tr('defaultSpaceName');
  return space.name;
}

function setActiveSpace(spaceId) {
  uiState.activeSpaceId = spaceId || 'all';
  uiState.subjectFilter = null;
  uiState.statsSubjectFilter = null;
  render();
}

function openCreateSpaceForm() {
  const count = getSpaces(uiState.snapshot).length;
  uiState.spaceForm = {
    mode: 'create',
    name: '',
    color: SPACE_COLORS[count % SPACE_COLORS.length]
  };
  render();
}

function openEditSpaceForm(space) {
  uiState.spaceForm = {
    mode: 'edit',
    spaceId: space.id,
    name: space.name,
    color: space.color || SPACE_COLORS[0]
  };
  render();
}

async function submitSpaceForm() {
  const form = uiState.spaceForm;
  if (!form) return;
  const name = form.name.trim();
  if (!name) return;
  try {
    if (form.mode === 'edit' && form.spaceId) {
      const snap = await callServerTool('quiz_app_update_space', {
        spaceId: form.spaceId,
        name,
        color: form.color
      });
      uiState.spaceForm = null;
      if (snap && Array.isArray(snap.library)) ingestSnapshot(snap, { resetViewFlags: false });
      showToast(tr('spaceUpdated'));
    } else {
      const res = await callServerTool('quiz_app_create_space', {
        name,
        color: form.color
      });
      uiState.spaceForm = null;
      if (res?.createdSpace?.id) {
        uiState.activeSpaceId = res.createdSpace.id;
      }
      if (res && Array.isArray(res.library)) ingestSnapshot(res, { resetViewFlags: false });
      showToast(tr('spaceCreated'));
    }
  } catch (err) {
    showToast(err.message || tr('checkFormError'), true);
  }
}

function renderSpaceEditorInline() {
  const form = uiState.spaceForm;
  if (!form) return null;
  return el(
    'div',
    { className: 'space-editor-inline' },
    el('div', { className: 'mono-label' }, form.mode === 'edit' ? tr('editSpace') : tr('newSpace')),
    el('input', {
      type: 'text',
      className: 'text-input',
      placeholder: tr('spaceNamePlaceholder'),
      value: form.name,
      onInput: (e) => { form.name = e.target.value; },
      onKeydown: (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submitSpaceForm(); }
        if (e.key === 'Escape') { uiState.spaceForm = null; render(); }
      }
    }),
    el(
      'div',
      { className: 'color-swatches' },
      SPACE_COLORS.map((hex) => el('button', {
        type: 'button',
        className: `color-swatch${form.color === hex ? ' active' : ''}`,
        style: { backgroundColor: hex },
        'aria-label': hex,
        onClick: () => { form.color = hex; render(); }
      }))
    ),
    el(
      'div',
      { className: 'footer-actions', style: { marginLeft: 0 } },
      el('button', {
        type: 'button',
        className: 'primary',
        style: { flex: 1 },
        onClick: submitSpaceForm
      }, tr('saveBtn')),
      el('button', {
        type: 'button',
        onClick: () => { uiState.spaceForm = null; render(); }
      }, tr('cancelBtn'))
    )
  );
}

function renderSpaceScopeBar(snap) {
  const spaces = getSpaces(snap);
  const totalCount = snap.library?.length || 0;
  return el(
    'div',
    { className: 'space-scope-bar' },
    el(
      'button',
      {
        type: 'button',
        className: `space-pill${uiState.activeSpaceId === 'all' ? ' active' : ''}`,
        onClick: () => setActiveSpace('all')
      },
      svgIcon('layers', 12),
      `${tr('allSpaces')} (${totalCount})`
    ),
    spaces.map((sp) => el(
      'button',
      {
        type: 'button',
        className: `space-pill${uiState.activeSpaceId === sp.id ? ' active' : ''}`,
        onClick: () => setActiveSpace(sp.id)
      },
      el('span', { className: 'space-dot', style: { backgroundColor: sp.color } }),
      `${displaySpaceName(sp)} (${sp.quizCount ?? 0})`
    )),
    el(
      'button',
      {
        type: 'button',
        className: 'space-pill ghost',
        onClick: openCreateSpaceForm
      },
      svgIcon('plus', 12),
      tr('newSpace')
    )
  );
}

async function syncBoundQuizState(quizId, seq) {
  if (!quizId) return;
  try {
    const fresh = await callServerTool('quiz_app_bootstrap', { quizId, strict: true });
    if (seq !== uiState.bootstrapSeq || !fresh) return;
    if (fresh.notFound || fresh.activeQuiz?.id !== quizId) {
      if (uiState.snapshot && Array.isArray(fresh.library)) {
        uiState.snapshot.library = fresh.library;
        uiState.snapshot.stats = fresh.stats;
        render();
      }
      return;
    }
    if (!uiState.dirtyLocalAttempt) {
      ingestSnapshot(fresh, { resetViewFlags: false });
    } else if (uiState.snapshot) {
      uiState.snapshot.library = fresh.library;
      uiState.snapshot.stats = fresh.stats;
      render();
    }
  } catch {
    // Keep trajectory snapshot if background hydration fails
  }
}

app.ontoolinput = (params) => {
  const args = params?.arguments;
  if (args && typeof args === 'object') {
    uiState.pendingToolInput = args;
    if (args.quizId) {
      uiState.boundQuizId = args.quizId;
    }
  }
  if (!uiState.snapshot) {
    render();
  }
};

app.ontoolresult = (result) => {
  const sc = result?.structuredContent;
  if (!sc || !Array.isArray(sc.library)) return;

  uiState.hasToolResult = true;
  uiState.bootstrapSeq += 1;
  const seq = uiState.bootstrapSeq;
  uiState.dirtyLocalAttempt = false;

  if (sc.surfaceHint === 'inline' || sc.surfaceHint === 'tab') {
    uiState.surfaceHint = sc.surfaceHint;
  }
  if (sc.initialView) {
    uiState.activeView = sc.initialView;
  }

  const targetQuizId = sc.pinnedQuizId || sc.activeQuiz?.id || uiState.boundQuizId || null;
  if (sc.surfaceHint === 'inline' || sc.pinnedQuizId) {
    uiState.boundQuizId = targetQuizId;
  }

  ingestSnapshot(sc, { resetViewFlags: true });

  if (targetQuizId) {
    syncBoundQuizState(targetQuizId, seq);
  }
};

app.ontoolcancelled = () => {
  showToast(tr('cancelledToast'), true);
};

app.onhostcontextchanged = (ctx) => {
  applyHostContext(ctx);
  render();
};

function ingestSnapshot(snapshot, { resetViewFlags = false } = {}) {
  uiState.snapshot = snapshot;
  if (uiState.activeSpaceId !== 'all') {
    const spaces = getSpaces(snapshot);
    if (!spaces.some((s) => s.id === uiState.activeSpaceId)) {
      uiState.activeSpaceId = 'all';
    }
  }
  if (resetViewFlags) {
    uiState.showHint = false;
    uiState.showInlineLibrary = false;
    uiState.showPaneMap = false;
    uiState.showSummary = Boolean(snapshot.activeAttempt?.completedAt);
  } else if (snapshot.activeAttempt?.completedAt) {
    uiState.showSummary = true;
  }
  render();
}

async function callServerTool(name, args = {}) {
  const res = await app.callServerTool({ name, arguments: args });
  if (res?.isError) {
    const msg = res.content?.map((c) => c.text).join(' ') || `Tool ${name} failed`;
    throw new Error(msg);
  }
  return res?.structuredContent;
}

async function flushSave() {
  if (!uiState.snapshot?.activeQuiz || !uiState.snapshot?.activeAttempt) return;
  if (saveInFlight) {
    saveQueued = true;
    return;
  }
  saveInFlight = true;
  saveQueued = false;
  try {
    const updated = await callServerTool('quiz_app_save_attempt', {
      quizId: uiState.snapshot.activeQuiz.id,
      attempt: uiState.snapshot.activeAttempt,
      preserveActive: computeSurfaceMode() === 'inline'
    });
    if (updated && Array.isArray(updated.library)) {
      uiState.snapshot.library = updated.library;
      uiState.snapshot.stats = updated.stats;
    }
  } catch (err) {
    showToast(err.message || tr('saveError'), true);
  } finally {
    saveInFlight = false;
    if (saveQueued) {
      saveQueued = false;
      flushSave();
    }
  }
}

function scheduleSave(immediate = false) {
  if (saveTimer) clearTimeout(saveTimer);
  if (immediate) {
    saveTimer = null;
    flushSave();
    return;
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flushSave();
  }, 200);
}

function getOrderedQuestions(quiz, attempt) {
  const map = new Map(quiz.questions.map((q) => [q.id, q]));
  const ids = attempt?.questionIds?.length ? attempt.questionIds : quiz.questions.map((q) => q.id);
  return ids.map((id) => map.get(id)).filter(Boolean);
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function getTimerText(quiz, attempt) {
  if (attempt.mode === 'exam' && quiz.timeLimitSec > 0) {
    const remaining = Math.max(0, quiz.timeLimitSec - (attempt.timeSpentSec || 0));
    return { text: formatDuration(remaining), urgent: remaining <= 60, isCountdown: true };
  }
  return { text: formatDuration(attempt.timeSpentSec || 0), urgent: false, isCountdown: false };
}

function completeCurrentAttempt() {
  const attempt = uiState.snapshot?.activeAttempt;
  if (!attempt || attempt.completedAt) return;
  uiState.dirtyLocalAttempt = true;
  attempt.completedAt = new Date().toISOString();
  uiState.showSummary = true;
  scheduleSave(true);
  render();
}

async function startQuizSession(quizId, opts = {}) {
  try {
    uiState.boundQuizId = quizId;
    uiState.dirtyLocalAttempt = false;
    const snap = await callServerTool('quiz_app_select', { quizId, ...opts });
    if (snap?.activeQuiz) {
      uiState.multiDrafts = {};
      uiState.activeView = 'play';
      ingestSnapshot(snap, { resetViewFlags: true });
    }
  } catch (err) {
    showToast(err.message || tr('loadError'), true);
  }
}

async function askAiAboutQuestion(quiz, q, userAnswer) {
  if (!uiState.capabilities.canMessage) return;
  const formatChoice = (val) => {
    if (val === null || val === undefined) return tr('notAnswered');
    if (Array.isArray(val)) return val.map((i) => `${LETTERS[i]}. ${q.options[i]}`).join(', ');
    return `${LETTERS[val]}. ${q.options[val]}`;
  };
  const codeBlock = q.code ? `\`\`\`${q.language || ''}\n${q.code}\n\`\`\`` : '';
  const templateLines = tr('askAiPrompt');
  const prompt = templateLines
    .map((line) => line
      .replace('{title}', quiz.title)
      .replace('{topic}', q.topic)
      .replace('{question}', q.question)
      .replace('{codeBlock}', codeBlock)
      .replace('{userChoice}', formatChoice(userAnswer))
      .replace('{correctChoice}', formatChoice(q.answer)))
    .filter(Boolean)
    .join('\n\n');

  try {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: prompt }]
    });
    showToast(tr('askAiSent'));
  } catch (err) {
    showToast(err.message || tr('sendError'), true);
  }
}

async function askAiToReviewMistakes(quiz, attempt, evaluation) {
  if (!uiState.capabilities.canMessage) return;
  const qMap = new Map(quiz.questions.map((q) => [q.id, q]));
  const missedLines = evaluation.wrongQuestionIds.slice(0, 6).map((id, i) => {
    const q = qMap.get(id);
    if (!q) return '';
    return `${i + 1}. [${q.topic}] ${q.question}`;
  }).filter(Boolean);

  const templateLines = tr('reviewPrompt');
  const prompt = templateLines
    .map((line) => line
      .replace('{title}', quiz.title)
      .replace('{subject}', quiz.subject)
      .replace('{correct}', String(evaluation.correct))
      .replace('{total}', String(evaluation.total))
      .replace('{pct}', String(evaluation.accuracyPct))
      .replace('{missedList}', missedLines.join('\n')))
    .filter(Boolean)
    .join('\n\n');

  try {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: prompt }]
    });
    showToast(tr('summarySent'));
  } catch (err) {
    showToast(err.message || tr('sendError'), true);
  }
}

function handleAnswerSelect(q, origIdx) {
  const { activeAttempt } = uiState.snapshot;
  if (!activeAttempt || activeAttempt.completedAt) return;

  const isPractice = activeAttempt.mode === 'practice';
  const alreadyCommitted = hasAnswerValue(q, activeAttempt.answers[q.id]);
  if (isPractice && alreadyCommitted) return;

  uiState.dirtyLocalAttempt = true;

  if (q.type === 'multi_select') {
    const currentList = isPractice
      ? [...(uiState.multiDrafts[q.id] || [])]
      : [...(Array.isArray(activeAttempt.answers[q.id]) ? activeAttempt.answers[q.id] : [])];

    const pos = currentList.indexOf(origIdx);
    if (pos >= 0) currentList.splice(pos, 1);
    else currentList.push(origIdx);
    currentList.sort((a, b) => a - b);

    if (isPractice) {
      uiState.multiDrafts[q.id] = currentList;
    } else {
      activeAttempt.answers[q.id] = currentList;
      scheduleSave(false);
    }
    render();
    return;
  }

  activeAttempt.answers[q.id] = origIdx;
  scheduleSave(false);
  render();
}

function submitMultiSelect(q) {
  const { activeAttempt } = uiState.snapshot;
  if (!activeAttempt || activeAttempt.completedAt) return;
  const draft = uiState.multiDrafts[q.id];
  if (!Array.isArray(draft) || draft.length === 0) {
    showToast(tr('pickOneError'), true);
    return;
  }
  activeAttempt.answers[q.id] = [...draft];
  delete uiState.multiDrafts[q.id];
  scheduleSave(false);
  render();
}

function goToQuestion(idx) {
  const { activeQuiz, activeAttempt } = uiState.snapshot;
  const questions = getOrderedQuestions(activeQuiz, activeAttempt);
  const clamped = Math.max(0, Math.min(idx, questions.length - 1));
  activeAttempt.currentIndex = clamped;
  uiState.showSummary = false;
  uiState.showHint = false;
  scheduleSave(false);
  render();
}

function toggleFlag(qId) {
  const { activeAttempt } = uiState.snapshot;
  if (!activeAttempt) return;
  activeAttempt.flags = activeAttempt.flags || {};
  activeAttempt.flags[qId] = !activeAttempt.flags[qId];
  scheduleSave(false);
  render();
}

function renderEmptyState(surface) {
  const isInline = surface === 'inline';
  return el(
    'div',
    { className: isInline ? 'inline-shell' : 'stage-container' },
    isInline && el(
      'div',
      { className: 'player-header' },
      el('span', { className: 'mono-label' }, tr('studioTitle')),
      renderLocaleButton()
    ),
    el(
      'div',
      { className: 'empty-card' },
      el('div', { className: 'empty-emblem' }, svgIcon('sparkles', 18)),
      el('div', { className: 'empty-title' }, tr('emptyTitle')),
      el('div', { className: 'empty-desc' }, isInline ? tr('emptyBodyInline') : tr('emptyBody')),
      !isInline && el(
        'div',
        { className: 'empty-actions' },
        el(
          'button',
          {
            type: 'button',
            className: 'primary',
            onClick: () => { uiState.createMode = 'form'; uiState.activeView = 'create'; render(); }
          },
          svgIcon('plus', 14),
          tr('emptyCreateBtn')
        ),
        el(
          'button',
          {
            type: 'button',
            onClick: () => { uiState.createMode = 'json'; uiState.activeView = 'create'; render(); }
          },
          svgIcon('library', 14),
          tr('emptyImportBtn')
        )
      ),
      uiState.capabilities.canMessage
        ? el(
            'button',
            {
              type: 'button',
              className: 'prompt-chip',
              onClick: async () => {
                try {
                  await app.sendMessage({
                    role: 'user',
                    content: [{ type: 'text', text: tr('emptyPromptText') }]
                  });
                } catch (err) {
                  showToast(err.message || tr('sendError'), true);
                }
              }
            },
            tr('emptyPromptChip')
          )
        : el('div', { className: 'prompt-chip' }, tr('emptyPromptChip'))
    )
  );
}

function renderSegmentedProgress(quiz, attempt, orderedQuestions) {
  const isRevealedMode = attempt.mode === 'practice' || Boolean(attempt.completedAt);
  return el(
    'div',
    { className: 'seg-progress', role: 'navigation', 'aria-label': tr('progressAria') },
    orderedQuestions.map((q, idx) => {
      const ans = attempt.answers?.[q.id];
      const answered = hasAnswerValue(q, ans);
      const flagged = Boolean(attempt.flags?.[q.id]);
      let statusCls = '';
      if (idx === attempt.currentIndex && !uiState.showSummary) statusCls = 'current';
      else if (answered && isRevealedMode) statusCls = isAnswerCorrect(q, ans) ? 'correct' : 'wrong';
      else if (answered) statusCls = 'answered';

      return el('button', {
        type: 'button',
        className: `seg-step${statusCls ? ' ' + statusCls : ''}${flagged ? ' flagged' : ''}`,
        title: `${idx + 1}. ${q.topic}`,
        'aria-label': `${idx + 1}. ${q.topic}`,
        onClick: () => goToQuestion(idx)
      });
    })
  );
}

function renderOptionCard(q, displayIdx, origIdx, optText, attempt) {
  const isCompleted = Boolean(attempt.completedAt);
  const isPractice = attempt.mode === 'practice';
  const committedAns = attempt.answers?.[q.id];
  const hasCommitted = hasAnswerValue(q, committedAns);
  const isRevealed = isCompleted || (isPractice && hasCommitted);

  const selectedIndices = q.type === 'multi_select'
    ? (isPractice && !hasCommitted ? (uiState.multiDrafts[q.id] || []) : (Array.isArray(committedAns) ? committedAns : []))
    : (typeof committedAns === 'number' ? [committedAns] : []);

  const isSelected = selectedIndices.includes(origIdx);
  const isKeyCorrect = q.type === 'multi_select'
    ? Array.isArray(q.answer) && q.answer.includes(origIdx)
    : q.answer === origIdx;

  let stateCls = '';
  let statusIcon = null;

  if (isRevealed) {
    if (isKeyCorrect) {
      stateCls = 'correct';
      statusIcon = el('span', { className: 'opt-status-icon', style: { color: 'var(--ok)' } }, svgIcon('check', 15));
    } else if (isSelected) {
      stateCls = 'wrong';
      statusIcon = el('span', { className: 'opt-status-icon', style: { color: 'var(--err)' } }, svgIcon('x', 15));
    } else {
      stateCls = 'dimmed';
    }
  } else if (isSelected) {
    stateCls = 'selected';
  }

  const labelEl = el('span', { className: 'opt-label' });
  renderInlineText(labelEl, optText);

  return el(
    'button',
    {
      type: 'button',
      disabled: isCompleted || (isPractice && hasCommitted),
      className: `opt-card${stateCls ? ' ' + stateCls : ''}`,
      'aria-pressed': String(isSelected),
      onClick: () => handleAnswerSelect(q, origIdx)
    },
    el('span', { className: 'opt-keycap' }, q.type === 'multi_select' && isSelected && !isRevealed ? svgIcon('check', 12) : LETTERS[displayIdx]),
    labelEl,
    statusIcon
  );
}

function renderPlayView(surface) {
  const { activeQuiz, activeAttempt, library } = uiState.snapshot;
  if (!activeQuiz || !activeAttempt) {
    return renderEmptyState(surface);
  }

  const orderedQuestions = getOrderedQuestions(activeQuiz, activeAttempt);
  const evaluation = evaluateAttempt(activeQuiz, activeAttempt);
  const isInline = surface === 'inline';

  if (uiState.showSummary) {
    return renderResultsView(activeQuiz, activeAttempt, orderedQuestions, evaluation, surface);
  }

  const idx = Math.max(0, Math.min(activeAttempt.currentIndex || 0, orderedQuestions.length - 1));
  const q = orderedQuestions[idx];
  const committedAns = activeAttempt.answers?.[q.id];
  const hasCommitted = hasAnswerValue(q, committedAns);
  const isCompleted = Boolean(activeAttempt.completedAt);
  const isPractice = activeAttempt.mode === 'practice';
  const isRevealed = isCompleted || (isPractice && hasCommitted);
  const isFlagged = Boolean(activeAttempt.flags?.[q.id]);
  const optionOrder = activeAttempt.optionOrders?.[q.id] || q.options.map((_, i) => i);
  const timerInfo = getTimerText(activeQuiz, activeAttempt);

  const typeLabel = q.type === 'multi_select' ? tr('typeMulti') : (q.type === 'true_false' ? tr('typeTf') : null);
  const quizSpace = findSpace(uiState.snapshot, activeQuiz.spaceId);

  const header = el(
    'div',
    { className: 'player-header' },
    el(
      'div',
      { className: 'player-meta' },
      el('span', { className: 'counter-label' }, tr('questionCounter', { current: idx + 1, total: orderedQuestions.length })),
      el('span', { className: 'pill topic' }, q.topic || activeQuiz.subject),
      quizSpace && quizSpace.id !== DEFAULT_SPACE_ID && el(
        'span',
        { className: 'pill' },
        el('span', { className: 'space-dot', style: { backgroundColor: quizSpace.color } }),
        displaySpaceName(quizSpace)
      ),
      typeLabel && el('span', { className: 'pill' }, typeLabel),
      isPractice && evaluation.currentStreak >= 2 && el(
        'span',
        { className: 'pill streak' },
        svgIcon('flame', 12),
        `${evaluation.currentStreak}x`
      )
    ),
    el(
      'div',
      { className: 'player-tools' },
      isPractice
        ? el('span', { className: 'pill score' }, tr('scorePill', { correct: evaluation.correct, answered: evaluation.answered }))
        : el('span', { id: 'timer-pill', className: `pill timer${timerInfo.urgent ? ' urgent' : ''}` }, svgIcon('clock', 12), timerInfo.text),
      !isInline && el(
        'button',
        {
          type: 'button',
          className: 'pill',
          title: tr('switchModeTitle'),
          onClick: () => startQuizSession(activeQuiz.id, {
            startFresh: true,
            mode: activeAttempt.mode === 'practice' ? 'exam' : 'practice'
          })
        },
        activeAttempt.mode === 'practice' ? tr('modePractice') : tr('modeExam')
      ),
      isInline && renderLocaleButton(),
      el(
        'button',
        {
          type: 'button',
          className: `icon-btn${isFlagged ? ' active-flag' : ''}`,
          title: tr('flagTitle'),
          'aria-label': tr('flagTitle'),
          'aria-pressed': String(isFlagged),
          onClick: () => toggleFlag(q.id)
        },
        svgIcon('flag', 14)
      ),
      q.hint && el(
        'button',
        {
          type: 'button',
          className: `icon-btn${uiState.showHint ? ' active-hint' : ''}`,
          title: tr('hintTitle'),
          'aria-label': tr('hintTitle'),
          'aria-pressed': String(uiState.showHint),
          onClick: () => {
            uiState.showHint = !uiState.showHint;
            if (uiState.showHint) {
              activeAttempt.hintsUsed = activeAttempt.hintsUsed || {};
              activeAttempt.hintsUsed[q.id] = true;
              scheduleSave(false);
            }
            render();
          }
        },
        svgIcon('lightbulb', 14)
      ),
      isInline && el(
        'button',
        {
          type: 'button',
          className: 'icon-btn',
          title: tr('libraryBtnTitle'),
          'aria-label': tr('libraryBtnTitle'),
          'aria-expanded': String(uiState.showInlineLibrary),
          onClick: () => {
            uiState.showInlineLibrary = !uiState.showInlineLibrary;
            render();
          }
        },
        svgIcon('library', 14)
      ),
      surface === 'studio-wide' && el(
        'button',
        {
          type: 'button',
          className: 'icon-btn',
          title: tr('shuffleTitle'),
          'aria-label': tr('shuffleTitle'),
          onClick: () => startQuizSession(activeQuiz.id, {
            startFresh: true,
            mode: activeAttempt.mode,
            shuffleQuestions: true,
            shuffleOptions: true
          })
        },
        svgIcon('shuffle', 14)
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'icon-btn',
          disabled: idx === 0,
          title: tr('prevTitle'),
          'aria-label': tr('prevTitle'),
          onClick: () => goToQuestion(idx - 1)
        },
        svgIcon('chevron-left', 14)
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'icon-btn',
          disabled: idx === orderedQuestions.length - 1,
          title: tr('nextTitle'),
          'aria-label': tr('nextTitle'),
          onClick: () => goToQuestion(idx + 1)
        },
        svgIcon('chevron-right', 14)
      )
    )
  );

  const inlinePopover = isInline && uiState.showInlineLibrary
    ? el(
        'div',
        { className: 'inline-popover' },
        el(
          'div',
          { className: 'player-header' },
          el('span', { className: 'mono-label' }, `${tr('savedQuizzes')} (${library.length})`),
          el(
            'div',
            { className: 'player-tools' },
            el('button', {
              type: 'button',
              onClick: () => startQuizSession(activeQuiz.id, { startFresh: true, shuffleQuestions: true, shuffleOptions: true })
            }, svgIcon('shuffle', 13), tr('shuffleReset')),
            el('button', {
              type: 'button',
              className: 'icon-btn',
              'aria-label': 'Close',
              onClick: () => { uiState.showInlineLibrary = false; render(); }
            }, svgIcon('x', 13))
          )
        ),
        el(
          'div',
          { className: 'popover-list' },
          library.map((item) => el(
            'button',
            {
              type: 'button',
              className: `sidebar-quiz-item${item.id === activeQuiz.id ? ' active' : ''}`,
              onClick: () => startQuizSession(item.id)
            },
            el('div', { className: 'sq-title' }, item.title),
            el(
              'div',
              { className: 'sq-meta' },
              el('span', {}, `${item.subject} (${tr('questionCount', { count: item.questionCount })})`),
              el('span', {}, item.bestScorePct !== null ? tr('bestShort', { pct: item.bestScorePct }) : tr('newBadge'))
            )
          ))
        )
      )
    : null;

  const promptEl = el('div', { className: 'question-prompt' });
  renderInlineText(promptEl, q.question);

  const codeEl = q.code ? buildCodeBlock(q.code, q.language, copyText, tr('copy')) : null;

  const hintEl = uiState.showHint && q.hint
    ? el(
        'div',
        { className: 'hint-callout', role: 'status' },
        el('span', { className: 'hint-callout-icon' }, svgIcon('lightbulb', 15)),
        (() => {
          const txt = el('div', {});
          renderInlineText(txt, q.hint);
          return txt;
        })()
      )
    : null;

  const useTwoColOptions = q.type === 'true_false'
    || (q.options.length >= 4 && q.options.every((o) => String(o ?? '').length <= 54));

  const optionsEl = el(
    'div',
    { className: useTwoColOptions ? 'options-stack grid-2' : 'options-stack' },
    optionOrder.map((origIdx, displayIdx) => renderOptionCard(q, displayIdx, origIdx, q.options[origIdx], activeAttempt))
  );

  let feedbackEl = null;
  if (isRevealed) {
    const right = isAnswerCorrect(q, committedAns);
    const keyDisplay = Array.isArray(q.answer)
      ? q.answer.map((i) => LETTERS[optionOrder.indexOf(i)] ?? LETTERS[i]).join(', ')
      : (LETTERS[optionOrder.indexOf(q.answer)] ?? LETTERS[q.answer]);
    const expEl = el('div', { className: 'feedback-body' });
    renderInlineText(expEl, q.explanation);

    feedbackEl = el(
      'div',
      { className: `feedback-card ${right ? 'ok' : 'err'}`, 'aria-live': 'polite' },
      el(
        'div',
        { className: 'feedback-head' },
        el('span', { className: 'feedback-title' }, right ? tr('correctTitle') : tr('wrongTitle', { key: keyDisplay })),
        uiState.capabilities.canMessage && el(
          'button',
          {
            type: 'button',
            className: 'code-copy-btn',
            onClick: () => askAiAboutQuestion(activeQuiz, q, committedAns)
          },
          svgIcon('message', 12),
          tr('askAi')
        )
      ),
      expEl
    );
  }

  const canCheckMulti = q.type === 'multi_select' && isPractice && !hasCommitted && !isCompleted;
  const isLast = idx === orderedQuestions.length - 1;
  const footerHint = isRevealed
    ? tr('footerRevealed')
    : (q.type === 'multi_select' ? tr('footerMulti') : tr('footerMcq'));

  const footer = el(
    'div',
    { className: 'player-footer' },
    el('span', { className: 'footer-hint-text' }, footerHint),
    el(
      'div',
      { className: 'footer-actions' },
      canCheckMulti && el(
        'button',
        {
          type: 'button',
          className: 'primary',
          disabled: !(uiState.multiDrafts[q.id]?.length > 0),
          onClick: () => submitMultiSelect(q)
        },
        tr('checkAnswer')
      ),
      activeAttempt.mode === 'exam' && !isCompleted && !isLast && el(
        'button',
        {
          type: 'button',
          onClick: completeCurrentAttempt
        },
        tr('finishGrade')
      ),
      el(
        'button',
        {
          type: 'button',
          className: isRevealed || isLast ? 'primary' : '',
          onClick: () => {
            if (!isLast) {
              goToQuestion(idx + 1);
            } else if (!isCompleted) {
              completeCurrentAttempt();
            } else {
              uiState.showSummary = true;
              render();
            }
          }
        },
        isLast ? (isCompleted ? tr('backToResults') : tr('viewResults')) : tr('nextBtn'),
        svgIcon('chevron-right', 14)
      )
    )
  );

  return el(
    'div',
    { className: isInline ? 'inline-shell' : 'stage-container' },
    header,
    inlinePopover,
    renderSegmentedProgress(activeQuiz, activeAttempt, orderedQuestions),
    el(
      'div',
      { className: 'question-stage' },
      promptEl,
      codeEl,
      hintEl,
      optionsEl,
      feedbackEl
    ),
    footer
  );
}

function renderResultsView(quiz, attempt, orderedQuestions, evaluation, surface) {
  const pct = evaluation.accuracyPct;
  const r = 30;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;
  const ringColor = pct >= 80 ? 'var(--ok)' : (pct >= 55 ? 'var(--warn)' : 'var(--err)');
  const verdict = pct >= 85 ? tr('verdictHigh') : (pct >= 65 ? tr('verdictMid') : tr('verdictLow'));

  const svgNS = 'http://www.w3.org/2000/svg';
  const donutSvg = document.createElementNS(svgNS, 'svg');
  donutSvg.setAttribute('width', '74');
  donutSvg.setAttribute('height', '74');
  donutSvg.setAttribute('viewBox', '0 0 74 74');
  donutSvg.setAttribute('aria-hidden', 'true');
  donutSvg.classList.add('donut-svg');
  const track = document.createElementNS(svgNS, 'circle');
  track.setAttribute('cx', '37');
  track.setAttribute('cy', '37');
  track.setAttribute('r', String(r));
  track.setAttribute('fill', 'none');
  track.setAttribute('stroke-width', '7');
  track.classList.add('donut-track');
  const fill = document.createElementNS(svgNS, 'circle');
  fill.setAttribute('cx', '37');
  fill.setAttribute('cy', '37');
  fill.setAttribute('r', String(r));
  fill.setAttribute('fill', 'none');
  fill.setAttribute('stroke-width', '7');
  fill.setAttribute('stroke-linecap', 'round');
  fill.setAttribute('stroke', ringColor);
  fill.setAttribute('stroke-dasharray', String(circ));
  fill.setAttribute('stroke-dashoffset', String(offset));
  fill.classList.add('donut-fill');
  donutSvg.appendChild(track);
  donutSvg.appendChild(fill);

  const wrongCount = evaluation.wrongQuestionIds.length;
  const topicMasteryCard = evaluation.byTopic.length > 1
    ? el(
        'div',
        { className: 'topic-bars' },
        el('div', { className: 'mono-label' }, tr('topicMastery')),
        evaluation.byTopic.map((tItem) => el(
          'div',
          { className: 'topic-row' },
          el(
            'div',
            { className: 'topic-row-head' },
            el('span', {}, tItem.topic),
            el('span', { style: { color: 'var(--fg-2)' } }, `${tItem.correct}/${tItem.total} (${tItem.accuracyPct}%)`)
          ),
          el(
            'div',
            { className: 'topic-track' },
            el('div', {
              className: 'topic-fill',
              style: {
                width: `${Math.max(4, tItem.accuracyPct)}%`,
                background: tItem.accuracyPct >= 75 ? 'var(--ok)' : (tItem.accuracyPct >= 50 ? 'var(--warn)' : 'var(--err)')
              }
            })
          )
        ))
      )
    : null;

  const reviewGridCard = el(
    'div',
    { className: 'topic-bars' },
    el('div', { className: 'mono-label' }, tr('clickReview')),
    el(
      'div',
      { className: 'review-grid' },
      orderedQuestions.map((q, idx) => {
        const ans = attempt.answers?.[q.id];
        const ok = hasAnswerValue(q, ans) && isAnswerCorrect(q, ans);
        return el(
          'button',
          {
            type: 'button',
            className: `review-chip ${ok ? 'ok' : 'err'}`,
            onClick: () => goToQuestion(idx)
          },
          ok ? svgIcon('check', 13) : svgIcon('x', 13),
          `${idx + 1}. ${q.topic}`
        );
      })
    )
  );

  return el(
    'div',
    { className: surface === 'inline' ? 'inline-shell' : 'stage-wide' },
    surface === 'inline' && el(
      'div',
      { className: 'player-header' },
      el('span', { className: 'mono-label' }, quiz.subject),
      renderLocaleButton()
    ),
    el(
      'div',
      { className: 'results-card' },
      el(
        'div',
        { className: 'ring-row' },
        el(
          'div',
          { className: 'donut-wrap' },
          donutSvg,
          el('div', { className: 'donut-center' }, `${pct}%`)
        ),
        el(
          'div',
          {},
          el('div', { className: 'results-title' }, tr('summaryTitle', { title: quiz.title, correct: evaluation.correct, total: evaluation.total })),
          el('div', { className: 'results-sub' }, verdict),
          el(
            'div',
            { className: 'results-pills' },
            el('span', { className: 'pill streak' }, svgIcon('flame', 12), tr('bestStreak', { streak: evaluation.maxStreak })),
            el('span', { className: 'pill' }, svgIcon('clock', 12), formatDuration(attempt.timeSpentSec || 0)),
            attempt.remedialOfAttemptId && el('span', { className: 'pill topic' }, tr('remedialBadge'))
          )
        )
      ),
      el(
        'div',
        { className: 'results-actions' },
        wrongCount > 0 && el(
          'button',
          {
            type: 'button',
            className: 'primary',
            onClick: () => startQuizSession(quiz.id, {
              startFresh: true,
              mode: 'practice',
              onlyWrongFromAttemptId: attempt.id
            })
          },
          svgIcon('rotate-ccw', 14),
          tr('retryMissed', { count: wrongCount })
        ),
        el(
          'button',
          {
            type: 'button',
            onClick: () => startQuizSession(quiz.id, {
              startFresh: true,
              mode: attempt.mode,
              shuffleQuestions: true,
              shuffleOptions: true
            })
          },
          svgIcon('shuffle', 14),
          tr('retryShuffled')
        ),
        uiState.capabilities.canMessage && wrongCount > 0 && el(
          'button',
          {
            type: 'button',
            onClick: () => askAiToReviewMistakes(quiz, attempt, evaluation)
          },
          svgIcon('message', 14),
          tr('discussMistakes')
        )
      )
    ),
    surface !== 'inline' && topicMasteryCard
      ? el('div', { className: 'split-bento' }, topicMasteryCard, reviewGridCard)
      : [topicMasteryCard, reviewGridCard]
  );
}

function renderLibraryView() {
  const { library, activeQuiz } = uiState.snapshot;
  const spaces = getSpaces(uiState.snapshot);
  const spaceScoped = uiState.activeSpaceId === 'all'
    ? library
    : library.filter((item) => item.spaceId === uiState.activeSpaceId);

  const allKey = '__ALL__';
  const activeFilter = uiState.subjectFilter || allKey;
  const subjects = [allKey, ...new Set(spaceScoped.map((q) => q.subject))];
  const needle = uiState.searchQuery.trim().toLowerCase();

  const filtered = spaceScoped.filter((item) => {
    const matchSubj = activeFilter === allKey || item.subject === activeFilter;
    const matchSearch = !needle || item.title.toLowerCase().includes(needle) || item.subject.toLowerCase().includes(needle);
    return matchSubj && matchSearch;
  });

  return el(
    'div',
    { className: 'stage-wide' },
    el(
      'div',
      { className: 'view-header' },
      el('div', { className: 'view-title' }, tr('libraryHeader', { count: spaceScoped.length })),
      el(
        'button',
        {
          type: 'button',
          className: 'primary',
          onClick: () => { uiState.activeView = 'create'; render(); }
        },
        svgIcon('plus', 14),
        tr('createQuizBtn')
      )
    ),
    renderSpaceScopeBar(uiState.snapshot),
    renderSpaceEditorInline(),
    library.length === 0
      ? renderEmptyState('studio')
      : spaceScoped.length === 0
        ? el(
            'div',
            { className: 'empty-card' },
            el('div', { className: 'empty-emblem' }, svgIcon('folder', 18)),
            el('div', { className: 'empty-title' }, tr('emptySpaceLibrary')),
            el(
              'button',
              {
                type: 'button',
                className: 'primary',
                onClick: () => { uiState.activeView = 'create'; render(); }
              },
              svgIcon('plus', 14),
              tr('createQuizBtn')
            )
          )
        : [
            el(
              'div',
              { className: 'search-row' },
              el(
                'div',
                { className: 'search-input-wrap' },
                svgIcon('search', 14),
                el('input', {
                  type: 'text',
                  className: 'text-input',
                  placeholder: tr('searchPlaceholder'),
                  'aria-label': tr('searchPlaceholder'),
                  value: uiState.searchQuery,
                  onInput: (e) => { uiState.searchQuery = e.target.value; render(); }
                })
              ),
              el(
                'div',
                { className: 'filter-pills' },
                subjects.map((subj) => el(
                  'button',
                  {
                    type: 'button',
                    className: `filter-pill${activeFilter === subj ? ' active' : ''}`,
                    onClick: () => { uiState.subjectFilter = subj === allKey ? null : subj; render(); }
                  },
                  subj === allKey ? tr('allFilter') : subj
                ))
              )
            ),
            el(
              'div',
              { className: 'library-grid' },
              filtered.map((item) => {
                const isConfirming = uiState.pendingDeleteId === item.id;
                const itemSpace = findSpace(uiState.snapshot, item.spaceId);
                return el(
                  'div',
                  { className: 'quiz-card' },
                  el(
                    'div',
                    { className: 'player-header' },
                    el(
                      'div',
                      { className: 'player-meta' },
                      el('span', { className: 'pill topic' }, item.subject),
                      itemSpace && el(
                        'span',
                        { className: 'pill' },
                        el('span', { className: 'space-dot', style: { backgroundColor: itemSpace.color } }),
                        displaySpaceName(itemSpace)
                      )
                    ),
                    el('span', { className: 'pill' }, tr('questionCount', { count: item.questionCount }))
                  ),
                  el('div', { className: 'quiz-card-title' }, item.title),
                  item.description && el('div', { className: 'quiz-card-desc' }, item.description),
                  el(
                    'div',
                    { className: 'sq-meta' },
                    el('span', {}, item.bestScorePct !== null ? tr('bestScore', { pct: item.bestScorePct }) : tr('notAttempted')),
                    el('span', {}, tr('completedCount', { count: item.attemptsCount }))
                  ),
                  el(
                    'div',
                    { className: 'quiz-card-actions' },
                    el(
                      'button',
                      {
                        type: 'button',
                        className: activeQuiz && item.id === activeQuiz.id ? 'primary' : '',
                        onClick: () => startQuizSession(item.id)
                      },
                      svgIcon('play', 13),
                      item.hasInProgress ? tr('resumeBtn') : tr('playBtn')
                    ),
                    item.wrongCount > 0 && item.latestAttemptId && el(
                      'button',
                      {
                        type: 'button',
                        onClick: () => startQuizSession(item.id, {
                          startFresh: true,
                          mode: 'practice',
                          onlyWrongFromAttemptId: item.latestAttemptId
                        })
                      },
                      svgIcon('rotate-ccw', 13),
                      tr('missedBtn', { count: item.wrongCount })
                    ),
                    spaces.length > 1 && el(
                      'select',
                      {
                        className: 'space-select-sm',
                        title: tr('moveToSpace'),
                        'aria-label': tr('moveToSpace'),
                        value: item.spaceId,
                        onChange: async (e) => {
                          const targetSpaceId = e.target.value;
                          try {
                            const snap = await callServerTool('quiz_app_move_quiz', { quizId: item.id, spaceId: targetSpaceId });
                            if (snap && Array.isArray(snap.library)) ingestSnapshot(snap, { resetViewFlags: false });
                            const dest = findSpace(uiState.snapshot, targetSpaceId);
                            showToast(tr('quizMoved', { space: displaySpaceName(dest) }));
                          } catch (err) {
                            showToast(err.message, true);
                          }
                        }
                      },
                      spaces.map((sp) => el('option', { value: sp.id, selected: sp.id === item.spaceId }, displaySpaceName(sp)))
                    ),
                    el(
                      'button',
                      {
                        type: 'button',
                        className: isConfirming ? 'danger' : 'ghost',
                        style: { marginLeft: 'auto' },
                        title: tr('deleteTitle'),
                        'aria-label': tr('deleteTitle'),
                        onClick: async () => {
                          if (!isConfirming) {
                            uiState.pendingDeleteId = item.id;
                            render();
                            setTimeout(() => {
                              if (uiState.pendingDeleteId === item.id) {
                                uiState.pendingDeleteId = null;
                                render();
                              }
                            }, 3000);
                            return;
                          }
                          try {
                            uiState.pendingDeleteId = null;
                            const snap = await callServerTool('quiz_app_delete_quiz', { quizId: item.id });
                            if (snap && Array.isArray(snap.library)) ingestSnapshot(snap, { resetViewFlags: true });
                            showToast(tr('deletedToast'));
                          } catch (err) {
                            showToast(err.message, true);
                          }
                        }
                      },
                      svgIcon('trash', 13),
                      isConfirming ? tr('confirmDelete') : ''
                    )
                  )
                );
              })
            )
          ]
  );
}

function renderStatsView() {
  const { stats, statsBySpace } = uiState.snapshot;
  const activeSpaceObj = uiState.activeSpaceId === 'all' ? null : findSpace(uiState.snapshot, uiState.activeSpaceId);
  const scopedStats = activeSpaceObj && statsBySpace?.[activeSpaceObj.id]
    ? statsBySpace[activeSpaceObj.id]
    : stats;

  const subjectList = [...new Set((scopedStats.topicMastery || []).map((tItem) => tItem.subject))];
  const activeSubj = uiState.statsSubjectFilter && subjectList.includes(uiState.statsSubjectFilter)
    ? uiState.statsSubjectFilter
    : null;
  const filteredMastery = activeSubj
    ? scopedStats.topicMastery.filter((tItem) => tItem.subject === activeSubj)
    : scopedStats.topicMastery;

  const masteryCard = el(
    'div',
    { className: 'topic-bars' },
    el('div', { className: 'mono-label' }, tr('weakestFirst')),
    filteredMastery.length === 0
      ? el('div', { className: 'footer-hint-text' }, tr('noStatsYet'))
      : filteredMastery.map((tItem) => el(
          'div',
          { className: 'topic-row' },
          el(
            'div',
            { className: 'topic-row-head' },
            el('span', {}, `${tItem.subject} — ${tItem.topic}`),
            el('span', { style: { color: 'var(--fg-2)' } }, `${tItem.correct}/${tItem.total} (${tItem.accuracyPct}%)`)
          ),
          el(
            'div',
            { className: 'topic-track' },
            el('div', {
              className: 'topic-fill',
              style: {
                width: `${Math.max(4, tItem.accuracyPct)}%`,
                background: tItem.accuracyPct >= 75 ? 'var(--ok)' : (tItem.accuracyPct >= 50 ? 'var(--warn)' : 'var(--err)')
              }
            })
          )
        ))
  );

  const recentCard = scopedStats.recentAttempts.length > 0
    ? el(
        'div',
        { className: 'topic-bars' },
        el('div', { className: 'mono-label' }, tr('recentRuns')),
        scopedStats.recentAttempts.map((att) => el(
          'div',
          { className: 'player-header' },
          el('span', {}, `${att.quizTitle} (${att.mode})`),
          el('span', { className: 'pill score' }, `${att.correct}/${att.total} (${att.accuracyPct}%)`)
        ))
      )
    : null;

  return el(
    'div',
    { className: 'stage-wide' },
    el(
      'div',
      { className: 'view-header' },
      el('div', { className: 'view-title' }, tr('statsHeader')),
      activeSpaceObj && el(
        'span',
        { className: 'pill' },
        el('span', { className: 'space-dot', style: { backgroundColor: activeSpaceObj.color } }),
        tr('spaceScopeHint', { space: displaySpaceName(activeSpaceObj) })
      )
    ),
    renderSpaceScopeBar(uiState.snapshot),
    renderSpaceEditorInline(),
    subjectList.length > 1 && el(
      'div',
      { className: 'filter-pills' },
      el('button', {
        type: 'button',
        className: `filter-pill${!activeSubj ? ' active' : ''}`,
        onClick: () => { uiState.statsSubjectFilter = null; render(); }
      }, tr('allFilter')),
      subjectList.map((subj) => el(
        'button',
        {
          type: 'button',
          className: `filter-pill${activeSubj === subj ? ' active' : ''}`,
          onClick: () => { uiState.statsSubjectFilter = subj; render(); }
        },
        subj
      ))
    ),
    el(
      'div',
      { className: 'kpi-grid' },
      el('div', { className: 'kpi-card' }, el('div', { className: 'kpi-value' }, scopedStats.totalQuizzes), el('div', { className: 'kpi-label' }, tr('kpiQuizzes'))),
      el('div', { className: 'kpi-card' }, el('div', { className: 'kpi-value' }, scopedStats.totalAttempts), el('div', { className: 'kpi-label' }, tr('kpiCompleted'))),
      el('div', { className: 'kpi-card' }, el('div', { className: 'kpi-value' }, `${scopedStats.overallAccuracyPct}%`), el('div', { className: 'kpi-label' }, tr('kpiAccuracy'))),
      el('div', { className: 'kpi-card' }, el('div', { className: 'kpi-value' }, `${scopedStats.bestStreak}x`), el('div', { className: 'kpi-label' }, tr('kpiStreak')))
    ),
    recentCard ? el('div', { className: 'split-bento' }, masteryCard, recentCard) : masteryCard
  );
}

function updateJsonPreviewBox(previewEl, rawText) {
  if (!previewEl) return;
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) {
    previewEl.replaceChildren(
      el('div', { className: 'mono-label' }, tr('jsonPreviewTitle')),
      el('div', { className: 'footer-hint-text' }, tr('jsonPreviewEmpty'))
    );
    return;
  }
  try {
    const parsed = JSON.parse(trimmed);
    const questions = Array.isArray(parsed?.questions) ? parsed.questions : [];
    const title = parsed?.title || tr('defaultSubject');
    const subject = parsed?.subject || tr('defaultSubject');
    previewEl.replaceChildren(
      el('div', { className: 'mono-label' }, tr('jsonPreviewTitle')),
      el(
        'div',
        { className: 'player-header' },
        el('span', { className: 'pill topic' }, subject),
        el('span', { className: 'pill score', style: { color: 'var(--ok)' } }, tr('jsonValidSummary', { count: questions.length }))
      ),
      el('div', { className: 'quiz-card-title' }, title),
      el(
        'div',
        { className: 'preview-q-list' },
        questions.slice(0, 12).map((q, i) => el(
          'div',
          { className: 'preview-q-item' },
          el('span', { className: 'mono-label' }, `#${i + 1} ${q.topic || subject} (${q.type || 'mcq'})`),
          el('span', {}, String(q.question || ''))
        ))
      )
    );
  } catch (err) {
    previewEl.replaceChildren(
      el('div', { className: 'mono-label' }, tr('jsonPreviewTitle')),
      el('div', { style: { color: 'var(--err)', fontSize: '12px' } }, err.message || tr('invalidJson'))
    );
  }
}

function renderCreateView() {
  const f = uiState.formDraft;
  const spaces = getSpaces(uiState.snapshot);
  const selectedSpaceId = f.spaceId && spaces.some((s) => s.id === f.spaceId)
    ? f.spaceId
    : (uiState.activeSpaceId !== 'all' && spaces.some((s) => s.id === uiState.activeSpaceId)
        ? uiState.activeSpaceId
        : DEFAULT_SPACE_ID);
  const sampleJson = JSON.stringify(tr('sampleQuiz'), null, 2);
  const jsonPreviewEl = el('div', { className: 'builder-card' });
  updateJsonPreviewBox(jsonPreviewEl, uiState.jsonDraft);

  const submitFormQuiz = async () => {
    try {
      const payload = {
        spaceId: selectedSpaceId,
        title: f.title.trim(),
        subject: f.subject.trim() || tr('defaultSubject'),
        description: f.description.trim(),
        difficulty: f.difficulty,
        mode: f.mode,
        timeLimitSec: (f.timeLimitMin || 0) * 60,
        questions: f.questions.map((qd) => ({
          type: qd.type,
          topic: qd.topic.trim() || tr('defaultSubject'),
          question: qd.question.trim(),
          code: qd.code,
          language: qd.language.trim(),
          options: qd.options.map((o) => o.trim()).filter(Boolean),
          answer: qd.type === 'multi_select' ? qd.multiAnswers : qd.answer,
          hint: qd.hint.trim(),
          explanation: qd.explanation.trim() || tr('defaultExplanation')
        }))
      };
      const snap = await callServerTool('quiz_app_create_quiz', payload);
      if (snap?.activeQuiz) {
        uiState.formDraft = createEmptyFormDraft();
        uiState.activeView = 'play';
        ingestSnapshot(snap, { resetViewFlags: true });
        showToast(tr('quizCreatedToast'));
      }
    } catch (err) {
      showToast(err.message || tr('checkFormError'), true);
    }
  };

  return el(
    'div',
    { className: 'stage-wide' },
    el(
      'div',
      { className: 'view-header' },
      el('div', { className: 'view-title' }, tr('createHeader')),
      el(
        'div',
        { className: 'segmented-tabs', role: 'tablist' },
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': String(uiState.createMode === 'form'),
          className: `seg-tab${uiState.createMode === 'form' ? ' active' : ''}`,
          onClick: () => { uiState.createMode = 'form'; render(); }
        }, tr('tabForm')),
        el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': String(uiState.createMode === 'json'),
          className: `seg-tab${uiState.createMode === 'json' ? ' active' : ''}`,
          onClick: () => { uiState.createMode = 'json'; render(); }
        }, tr('tabJson'))
      )
    ),
    uiState.createMode === 'json'
      ? el(
          'div',
          { className: 'json-workspace' },
          el(
            'div',
            { className: 'builder-card' },
            el(
              'div',
              { className: 'player-header' },
              el('span', { className: 'footer-hint-text' }, tr('jsonHint')),
              el('button', {
                type: 'button',
                onClick: () => { uiState.jsonDraft = sampleJson; uiState.jsonError = ''; render(); }
              }, tr('loadSample'))
            ),
            el('textarea', {
              className: 'textarea-input',
              rows: '14',
              placeholder: sampleJson,
              'aria-label': tr('jsonHint'),
              value: uiState.jsonDraft,
              onInput: (e) => {
                uiState.jsonDraft = e.target.value;
                uiState.jsonError = '';
                updateJsonPreviewBox(jsonPreviewEl, uiState.jsonDraft);
              }
            }),
            uiState.jsonError && el('div', { style: { color: 'var(--err)', fontSize: '12px' } }, uiState.jsonError),
            el(
              'div',
              { className: 'footer-actions' },
              el('button', {
                type: 'button',
                className: 'primary',
                onClick: async () => {
                  try {
                    const parsed = JSON.parse(uiState.jsonDraft);
                    const snap = await callServerTool('quiz_app_create_quiz', parsed);
                    if (snap?.activeQuiz) {
                      uiState.activeView = 'play';
                      ingestSnapshot(snap, { resetViewFlags: true });
                      showToast(tr('quizCreatedToast'));
                    }
                  } catch (err) {
                    uiState.jsonError = err.message || tr('invalidJson');
                    render();
                  }
                }
              }, svgIcon('check', 14), tr('savePlayBtn'))
            )
          ),
          jsonPreviewEl
        )
      : el(
          'div',
          { className: 'builder-workspace' },
          el(
            'div',
            { className: 'builder-meta-col' },
            el(
              'div',
              { className: 'builder-card' },
              el('div', { className: 'mono-label' }, tr('builderMetaTitle')),
              el('label', { className: 'field-label' }, tr('fieldTitle'),
                el('input', { className: 'text-input', placeholder: tr('placeholderTitle'), value: f.title, onInput: (e) => { f.title = e.target.value; } })),
              el(
                'div',
                { className: 'builder-split-2' },
                el('label', { className: 'field-label' }, tr('fieldSubject'),
                  el('input', { className: 'text-input', placeholder: tr('placeholderSubject'), value: f.subject, onInput: (e) => { f.subject = e.target.value; } })),
                el('label', { className: 'field-label' }, tr('fieldSpace'),
                  el('select', { className: 'select-input', value: selectedSpaceId, onChange: (e) => { f.spaceId = e.target.value; } },
                    spaces.map((sp) => el('option', { value: sp.id, selected: sp.id === selectedSpaceId }, displaySpaceName(sp)))))
              ),
              el('label', { className: 'field-label' }, tr('fieldDesc'),
                el('textarea', { className: 'textarea-input', rows: '2', placeholder: tr('placeholderDesc'), value: f.description, onInput: (e) => { f.description = e.target.value; } })),
              el(
                'div',
                { className: 'builder-split-2' },
                el('label', { className: 'field-label' }, tr('fieldMode'),
                  el('select', { className: 'select-input', value: f.mode, onChange: (e) => { f.mode = e.target.value; } },
                    el('option', { value: 'practice' }, tr('optPractice')),
                    el('option', { value: 'exam' }, tr('optExam')))),
                el('label', { className: 'field-label' }, tr('fieldTimeLimit'),
                  el('input', { type: 'number', min: '0', className: 'text-input', value: f.timeLimitMin, onInput: (e) => { f.timeLimitMin = Number(e.target.value) || 0; } }))
              )
            ),
            el(
              'div',
              { className: 'builder-card' },
              el('div', { className: 'mono-label' }, tr('builderOutlineTitle', { count: f.questions.length })),
              el(
                'div',
                { className: 'builder-outline-chips' },
                f.questions.map((_, qIdx) => el(
                  'button',
                  {
                    type: 'button',
                    className: 'builder-chip',
                    onClick: () => document.getElementById(`q-draft-${qIdx}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                  },
                  `#${qIdx + 1}`
                ))
              ),
              el(
                'div',
                { className: 'builder-actions-col' },
                el('button', {
                  type: 'button',
                  onClick: () => { f.questions.push(createBlankQuestionDraft()); render(); }
                }, svgIcon('plus', 14), tr('addQuestion')),
                el('button', {
                  type: 'button',
                  className: 'primary',
                  onClick: submitFormQuiz
                }, svgIcon('check', 14), tr('savePlayBtn'))
              )
            )
          ),
          el(
            'div',
            { className: 'builder-questions-col' },
            f.questions.map((qd, qIdx) => el(
              'div',
              { id: `q-draft-${qIdx}`, className: 'builder-card' },
              el(
                'div',
                { className: 'player-header' },
                el('span', { className: 'counter-label' }, tr('questionNum', { num: qIdx + 1 })),
                el(
                  'div',
                  { className: 'player-tools' },
                  el('select', {
                    className: 'select-input',
                    style: { width: 'auto', padding: '4px 8px' },
                    value: qd.type,
                    onChange: (e) => {
                      qd.type = e.target.value;
                      if (qd.type === 'true_false') {
                        qd.options = uiState.locale === 'id' ? ['Benar', 'Salah'] : ['True', 'False'];
                        qd.answer = 0;
                      } else if (qd.options.length < 2) {
                        qd.options = ['', '', '', ''];
                      }
                      render();
                    }
                  },
                  el('option', { value: 'mcq' }, tr('typeMcq')),
                  el('option', { value: 'true_false' }, tr('typeTfLabel')),
                  el('option', { value: 'multi_select' }, tr('typeMultiLabel'))),
                  f.questions.length > 1 && el('button', {
                    type: 'button',
                    className: 'icon-btn danger',
                    'aria-label': tr('deleteTitle'),
                    onClick: () => { f.questions.splice(qIdx, 1); render(); }
                  }, svgIcon('trash', 13))
                )
              ),
              el(
                'div',
                { className: 'builder-split-2' },
                el('label', { className: 'field-label' }, tr('fieldTopic'),
                  el('input', { className: 'text-input', placeholder: tr('placeholderTopic'), value: qd.topic, onInput: (e) => { qd.topic = e.target.value; } })),
                el('label', { className: 'field-label' }, tr('fieldLang'),
                  el('input', { className: 'text-input', placeholder: tr('placeholderLang'), value: qd.language, onInput: (e) => { qd.language = e.target.value; } }))
              ),
              el(
                'div',
                { className: 'builder-split-2' },
                el('label', { className: 'field-label' }, tr('fieldPrompt'),
                  el('textarea', { className: 'textarea-input', rows: '3', value: qd.question, onInput: (e) => { qd.question = e.target.value; } })),
                el('label', { className: 'field-label' }, tr('fieldCode'),
                  el('textarea', { className: 'textarea-input', rows: '3', value: qd.code, onInput: (e) => { qd.code = e.target.value; } }))
              ),
              el(
                'div',
                { className: 'options-edit-grid' },
                qd.options.map((opt, optIdx) => el(
                  'div',
                  { className: 'option-edit-row' },
                  el('input', {
                    type: qd.type === 'multi_select' ? 'checkbox' : 'radio',
                    name: `ans_${qIdx}`,
                    checked: qd.type === 'multi_select' ? qd.multiAnswers.includes(optIdx) : qd.answer === optIdx,
                    onChange: () => {
                      if (qd.type === 'multi_select') {
                        const p = qd.multiAnswers.indexOf(optIdx);
                        if (p >= 0) qd.multiAnswers.splice(p, 1);
                        else qd.multiAnswers.push(optIdx);
                      } else {
                        qd.answer = optIdx;
                      }
                      render();
                    }
                  }),
                  el('span', { className: 'opt-keycap' }, LETTERS[optIdx]),
                  el('input', {
                    type: 'text',
                    className: 'text-input',
                    disabled: qd.type === 'true_false',
                    placeholder: tr('placeholderOpt', { letter: LETTERS[optIdx] }),
                    value: opt,
                    onInput: (e) => { qd.options[optIdx] = e.target.value; }
                  })
                ))
              ),
              el(
                'div',
                { className: 'builder-split-2' },
                el('label', { className: 'field-label' }, tr('fieldHint'),
                  el('input', { className: 'text-input', placeholder: tr('placeholderHint'), value: qd.hint, onInput: (e) => { qd.hint = e.target.value; } })),
                el('label', { className: 'field-label' }, tr('fieldExplanation'),
                  el('input', { className: 'text-input', placeholder: tr('placeholderExplanation'), value: qd.explanation, onInput: (e) => { qd.explanation = e.target.value; } }))
              )
            ))
          )
        )
  );
}

function renderStudioSidebar(snap) {
  const { activeQuiz, library } = snap;
  const spaces = getSpaces(snap);
  const filteredLibrary = uiState.activeSpaceId === 'all'
    ? library
    : library.filter((item) => item.spaceId === uiState.activeSpaceId);

  return el(
    'aside',
    { className: 'studio-sidebar' },
    el(
      'div',
      { className: 'sidebar-brand' },
      el(
        'div',
        { className: 'brand-title-wrap' },
        el('div', { className: 'brand-dot' }, svgIcon('sparkles', 13)),
        el(
          'div',
          {},
          el('div', { className: 'brand-title' }, tr('studioTitle')),
          el('div', { className: 'brand-sub' }, tr('savedCount', { count: library.length }))
        )
      ),
      renderLocaleButton()
    ),
    el(
      'nav',
      { className: 'sidebar-nav' },
      [
        ['play', tr('navPlayFull'), 'play'],
        ['library', tr('navLibraryFull'), 'library'],
        ['stats', tr('navStatsFull'), 'bar-chart'],
        ['create', tr('navCreateFull'), 'plus']
      ].map(([id, label, icon]) => el(
        'button',
        {
          type: 'button',
          className: `nav-item${uiState.activeView === id ? ' active' : ''}`,
          onClick: () => { uiState.activeView = id; render(); }
        },
        svgIcon(icon, 14),
        label
      ))
    ),
    el(
      'div',
      { className: 'sidebar-list-head' },
      el('span', { className: 'mono-label' }, tr('spacesLabel')),
      el(
        'button',
        {
          type: 'button',
          className: 'icon-btn xs ghost',
          title: tr('newSpace'),
          'aria-label': tr('newSpace'),
          onClick: openCreateSpaceForm
        },
        svgIcon('plus', 12)
      )
    ),
    renderSpaceEditorInline(),
    el(
      'div',
      { className: 'sidebar-spaces' },
      el(
        'div',
        { className: 'space-row' },
        el(
          'button',
          {
            type: 'button',
            className: `space-item${uiState.activeSpaceId === 'all' ? ' active' : ''}`,
            onClick: () => setActiveSpace('all')
          },
          svgIcon('layers', 12),
          el('span', { className: 'space-item-name' }, tr('allSpaces')),
          el('span', { className: 'space-item-count' }, String(library.length))
        )
      ),
      spaces.map((sp) => {
        const isConfirmDelete = uiState.pendingDeleteSpaceId === sp.id;
        return el(
          'div',
          { className: 'space-row' },
          el(
            'button',
            {
              type: 'button',
              className: `space-item${uiState.activeSpaceId === sp.id ? ' active' : ''}`,
              onClick: () => setActiveSpace(sp.id)
            },
            el('span', { className: 'space-dot', style: { backgroundColor: sp.color } }),
            el('span', { className: 'space-item-name' }, displaySpaceName(sp)),
            el('span', { className: 'space-item-count' }, String(sp.quizCount ?? 0))
          ),
          !sp.isDefault && el(
            'div',
            { className: 'space-row-actions' },
            el(
              'button',
              {
                type: 'button',
                className: 'icon-btn xs ghost',
                title: tr('editSpace'),
                'aria-label': tr('editSpace'),
                onClick: () => openEditSpaceForm(sp)
              },
              svgIcon('edit', 11)
            ),
            el(
              'button',
              {
                type: 'button',
                className: `icon-btn xs ${isConfirmDelete ? 'danger' : 'ghost'}`,
                title: isConfirmDelete ? tr('confirmDelete') : tr('deleteTitle'),
                'aria-label': tr('deleteTitle'),
                onClick: async () => {
                  if (!isConfirmDelete) {
                    uiState.pendingDeleteSpaceId = sp.id;
                    render();
                    setTimeout(() => {
                      if (uiState.pendingDeleteSpaceId === sp.id) {
                        uiState.pendingDeleteSpaceId = null;
                        render();
                      }
                    }, 3000);
                    return;
                  }
                  try {
                    uiState.pendingDeleteSpaceId = null;
                    const snapRes = await callServerTool('quiz_app_delete_space', { spaceId: sp.id });
                    if (snapRes && Array.isArray(snapRes.library)) ingestSnapshot(snapRes, { resetViewFlags: false });
                    showToast(tr('spaceDeleted'));
                  } catch (err) {
                    showToast(err.message, true);
                  }
                }
              },
              svgIcon('trash', 11)
            )
          )
        );
      })
    ),
    el('div', { className: 'sidebar-list-head mono-label' }, tr('savedQuizzes')),
    el(
      'div',
      { className: 'sidebar-quiz-list' },
      filteredLibrary.length === 0
        ? el('div', { className: 'footer-hint-text', style: { padding: '6px 4px' } }, library.length === 0 ? tr('notAttempted') : tr('emptySpaceLibrary'))
        : filteredLibrary.map((item) => el(
            'button',
            {
              type: 'button',
              className: `sidebar-quiz-item${activeQuiz && item.id === activeQuiz.id && uiState.activeView === 'play' ? ' active' : ''}`,
              onClick: () => startQuizSession(item.id)
            },
            el('div', { className: 'sq-title' }, item.title),
            el(
              'div',
              { className: 'sq-meta' },
              el('span', {}, `${item.subject} (${item.questionCount})`),
              el('span', {}, item.bestScorePct !== null ? `${item.bestScorePct}%` : tr('newBadge'))
            )
          ))
    )
  );
}

function renderQuestionMapRail(snap) {
  const { activeQuiz, activeAttempt } = snap;
  if (!activeQuiz || !activeAttempt) return null;

  const orderedQuestions = getOrderedQuestions(activeQuiz, activeAttempt);
  const evaluation = evaluateAttempt(activeQuiz, activeAttempt);
  const isRevealedMode = activeAttempt.mode === 'practice' || Boolean(activeAttempt.completedAt);
  const flaggedCount = Object.values(activeAttempt.flags || {}).filter(Boolean).length;

  return el(
    'aside',
    { className: 'studio-rail' },
    el(
      'div',
      { className: 'rail-card' },
      el('div', { className: 'mono-label' }, tr('telemetryLabel')),
      el(
        'div',
        { className: 'rail-metrics' },
        el('div', { className: 'metric-box' }, el('div', { className: 'metric-val' }, `${evaluation.answered}/${evaluation.total}`), el('div', { className: 'metric-lbl' }, tr('answeredLabel'))),
        el('div', { className: 'metric-box' }, el('div', { className: 'metric-val' }, isRevealedMode ? `${evaluation.accuracyPct}%` : `${flaggedCount}`), el('div', { className: 'metric-lbl' }, isRevealedMode ? tr('accuracyLabel') : tr('flaggedLabel')))
      )
    ),
    el(
      'div',
      { className: 'rail-card' },
      el('div', { className: 'mono-label' }, tr('qMapLabel')),
      el(
        'div',
        { className: 'qmap-grid' },
        orderedQuestions.map((q, idx) => {
          const ans = activeAttempt.answers?.[q.id];
          const answered = hasAnswerValue(q, ans);
          const flagged = Boolean(activeAttempt.flags?.[q.id]);
          let cls = '';
          if (idx === activeAttempt.currentIndex && !uiState.showSummary) cls = 'current';
          else if (answered && isRevealedMode) cls = isAnswerCorrect(q, ans) ? 'correct' : 'wrong';
          else if (answered) cls = 'answered';

          return el(
            'button',
            {
              type: 'button',
              className: `qmap-cell${cls ? ' ' + cls : ''}`,
              'aria-label': `${idx + 1}. ${q.topic}`,
              onClick: () => goToQuestion(idx)
            },
            String(idx + 1),
            flagged && el('span', { className: 'qmap-flag-dot' })
          );
        })
      ),
      !activeAttempt.completedAt && el(
        'button',
        {
          type: 'button',
          className: 'primary',
          style: { width: '100%', marginTop: '4px' },
          onClick: completeCurrentAttempt
        },
        tr('finishGrade')
      )
    )
  );
}

function renderPaneTopbar(snap) {
  const spaces = getSpaces(snap);
  return el(
    'header',
    { className: 'pane-topbar' },
    el(
      'div',
      { className: 'segmented-tabs', role: 'tablist' },
      [
        ['play', tr('navPlay')],
        ['library', tr('navLibrary')],
        ['stats', tr('navStats')],
        ['create', tr('navCreate')]
      ].map(([id, label]) => el(
        'button',
        {
          type: 'button',
          role: 'tab',
          'aria-selected': String(uiState.activeView === id),
          className: `seg-tab${uiState.activeView === id ? ' active' : ''}`,
          onClick: () => { uiState.activeView = id; uiState.showPaneMap = false; render(); }
        },
        label
      ))
    ),
    el(
      'div',
      { className: 'player-tools' },
      spaces.length > 1 && el(
        'select',
        {
          className: 'space-select-sm',
          'aria-label': tr('spacesLabel'),
          value: uiState.activeSpaceId,
          onChange: (e) => setActiveSpace(e.target.value)
        },
        el('option', { value: 'all', selected: uiState.activeSpaceId === 'all' }, tr('allSpaces')),
        spaces.map((sp) => el('option', { value: sp.id, selected: uiState.activeSpaceId === sp.id }, displaySpaceName(sp)))
      ),
      renderLocaleButton(),
      uiState.activeView === 'play' && snap.activeQuiz && el(
        'button',
        {
          type: 'button',
          className: 'icon-btn',
          title: tr('qMapTitle'),
          'aria-label': tr('qMapTitle'),
          'aria-expanded': String(uiState.showPaneMap),
          onClick: () => { uiState.showPaneMap = !uiState.showPaneMap; render(); }
        },
        svgIcon('grid', 14)
      )
    )
  );
}

function renderMainStageContent(surface) {
  if (uiState.activeView === 'library') return renderLibraryView();
  if (uiState.activeView === 'stats') return renderStatsView();
  if (uiState.activeView === 'create') return renderCreateView();
  return renderPlayView(surface);
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;

  const surface = computeSurfaceMode();
  lastSurface = surface;
  document.body.dataset.surface = surface;
  document.documentElement.lang = uiState.locale;

  if (!uiState.snapshot) {
    root.replaceChildren(
      el('div', { className: 'inline-shell' }, el('span', { className: 'footer-hint-text' }, tr('loading')))
    );
    return;
  }

  const toastEl = uiState.toast
    ? el('div', { className: `toast${uiState.toast.isError ? ' error' : ''}`, role: 'status', 'aria-live': 'polite' }, uiState.toast.text)
    : null;

  if (surface === 'inline') {
    root.replaceChildren(renderPlayView('inline'), toastEl);
    return;
  }

  if (surface === 'studio-pane') {
    const { activeQuiz, activeAttempt } = uiState.snapshot;
    let paneMapDrawer = null;

    if (uiState.showPaneMap && uiState.activeView === 'play' && activeQuiz && activeAttempt) {
      const orderedQuestions = getOrderedQuestions(activeQuiz, activeAttempt);
      const isRevealedMode = activeAttempt.mode === 'practice' || Boolean(activeAttempt.completedAt);
      paneMapDrawer = el(
        'div',
        { className: 'inline-popover', style: { marginBottom: '12px' } },
        el('div', { className: 'mono-label' }, tr('qMapLabel')),
        el(
          'div',
          { className: 'qmap-grid' },
          orderedQuestions.map((q, idx) => {
            const ans = activeAttempt.answers?.[q.id];
            const answered = hasAnswerValue(q, ans);
            const flagged = Boolean(activeAttempt.flags?.[q.id]);
            let cls = '';
            if (idx === activeAttempt.currentIndex && !uiState.showSummary) cls = 'current';
            else if (answered && isRevealedMode) cls = isAnswerCorrect(q, ans) ? 'correct' : 'wrong';
            else if (answered) cls = 'answered';
            return el(
              'button',
              {
                type: 'button',
                className: `qmap-cell${cls ? ' ' + cls : ''}`,
                onClick: () => { uiState.showPaneMap = false; goToQuestion(idx); }
              },
              String(idx + 1),
              flagged && el('span', { className: 'qmap-flag-dot' })
            );
          })
        )
      );
    }

    root.replaceChildren(
      el(
        'div',
        { className: 'studio-shell' },
        renderPaneTopbar(uiState.snapshot),
        el('main', { className: 'studio-main' }, el('div', { className: 'studio-scroll' }, paneMapDrawer, renderMainStageContent('studio-pane'))),
        toastEl
      )
    );
    return;
  }

  const showRightRail = uiState.activeView === 'play' && Boolean(uiState.snapshot.activeQuiz) && window.innerWidth >= 1140;
  root.replaceChildren(
    el(
      'div',
      { className: `studio-shell${showRightRail ? '' : ' no-rail'}` },
      renderStudioSidebar(uiState.snapshot),
      el('main', { className: 'studio-main' }, el('div', { className: 'studio-scroll' }, renderMainStageContent('studio-wide'))),
      showRightRail && renderQuestionMapRail(uiState.snapshot),
      toastEl
    )
  );
}

window.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (!uiState.snapshot?.activeQuiz || !uiState.snapshot?.activeAttempt || uiState.activeView !== 'play' || uiState.showSummary) return;

  const { activeQuiz, activeAttempt } = uiState.snapshot;
  const orderedQuestions = getOrderedQuestions(activeQuiz, activeAttempt);
  const q = orderedQuestions[activeAttempt.currentIndex || 0];
  if (!q) return;
  const optionOrder = activeAttempt.optionOrders?.[q.id] || q.options.map((_, i) => i);

  if (e.key === 'ArrowLeft') {
    if (activeAttempt.currentIndex > 0) goToQuestion(activeAttempt.currentIndex - 1);
  } else if (e.key === 'ArrowRight') {
    if (activeAttempt.currentIndex < orderedQuestions.length - 1) goToQuestion(activeAttempt.currentIndex + 1);
  } else if (e.key === 'h' || e.key === 'H') {
    if (q.hint) { uiState.showHint = !uiState.showHint; render(); }
  } else if (e.key === 'f' || e.key === 'F') {
    toggleFlag(q.id);
  } else if (e.key === 'Enter') {
    if (q.type === 'multi_select' && activeAttempt.mode === 'practice' && !hasAnswerValue(q, activeAttempt.answers?.[q.id])) {
      submitMultiSelect(q);
    } else if (activeAttempt.currentIndex < orderedQuestions.length - 1) {
      goToQuestion(activeAttempt.currentIndex + 1);
    }
  } else {
    const upper = e.key.toUpperCase();
    let idx = LETTERS.indexOf(upper);
    if (idx < 0 && /^[1-6]$/.test(e.key)) idx = Number(e.key) - 1;
    if (idx >= 0 && idx < optionOrder.length) {
      handleAnswerSelect(q, optionOrder[idx]);
    }
  }
});

window.addEventListener('resize', () => {
  const nextSurface = computeSurfaceMode();
  const nextWideRail = window.innerWidth >= 1140;
  if (nextSurface !== lastSurface || nextWideRail !== lastWideRail) {
    lastWideRail = nextWideRail;
    render();
  }
});

setInterval(() => {
  const snap = uiState.snapshot;
  if (!snap?.activeQuiz || !snap?.activeAttempt || uiState.activeView !== 'play' || uiState.showSummary) return;
  const { activeQuiz, activeAttempt } = snap;
  if (activeAttempt.completedAt) return;

  activeAttempt.timeSpentSec = (activeAttempt.timeSpentSec || 0) + 1;
  const timerPill = document.getElementById('timer-pill');
  if (timerPill) {
    const info = getTimerText(activeQuiz, activeAttempt);
    timerPill.lastChild.textContent = info.text;
    timerPill.classList.toggle('urgent', info.urgent);
  }

  if (activeAttempt.mode === 'exam' && activeQuiz.timeLimitSec > 0 && activeAttempt.timeSpentSec >= activeQuiz.timeLimitSec) {
    showToast(tr('timeUp'));
    completeCurrentAttempt();
  }
}, 1000);

render();

await app.connect();
const hostCtx = app.getHostContext();
applyHostContext(hostCtx);
const caps = app.getHostCapabilities();
uiState.capabilities = {
  canMessage: Boolean(caps?.message),
  canUpdateContext: Boolean(caps?.updateModelContext)
};

if (!uiState.snapshot && !uiState.hasToolResult) {
  const isInlineContainer = uiState.surfaceHint === 'inline' || Boolean(hostCtx?.containerDimensions?.maxHeight);
  const delayMs = isInlineContainer ? 450 : 150;
  setTimeout(async () => {
    if (uiState.hasToolResult || uiState.snapshot) return;
    const seq = ++uiState.bootstrapSeq;
    try {
      if (isInlineContainer) {
        const lookupId = uiState.boundQuizId || uiState.pendingToolInput?.quizId;
        const lookupTitle = uiState.pendingToolInput?.title;
        if (!lookupId && !lookupTitle) return;
        const snap = await callServerTool('quiz_app_bootstrap', {
          quizId: lookupId,
          title: lookupTitle,
          strict: true
        });
        if (uiState.hasToolResult || seq !== uiState.bootstrapSeq) return;
        if (snap && !snap.notFound && snap.activeQuiz) {
          uiState.boundQuizId = snap.activeQuiz.id;
          ingestSnapshot(snap, { resetViewFlags: true });
        }
        return;
      }

      const snap = await callServerTool('quiz_app_bootstrap', {});
      if (uiState.hasToolResult || seq !== uiState.bootstrapSeq) return;
      if (snap && Array.isArray(snap.library)) {
        if (!uiState.surfaceHint) uiState.surfaceHint = 'tab';
        ingestSnapshot(snap, { resetViewFlags: true });
      }
    } catch (err) {
      if (!uiState.hasToolResult) {
        showToast(err.message || tr('loadError'), true);
      }
    }
  }, delayMs);
} else {
  render();
}
