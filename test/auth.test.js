import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createRuntime } from '../src/runtime.js';
import { Compat, formatUsage } from '../src/provider.js';

const apiKey = 'fake-api-key', token = 'fake-account-grant';
function messages({ usage = { input_tokens: 20, cache_read_input_tokens: 80, cache_creation_input_tokens: 5 }, tool = false } = {}) {
  return [
    { type: 'message_start', message: { usage: { ...usage, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: tool ? { type: 'tool_use', id: 'call-1', name: 'shell', input: {} } : { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: tool ? { type: 'input_json_delta', partial_json: '{"command":"pwd"}' } : { type: 'text_delta', text: '你好 OK' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: tool ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 7 } },
    { type: 'message_stop' },
  ].map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
}
async function fixture() {
  await mkdir(join(process.cwd(), '.kaltist'), { recursive: true });
  const stateDir = await mkdtemp(join(process.cwd(), '.kaltist/auth-test-'));
  const requests = [], frames = [], errors = [], results = [];
  let init, origin, reject = false, hold = false, held, nextUsage, tool = false;
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    requests.push({ path: req.url, headers: req.headers, body });
    const json = data => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(data)); };
    const platform = data => json({ code: 0, data: { biz_code: 0, biz_data: data } });
    if (req.url.endsWith('/auth_init')) {
      init = body;
      platform({ authorize_url: `${origin}/dsh/authorize`, authorize_id: 'fake-attempt', expires_in: 60 });
    } else if (req.url.endsWith('/auth_exchange')) {
      assert.equal(createHash('sha256').update(body.code_verifier).digest('base64url'), init.code_challenge);
      assert.equal(body.redirect_uri, init.redirect_uri);
      platform({ token, authorized_url: `${origin}/dsh/authorized` });
    } else if (req.url.endsWith('/logout') || req.url.endsWith('/auth_cancel')) platform({});
    else if (req.url === '/models') json({ data: [{ id: 'deepseek-flash', api_capabilities: { anthropic_messages: {} } }] });
    else if (req.url === '/anthropic/v1/messages') {
      if (reject) { res.writeHead(401); res.end(JSON.stringify({ error: { message: token } })); }
      else {
        res.setHeader('content-type', 'text/event-stream');
        if (hold) { held = res; res.write(messages().split('event: message_delta')[0]); }
        else { res.end(messages({ usage: nextUsage, tool })); tool = false; }
      }
    } else { res.writeHead(404); res.end(); }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  origin = `http://127.0.0.1:${server.address().port}`;
  const options = {
    authOptions: { stateDir, account: { platformOrigin: origin, inferenceOrigin: origin, allowLoopbackHttp: true, logoutMaxRetries: 0 } },
    deepseekOptions: { baseURL: `${origin}/anthropic`, thinking: 'disabled' },
    compat: new Compat(undefined, async () => new Response('data: {"choices":[{"delta":{"content":"relay"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')),
    onFrame: f => { if (f.type === 'chunk') frames.push(f.chunk); }, onError: e => errors.push(e), onTool: t => results.push(t),
  };
  let r = await createRuntime(options);
  const wait = async predicate => {
    const deadline = Date.now() + 3000;
    while (!await predicate()) {
      if (Date.now() > deadline) throw new Error('fake server state timed out');
      await new Promise(resolve => setTimeout(resolve, 5));
    }
  };
  return {
    get r() { return r; }, requests, frames, errors, results, stateDir,
    set reject(value) { reject = value; }, set hold(value) { hold = value; }, set usage(value) { nextUsage = value; }, set tool(value) { tool = value; },
    wait,
    async login() {
      await r.auth.login();
      await wait(async () => (await r.auth.status()).attempt === 'waiting-browser');
      assert.equal(init.code_challenge_method, 'S256');
      const bad = await fetch(`${init.redirect_uri}?code=fake-code&state=wrong`);
      assert.equal(bad.status, 400);
      const callback = await fetch(`${init.redirect_uri}?code=fake-code&state=${init.state}`, { redirect: 'manual' });
      assert.equal(callback.status, 302);
      await wait(async () => (await r.auth.status()).account === 'credential-stored');
      assert.equal((await stat(join(stateDir, 'credentials.yaml'))).mode & 0o777, 0o600);
    },
    release() { hold = false; held.end('event: message_delta' + messages().split('event: message_delta')[1]); },
    async restart() { await r.close(); r = await createRuntime(options); },
    async close() { held?.end(); await r.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(stateDir, { recursive: true, force: true }); },
  };
}

// No production endpoint is reachable in this suite. All credentials are synthetic.
test('official API-key plugin: Messages, tools, cache usage, missing key and 401', { timeout: 10000 }, async () => {
  const previous = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = apiKey;
  const f = await fixture();
  try {
    f.tool = true;
    f.r.submit('use shell'); await f.r.idle();
    assert.deepEqual(f.errors, []);
    assert.equal(f.results[0]?.name, 'shell'); assert.equal(f.results[0]?.isError, false);
    const calls = f.requests.filter(r => r.path.endsWith('/messages'));
    assert.equal(calls.length, 2);
    assert.equal(calls[0].headers['x-api-key'], apiKey);
    assert.equal(calls[0].headers['x-dsh-auth-token'], undefined);
    assert.equal(calls[0].body.stream, true);
    assert.ok(calls[1].body.messages.some(m => m.content.some?.(b => b.type === 'tool_result')));
    const u = f.frames.find(c => c.type === 'usage').usage;
    assert.deepEqual(u, { inputTokens: 20, outputTokens: 7, cacheReadTokens: 80, cacheWriteTokens: 5, totalTokens: 112 });
    assert.match(formatUsage(u), /input=105 output=7 cache_hit=80/);
    f.usage = { input_tokens: 10 };
    f.r.submit('no cache fields'); await f.r.idle();
    assert.match(formatUsage(f.frames.filter(c => c.type === 'usage').at(-1).usage), /cache_hit=\?/);
    f.reject = true; f.r.submit('rejected'); await f.r.idle();
    assert.equal(f.errors.length, 1);
    assert.ok(!JSON.stringify(f.frames).includes(token));
    delete process.env.DEEPSEEK_API_KEY;
    // API-key resolution takes a launch snapshot: verify absence in a fresh host.
    await f.restart();
    const before = f.requests.length;
    f.r.submit('missing'); await f.r.idle();
    assert.equal(f.requests.length, before); assert.match(f.errors.at(-1), /MISSING_CREDENTIAL/);
  } finally { await f.close(); if (previous === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = previous; }
});

test('official account service: PKCE login, persistence, route switching, 401 invalidation and logout', { timeout: 10000 }, async () => {
  const oldKey = process.env.DEEPSEEK_API_KEY, oldRelay = process.env.SWN_key;
  process.env.DEEPSEEK_API_KEY = apiKey; process.env.SWN_key = 'fake-relay';
  const f = await fixture();
  try {
    f.r.provider.authenticate('account'); f.r.submit('missing'); await f.r.idle();
    assert.match(f.errors.at(-1), /ACCOUNT_SIGN_IN_REQUIRED/); assert.equal(f.requests.length, 0);
    await f.login();
    await f.restart(); assert.equal((await f.r.auth.status()).account, 'credential-stored');
    f.r.provider.authenticate('account'); f.r.submit('account'); await f.r.idle();
    const accountCall = f.requests.find(r => r.path.endsWith('/messages'));
    assert.equal(accountCall?.headers['x-dsh-auth-token'], token);
    assert.equal(accountCall?.headers['x-api-key'], undefined);
    f.r.provider.authenticate('api-key'); f.r.submit('key'); await f.r.idle();
    assert.equal(f.requests.at(-1).headers['x-api-key'], apiKey);
    f.r.provider.select('newapi'); f.r.submit('relay'); await f.r.idle();
    assert.equal(f.frames.filter(c => c.type === 'text-delta').at(-1).text, 'relay');
    f.r.provider.select('deepseek'); f.r.provider.authenticate('account');
    f.reject = true; f.r.submit('401'); await f.r.idle();
    assert.match(f.errors.at(-1), /ACCOUNT_TOKEN_INVALID/);
    assert.equal((await f.r.auth.status()).account, 'signed-out');
    const before = f.requests.length; f.r.submit('invalidated'); await f.r.idle();
    assert.equal(f.requests.length, before);
    assert.ok(!JSON.stringify(f.frames).includes(token));
    f.reject = false; await f.login();
    await f.r.auth.logout(); assert.equal((await f.r.auth.status()).account, 'signed-out');
    const afterLogout = f.requests.filter(r => r.path.endsWith('/messages')).length;
    f.r.submit('logged out'); await f.r.idle();
    assert.equal(f.requests.filter(r => r.path.endsWith('/messages')).length, afterLogout);
    // Logout removes account grants, not API keys.
    f.r.provider.authenticate('api-key'); f.r.submit('key remains'); await f.r.idle();
    assert.equal(f.requests.at(-1).headers['x-api-key'], apiKey);
  } finally {
    await f.close();
    if (oldKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = oldKey;
    if (oldRelay === undefined) delete process.env.SWN_key; else process.env.SWN_key = oldRelay;
  }
});

test('account logout aborts an in-flight Messages response and denies the next request', { timeout: 10000 }, async () => {
  const f = await fixture();
  try {
    await f.login(); f.r.provider.authenticate('account'); f.hold = true;
    f.r.submit('long response');
    await f.wait(() => f.frames.some(c => c.type === 'text-delta'));
    await f.r.auth.logout(); await f.r.idle();
    assert.equal(f.r.agent.status, 'idle');
    assert.ok(!f.frames.some(c => c.type === 'finish' && c.reason.kind === 'stop'));
    assert.equal((await f.r.auth.status()).account, 'signed-out');
    const before = f.requests.filter(r => r.path.endsWith('/messages')).length;
    f.r.submit('after logout'); await f.r.idle();
    assert.equal(f.requests.filter(r => r.path.endsWith('/messages')).length, before);
  } finally { await f.close(); }
});


test('auth selection during a live Messages stream only affects the next step', { timeout: 10000 }, async () => {
  const previous = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = apiKey;
  const f = await fixture();
  try {
    await f.login(); f.r.provider.authenticate('account'); f.hold = true;
    f.r.submit('first'); await f.wait(() => f.frames.some(c => c.type === 'text-delta'));
    f.r.provider.authenticate('api-key'); f.r.submit('second');
    assert.equal(f.requests.filter(r => r.path.endsWith('/messages')).length, 1);
    f.release(); await f.r.idle();
    const calls = f.requests.filter(r => r.path.endsWith('/messages'));
    assert.equal(calls.length, 2);
    assert.equal(calls[0].headers['x-dsh-auth-token'], token);
    assert.equal(calls[1].headers['x-api-key'], apiKey);
    assert.ok(JSON.stringify(calls[1].body.messages).includes('first'));
    assert.ok(JSON.stringify(calls[1].body.messages).includes('second'));
    assert.deepEqual(f.errors, []);
  } finally { await f.close(); if (previous === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = previous; }
});
