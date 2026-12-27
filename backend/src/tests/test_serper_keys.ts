/** Serper keys: a key out of credits or refused is set aside and the next one is used. */
process.env.SERPER_API_KEY = '';
process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
import assert from 'assert';
import { getSerperKeys, getSerperKeysSummary, keyProblem, resetSerperKeys, setUiSerperKeys, withSerperKey, NoSearchKeyError } from '../services/serperKeys';

let passed = 0;
const test = async (name: string, fn: () => Promise<void> | void) => {
  resetSerperKeys();
  await fn();
  passed++;
  console.log(`[PASS] ${name}`);
};

(async () => {
  await test('keys from Settings and the server are combined without duplicates', () => {
    process.env.SERPER_API_KEY_2 = 'env-two';
    process.env.SERPER_API_KEYS = 'env-one, ui-a';
    setUiSerperKeys(['ui-a', 'ui-b', 'ui-a']);
    assert.deepStrictEqual(getSerperKeys(), ['ui-a', 'ui-b', 'env-one', 'env-two']);
    delete process.env.SERPER_API_KEY_2;
    delete process.env.SERPER_API_KEYS;
  });

  await test('answers are read correctly', () => {
    assert.strictEqual(keyProblem(400, 'Not enough credits'), 'empty');
    assert.strictEqual(keyProblem(402, ''), 'empty');
    assert.strictEqual(keyProblem(401, 'Unauthorized'), 'invalid');
    assert.strictEqual(keyProblem(429, 'Too many requests'), 'limited');
    assert.strictEqual(keyProblem(500, 'Server error'), null);
  });

  await test('a key out of credits is skipped and the next key does the search', async () => {
    setUiSerperKeys(['k1', 'k2', 'k3']);
    const used: string[] = [];
    const value = await withSerperKey(async (key) => {
      used.push(key);
      return key === 'k3' ? { status: 200, message: '', value: 'ok' } : { status: 400, message: key === 'k1' ? 'Not enough credits' : 'Unauthorized' };
    });
    assert.strictEqual(value, 'ok');
    assert.deepStrictEqual(used, ['k1', 'k2', 'k3']);
    // The next search starts on the working key and does not retry the used ones.
    used.length = 0;
    await withSerperKey(async (key) => (used.push(key), { status: 200, message: '', value: 1 }));
    assert.deepStrictEqual(used, ['k3']);
    const s = getSerperKeysSummary();
    assert.deepStrictEqual(s.keys.map((k) => k.status), ['empty', 'invalid', 'ready']);
    assert.strictEqual(s.activeIndex, 2);
  });

  await test('when every key is used up the run is told to stop', async () => {
    setUiSerperKeys(['k1', 'k2']);
    await assert.rejects(
      withSerperKey(async () => ({ status: 400, message: 'Not enough credits' })),
      (err: Error) => err instanceof NoSearchKeyError && /All 2 Serper keys/.test(err.message),
    );
  });

  await test('a server error is not blamed on the key', async () => {
    setUiSerperKeys(['k1', 'k2']);
    const used: string[] = [];
    await assert.rejects(withSerperKey(async (key) => (used.push(key), { status: 500, message: 'oops' })));
    assert.deepStrictEqual(used, ['k1']);
    assert.strictEqual(getSerperKeysSummary().keys[0]!.status, 'ready');
  });

  await test('no key at all gives a clear message', async () => {
    await assert.rejects(withSerperKey(async () => ({ status: 200, message: '' })), /No Serper search key/);
  });

  await test('adding a key again makes it usable again', async () => {
    setUiSerperKeys(['k1']);
    await withSerperKey(async () => ({ status: 400, message: 'Not enough credits' })).catch(() => undefined);
    assert.strictEqual(getSerperKeysSummary().keys[0]!.status, 'empty');
    setUiSerperKeys(['k1']);
    assert.strictEqual(getSerperKeysSummary().keys[0]!.status, 'ready');
  });

  console.log(`=== SERPER KEYS: ${passed} passed ===`);
})().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
