/** Progress board: kept for pages opened later, and the phone is updated a few times per step, not per lead. */
import assert from 'assert';
import path from 'path';

// Stand-ins for the socket server and phone notifications.
const emitted: any[] = [];
const pushed: any[] = [];
const stub = (file: string, exports: any) => {
  const id = require.resolve(path.join(__dirname, file));
  require.cache[id] = { id, filename: id, loaded: true, exports } as any;
};
stub('../index', { io: { to: () => ({ emit: (_e: string, data: any) => emitted.push(data) }) } });
stub('../services/pushService', { notify: (_u: string, m: any) => pushed.push(m) });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const board = require('../services/progressBoard') as typeof import('../services/progressBoard');

let passed = 0;
const test = (name: string, fn: () => void) => {
  board.resetProgressBoard();
  emitted.length = 0;
  pushed.length = 0;
  fn();
  passed++;
  console.log(`[PASS] ${name}`);
};

const realNow = Date.now;
let now = 1_000_000;
Date.now = () => now;

test('the latest step is kept, so a page opened later shows it', () => {
  board.reportProgress('u1', { campaignId: 'CMP-1', stage: 'AI Analysis', status: 'Running', total: 7, completed: 2 });
  const live = board.currentProgress('CMP-1')!;
  assert.strictEqual(live.status, 'Running');
  assert.strictEqual(live.completed, 2);
  assert.ok(live.updatedAt, 'has a time');
  assert.strictEqual((live as any).userId, undefined, 'user id is not sent out');
  assert.strictEqual(emitted[0].campaignId, 'CMP-1');
  assert.ok(emitted[0].updatedAt);
});

test('a finished step is shown for a while, then dropped', () => {
  board.reportProgress('u1', { campaignId: 'CMP-2', stage: 'Email Generation', status: 'completed', total: 7, completed: 7, updatedAt: new Date(now).toISOString() });
  assert.ok(board.currentProgress('CMP-2'));
  board.reportProgress('u1', { campaignId: 'CMP-3', stage: 'Email Generation', status: 'completed', total: 7, completed: 7, updatedAt: new Date(now - 20 * 60_000).toISOString() });
  assert.strictEqual(board.currentProgress('CMP-3'), undefined);
});

test('the phone gets a few quiet updates per step, not one per lead', () => {
  for (let done = 0; done <= 100; done++) {
    now += 2_000; // a lead every 2 seconds
    board.reportProgress('u1', { campaignId: 'CMP-4', stage: 'AI Analysis', status: 'running', total: 100, completed: done });
  }
  const running = pushed.filter((m) => m.quiet);
  assert.ok(running.length >= 3 && running.length <= 6, `got ${running.length} updates`);
  assert.ok(running.every((m) => m.tag === 'progress-CMP-4'), 'they replace each other');
  assert.match(running[0].body, /▱/);
  board.reportProgress('u1', { campaignId: 'CMP-4', stage: 'AI Analysis', status: 'completed', total: 100, completed: 100 });
  const last = pushed[pushed.length - 1];
  assert.strictEqual(last.quiet, false, 'the end of a step makes a sound');
  assert.match(last.body, /AI analysis finished: 100 of 100/);
  // The same "finished" twice is notified once.
  board.reportProgress('u1', { campaignId: 'CMP-4', stage: 'AI Analysis', status: 'completed', total: 100, completed: 100 });
  assert.strictEqual(pushed[pushed.length - 1], last);
});

test('a new step notifies straight away', () => {
  board.reportProgress('u1', { campaignId: 'CMP-5', stage: 'AI Analysis', status: 'running', total: 10, completed: 9 });
  board.reportProgress('u1', { campaignId: 'CMP-5', stage: 'Email Generation', status: 'running', total: 10, completed: 0 });
  assert.strictEqual(pushed.length, 2);
  assert.match(pushed[1].title, /Writing emails/);
});

test('progress bar text', () => {
  assert.strictEqual(board.progressBar(0, 0), '▱▱▱▱▱▱▱▱▱▱ 0%');
  assert.strictEqual(board.progressBar(45, 100), '▰▰▰▰▰▱▱▱▱▱ 45%');
  assert.strictEqual(board.progressBar(7, 7), '▰▰▰▰▰▰▰▰▰▰ 100%');
});

Date.now = realNow;
console.log(`=== PROGRESS BOARD: ${passed} passed ===`);
