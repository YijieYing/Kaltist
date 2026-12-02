import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createRuntime } from './runtime.js';
import { formatUsage } from './provider.js';
import { redact } from './tools.js';

let failed = false, seenUsage = false, seenFinish = false, routeLabel = '', loginRequested = false;
const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
let authMode = 'api-key';
const authIndex = args.indexOf('--auth');
if (authIndex !== -1) { authMode = args[authIndex + 1]; args.splice(authIndex, 2); }
const loginIndex = args.indexOf('--login');
const startLogin = loginIndex !== -1;
if (startLogin) args.splice(loginIndex, 1);
const runtime = await createRuntime({ root, onError: message => { failed = true; console.error(message); }, onFrame(frame, route) {
  if (frame.type === 'start') {
    seenUsage = false; seenFinish = false;
    const provider = route?.provider ?? runtime.provider.snapshot().provider;
    routeLabel = `${provider === 'newapi' ? 'newapi' : 'deepseek'} model=${route?.model ?? runtime.provider.snapshot().model} auth=${provider === 'deepseek-account' ? 'account' : 'api-key'}`;
    process.stdout.write(`\n[step ${frame.step} ${routeLabel}]\n`);
  }
  if (frame.type === 'chunk') {
    const c = frame.chunk;
    if (c.type === 'finish') seenFinish = true;
    if (c.type === 'text-delta') process.stdout.write(redact(c.text));
    if (c.type === 'usage') { seenUsage = true; console.log(`\n[${routeLabel} ${formatUsage(c.usage)}]`); }
    if (c.type === 'finish' && ['error', 'aborted'].includes(c.reason.kind)) { failed = true; console.error('\n[请求失败或取消]'); }
  }
  if (frame.type === 'end' && !seenFinish) { failed = true; console.error('\n[请求未完成或已取消]'); }
  if (frame.type === 'end' && !seenUsage) console.log(`\n[${routeLabel} ${formatUsage(null)}]`);
}, onTool: t => console.log(`\n[tool ${t.name}: ${t.isError ? 'error' : 'ok'}]`) });
const lifetime = new AbortController();
const watcher = (async () => {
  let previous;
  for await (const { state } of runtime.auth.watch(lifetime.signal)) {
    if (!loginRequested) continue;
    const phase = state.attempt?.phase;
    if (phase === previous) continue;
    previous = phase;
    if (phase === 'waiting-browser') console.log(`请在本机浏览器打开完成授权：\n${state.attempt.authorizeUrl}`);
    else if (phase) console.log(`[login ${phase}]`);
  }
})().catch(() => { if (!lifetime.signal.aborted) console.error('[账号状态订阅失败]'); });
async function login() { loginRequested = true; await runtime.auth.login(); }
try {
  runtime.provider.authenticate(authMode);
  if (args[0] === '--once') {
    if (startLogin) throw new Error('--login 只用于交互模式');
    if (!args[1]) throw new Error('用法：--auth api-key|account --once "提示词" [provider] [model]');
    if (args[2]) runtime.provider.select(args[2], args[3]);
    runtime.submit(args[1]); await runtime.idle();
  } else {
    console.log('Kaltist 1 | /provider deepseek|newapi [model] | /auth [api-key|account] | /login | /logout | /quit\n流式期间直接输入：下一步处理。每进程最多 30 次模型步骤。');
    if (startLogin) await login();
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
    let commands = Promise.resolve();
    rl.on('line', line => {
      // Serialize async control commands; a following prompt sees their completed state.
      commands = commands.then(async () => {
        if (line === '/quit') { runtime.agent.cancel({ kind: 'user' }); rl.close(); return; }
        if (line.startsWith('/provider ')) { const [, name, model] = line.trim().split(/\s+/); console.log('[下一请求路由]', runtime.provider.select(name, model)); return; }
        if (line === '/auth' || line.startsWith('/auth ')) {
          const mode = line.trim().split(/\s+/)[1];
          if (mode) runtime.provider.authenticate(mode);
          console.log('[auth]', runtime.provider.status(), await runtime.auth.status()); return;
        }
        if (line === '/login') { await login(); return; }
        if (line === '/logout') { await runtime.auth.logout(); console.log('[auth] signed-out（本地凭据已删除；远端撤销在后台执行）'); return; }
        if (line.startsWith('/')) throw new Error('未知命令');
        runtime.submit(line);
      }).catch(error => console.error(redact(error.message)));
    });
    rl.on('SIGINT', () => { runtime.agent.cancel({ kind: 'user' }); rl.close(); });
    await new Promise(resolve => rl.once('close', resolve));
    await commands;
    await runtime.idle();
  }
} catch (error) { failed = true; console.error(redact(error.message)); }
finally { lifetime.abort(); await watcher; await runtime.close(); }
if (failed) process.exitCode = 1;
