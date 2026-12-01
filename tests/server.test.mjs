import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { APP_MIME, APP_URI, createQuizMcpServer } from '../server/index.mjs';

const repoRoot = resolve(import.meta.dirname, '..');

test('mcp server: exposes inline + studio tools, serves ui resource, and handles empty state + attempts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-quiz-mcp-test-'));
  const { server } = createQuizMcpServer({
    dataDir: dir,
    htmlPath: join(repoRoot, 'dist', 'app.html')
  });

  const client = new Client({ name: 'test-client', version: '1.0.0' }, { capabilities: {} });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  await client.connect(clientTransport);

  try {
    const toolsRes = await client.listTools();
    const byName = new Map(toolsRes.tools.map((t) => [t.name, t]));

    assert.ok(byName.has('quiz_present'));
    assert.ok(byName.has('open_quiz_studio'));
    assert.ok(byName.has('quiz_list'));
    assert.ok(byName.has('quiz_get_review'));
    assert.ok(byName.has('quiz_app_bootstrap'));
    assert.ok(byName.has('quiz_app_save_attempt'));

    const presentMeta = byName.get('quiz_present')._meta;
    assert.equal(presentMeta.ui.resourceUri, APP_URI);
    assert.equal(presentMeta['com.google.antigravity/ui'], undefined);

    const studioMeta = byName.get('open_quiz_studio')._meta;
    assert.equal(studioMeta.ui.resourceUri, APP_URI);
    assert.deepEqual(
      studioMeta['com.google.antigravity/ui'].entrypoints.map((e) => e.type),
      ['aux_pane', 'global']
    );

    assert.deepEqual(byName.get('quiz_app_bootstrap')._meta.ui.visibility, ['app']);

    // Read UI HTML resource
    const resRead = await client.readResource({ uri: APP_URI });
    assert.equal(resRead.contents[0].mimeType, APP_MIME);
    assert.match(resRead.contents[0].text, /Antigravity Quiz Studio/);

    // Call open_quiz_studio on empty store (entrypoint launch simulation)
    const studioCall = await client.callTool({ name: 'open_quiz_studio', arguments: {} });
    assert.equal(studioCall.structuredContent.surfaceHint, 'tab');
    assert.equal(studioCall.structuredContent.activeQuiz, null);
    assert.equal(studioCall.structuredContent.library.length, 0);

    // Call quiz_present with brand new inline quiz
    const presentCall = await client.callTool({
      name: 'quiz_present',
      arguments: {
        title: 'Networking Basics',
        subject: 'Computer Networks',
        mode: 'practice',
        questions: [
          {
            type: 'mcq',
            topic: 'TCP/UDP',
            question: 'Which transport protocol is connection-oriented?',
            options: ['UDP', 'TCP', 'ICMP'],
            answer: 1,
            explanation: 'TCP establishes a session using a 3-way handshake.'
          }
        ]
      }
    });
    assert.equal(presentCall.structuredContent.surfaceHint, 'inline');
    assert.equal(presentCall.structuredContent.library.length, 1);

    const quiz = presentCall.structuredContent.activeQuiz;
    const attempt = presentCall.structuredContent.activeAttempt;
    attempt.answers[quiz.questions[0].id] = 0; // intentionally wrong
    attempt.completedAt = new Date().toISOString();

    await client.callTool({
      name: 'quiz_app_save_attempt',
      arguments: { quizId: quiz.id, attempt }
    });

    const reviewCall = await client.callTool({
      name: 'quiz_get_review',
      arguments: { quizId: quiz.id }
    });
    assert.equal(reviewCall.structuredContent.missedQuestions.length, 1);
    assert.equal(reviewCall.structuredContent.evaluation.accuracyPct, 0);
    assert.equal(presentCall.structuredContent.pinnedQuizId, quiz.id);

    // Simulate a second chat launching a different quiz (Chapter 2)
    const ch2Call = await client.callTool({
      name: 'quiz_present',
      arguments: {
        title: 'Chapter 2 Quiz',
        subject: 'Topic B',
        questions: [
          {
            type: 'true_false',
            topic: 'B',
            question: 'True or false?',
            answer: true
          }
        ]
      }
    });
    assert.equal(ch2Call.structuredContent.pinnedQuizId, ch2Call.structuredContent.activeQuiz.id);

    // Bootstrapping Chat 1's pinned quizId strictly must still return Chat 1's quiz, not Chapter 2
    const bootCh1 = await client.callTool({
      name: 'quiz_app_bootstrap',
      arguments: { quizId: quiz.id, strict: true }
    });
    assert.equal(bootCh1.structuredContent.notFound, false);
    assert.equal(bootCh1.structuredContent.activeQuiz.id, quiz.id);

    // Title-based strict lookup also resolves Chapter 1 accurately
    const bootByTitle = await client.callTool({
      name: 'quiz_app_bootstrap',
      arguments: { title: 'Networking Basics', strict: true }
    });
    assert.equal(bootByTitle.structuredContent.notFound, false);
    assert.equal(bootByTitle.structuredContent.activeQuiz.id, quiz.id);

    // Deleted/unknown quizId in strict mode returns notFound instead of Chapter 2
    const bootMissing = await client.callTool({
      name: 'quiz_app_bootstrap',
      arguments: { quizId: 'deleted_quiz_id', strict: true }
    });
    assert.equal(bootMissing.structuredContent.notFound, true);
    assert.equal(bootMissing.structuredContent.activeQuiz, null);

    // Spaces tools: create, list, filter, move, and delete
    const createdSpace = await client.callTool({
      name: 'quiz_spaces',
      arguments: { action: 'create', name: 'Exam Prep', color: '#10B981' }
    });
    const examSpace = createdSpace.structuredContent.createdSpace;
    assert.equal(examSpace.name, 'Exam Prep');

    await client.callTool({
      name: 'quiz_app_move_quiz',
      arguments: { quizId: quiz.id, spaceId: examSpace.id }
    });

    const filteredList = await client.callTool({
      name: 'quiz_list',
      arguments: { space: 'Exam Prep' }
    });
    assert.equal(filteredList.structuredContent.quizzes.length, 1);
    assert.equal(filteredList.structuredContent.quizzes[0].id, quiz.id);
    assert.equal(filteredList.structuredContent.overallAccuracyPct, 0);

    const afterSpaceDelete = await client.callTool({
      name: 'quiz_app_delete_space',
      arguments: { spaceId: examSpace.id }
    });
    assert.equal(afterSpaceDelete.structuredContent.library.find((q) => q.id === quiz.id).spaceId, 'space_general');
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bundled dist/server.mjs boots cleanly over stdio and serves ui resource', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-quiz-bundle-test-'));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(repoRoot, 'dist', 'server.mjs'), `--data-dir=${dir}`]
  });
  const client = new Client({ name: 'bundle-test-client', version: '1.0.0' }, { capabilities: {} });

  try {
    await client.connect(transport);
    const toolsRes = await client.listTools();
    assert.ok(toolsRes.tools.some((t) => t.name === 'quiz_present'));
    const resRead = await client.readResource({ uri: APP_URI });
    assert.equal(resRead.contents[0].mimeType, APP_MIME);
    assert.match(resRead.contents[0].text, /Antigravity Quiz Studio/);
  } finally {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
