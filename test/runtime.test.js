import test from 'node:test';
import assert from 'node:assert/strict';
import { LlmAdapter } from '@deepseek-ai/dsh-llm';
import { createRuntime } from '../src/runtime.js';
import { Provider, usage, formatUsage, events, messagesFor, Compat } from '../src/provider.js';
import { read, shell } from '../src/tools.js';
import { mkdtemp, symlink, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

async function* text(value) {
  yield { type: 'block-start', index: 0, blockType: 'text' };
  yield { type: 'text-delta', index: 0, text: value };
  yield { type: 'block-end', index: 0, block: { type: 'text', text: value } };
  yield { type: 'finish', reason: { kind: 'stop' } };
}
const deferred = () => { let resolve; const promise = new Promise(r => resolve = r); return { promise, resolve }; };

test('provider validates switching atomically and snapshots isolate in-flight route', () => {
  const p = new Provider(), old = p.snapshot(); p.select('newapi', 'other-model');
  assert.equal(old.provider, 'deepseek'); assert.equal(p.snapshot().model, 'other-model');
  assert.throws(() => p.select('__proto__')); assert.equal(p.snapshot().provider, 'newapi');
  assert.throws(() => p.select('deepseek', 'bad model')); assert.equal(p.snapshot().provider, 'newapi');
});
test('usage separates cached input, preserves zero, reports missing instead of zero', () => {
  assert.deepEqual(usage({ prompt_tokens: 100, completion_tokens: 10, prompt_cache_hit_tokens: 80, prompt_cache_miss_tokens: 20 }), { inputTokens: 20, outputTokens: 10, totalTokens: 110, cacheReadTokens: 80 });
  assert.equal(usage({ prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 0 } }).cacheReadTokens, 0);
  assert.equal(usage({ prompt_tokens: 10, completion_tokens: 2, prompt_cache_hit_tokens: 11 }).cacheReadTokens, undefined);
  assert.equal(usage({}), null); assert.equal(usage({ prompt_tokens: -1, completion_tokens: 0 }), null);
  assert.match(formatUsage(usage({ prompt_tokens: 10, completion_tokens: 2 })), /input=10 output=2 cache_hit=\?/);
});
test('SSE handles byte boundaries, CRLF, comments and truncated frames', async () => {
  const bytes = Buffer.from(': ping\r\n\r\ndata: {"text":"你好"}\r\n\r\ndata: [DONE]\n\n');
  async function* source() { for (const b of bytes) yield Uint8Array.of(b); }
  assert.deepEqual(await Array.fromAsync(events(source())), [{ text: '你好' }]);
  await assert.rejects(async () => Array.fromAsync(events([Buffer.from('data: {')])));
});
test('DSH accepts steering during stream, FIFO, and switches next request without losing history', async () => {
  const entered = deferred(), release = deferred(), requests = [];
  class Fake extends LlmAdapter {
    async *stream(options) {
      requests.push(options);
      if (requests.length === 1) {
        yield { type: 'text-delta', index: 0, text: 'partial' }; entered.resolve(); await release.promise;
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'partial' } };
        yield { type: 'finish', reason: { kind: 'stop' } };
      } else yield* text('done');
    }
  }
  const r = await createRuntime({ adapter: new Fake() });
  try {
    r.submit('first'); await entered.promise;
    r.provider.select('newapi', 'fake-model'); r.submit('second'); r.submit('third');
    assert.equal(requests.length, 1); release.resolve(); await r.idle();
    assert.equal(requests.length, 2); assert.equal(requests[0].provider, 'deepseek'); assert.equal(requests[1].provider, 'newapi');
    const content = requests[1].messages.flatMap(m => m.content).filter(b => b.type === 'text').map(b => b.text);
    assert.deepEqual(content.filter(t => !t.startsWith('[model changed:')).slice(-4), ['first', 'partial', 'second', 'third']);
    r.submit('fourth'); await r.idle(); assert.equal(requests.length, 3);
  } finally { release.resolve(); await r.close(); }
});
test('DSH executes tools and sends results before queued steering', async () => {
  const requests = [], results = []; let r;
  class Fake extends LlmAdapter {
    async *stream(options) {
      requests.push(options);
      if (requests.length === 1) {
        assert.ok(options.tools.some(t => t.name === 'read_file'));
        r.submit('after tools');
        yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'read-1', name: 'read_file', arguments: '{"path":"human/design.md"}' } };
        yield { type: 'block-end', index: 1, block: { type: 'tool-call', id: 'shell-1', name: 'shell', arguments: '{"command":"pwd"}' } };
        yield { type: 'finish', reason: { kind: 'tool-calls' } };
      } else yield* text('done');
    }
  }
  r = await createRuntime({ adapter: new Fake(), onTool: t => results.push(t) });
  try {
    r.submit('tools'); await r.idle(); assert.equal(requests.length, 2); assert.equal(results.length, 2);
    const messages = requests[1].messages;
    assert.equal(messages.filter(m => m.role === 'tool').length, 2);
    assert.ok(messages.find(m => m.role === 'tool').content[0].text.includes('Kaltist'));
    assert.equal(messages.at(-1).content[0].text, 'after tools');
  } finally { await r.close(); }
});
test('read and shell refuse escapes, symlinks, secrets and command injection', async () => {
  for (const path of ['../README.md', '/etc/passwd', '.env', 'src/../.env']) await assert.rejects(read(process.cwd(), path));
  for (const cmd of ['env', 'ls; env', 'pwd > x', 'curl x', '$(env)', 'constructor']) await assert.rejects(shell(process.cwd(), cmd));
  assert.equal((await shell(process.cwd(), 'pwd')).trim(), process.cwd());
  await mkdir(join(process.cwd(), '.kaltist'), { recursive: true });
  const dir = await mkdtemp(join(process.cwd(), '.kaltist/test-'));
  try { await mkdir(join(dir, 'src')); await writeFile(join(dir, 'README.md'), 'ok'); await symlink('../README.md', join(dir, 'src/link.md')); await assert.rejects(read(dir, 'src/link.md')); }
  finally { await rm(dir, { recursive: true }); }
});
test('reasoning stays separate and tool call identities survive wire mapping', () => {
  const m = [{ role: 'assistant', content: [{ type: 'reasoning', text: 'think' }, { type: 'tool-call', id: 'a', name: 'shell', arguments: '{}' }] }, { role: 'tool', toolCallId: 'a', content: [{ type: 'text', text: 'ok' }] }];
  assert.equal(messagesFor(m, true)[0].reasoning_content, 'think');
  assert.equal(messagesFor(m, false)[0].reasoning_content, undefined);
  assert.equal(messagesFor(m, true)[1].tool_call_id, 'a');
});
test('HTTP errors redact response bodies and budget blocks further requests', async () => {
  const previous = process.env.DEEPSEEK_API_KEY; process.env.DEEPSEEK_API_KEY = 'test-credential';
  try {
    let calls = 0;
    const adapter = new Compat(undefined, async () => { calls++; return new Response('sensitive body', { status: 401 }); }, 1);
    const opts = { provider: 'deepseek', model: 'fake', messages: [] };
    await assert.rejects(async () => Array.fromAsync(adapter.stream(opts)), /HTTP 401/);
    await assert.rejects(async () => Array.fromAsync(adapter.stream(opts)), /上限/); assert.equal(calls, 1);
  } finally { if (previous === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = previous; }
});

test('compat adapter streams reasoning, fragmented tools and actual usage through DSH', async () => {
  const old = process.env.DEEPSEEK_API_KEY; process.env.DEEPSEEK_API_KEY = 'test-credential';
  try {
    let request;
    const chunks = [
      { choices: [{ delta: { reasoning_content: 'reason' } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-1', function: { name: 'shell', arguments: '{"com' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'mand":"pwd"}' } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      { choices: [], usage: { prompt_tokens: 20, completion_tokens: 8, prompt_cache_hit_tokens: 10 } },
    ];
    const adapter = new Compat(undefined, async (_, init) => { request = JSON.parse(init.body); return new Response(chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n'); });
    const output = await Array.fromAsync(adapter.stream({ provider: 'deepseek', model: 'deepseek-reasoner', messages: [], tools: [], maxTokens: 99 }));
    assert.equal(request.max_tokens, 99); assert.equal(request.stream_options.include_usage, true);
    assert.equal(output.find(c => c.type === 'reasoning-delta').text, 'reason');
    assert.deepEqual(output.filter(c => c.type === 'block-end').at(-1).block, { type: 'tool-call', id: 'call-1', name: 'shell', arguments: '{"command":"pwd"}' });
    assert.equal(output.at(-2).usage.cacheReadTokens, 10); assert.equal(output.at(-1).reason.kind, 'tool-calls');
  } finally { if (old === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = old; }
});
test('cancellation drains a live DSH stream without executing partial tool calls', async () => {
  const entered = deferred(); let executed = false;
  class Fake extends LlmAdapter {
    async *stream({ signal }) {
      yield { type: 'tool-call-delta', index: 0, id: 'partial', name: 'shell', argumentsDelta: '{' };
      entered.resolve();
      await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
      signal.throwIfAborted();
    }
  }
  const r = await createRuntime({ adapter: new Fake(), onTool: () => { executed = true; } });
  r.submit('start'); await entered.promise; await r.close(); assert.equal(executed, false);
});
