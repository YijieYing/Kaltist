import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRuntime } from '../src/runtime.js';
import { Compat, providers } from '../src/provider.js';

// Credentials stay in process memory. Only environment variable names are reported.
for (const name of ['SWN_key']) {
  if (!process.env[name] && process.platform === 'darwin') {
    try { const value = execFileSync('/bin/launchctl', ['getenv', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); if (value) process.env[name] = value; } catch { /* missing remains explicit */ }
  }
}
const adapter = new Compat(undefined, fetch, 12);
let injected = false, phase, runtime, text = '';
const records = [], tools = [], failures = [], checks = [];
let missing = false;
runtime = await createRuntime({ root: fileURLToPath(new URL('../', import.meta.url)), compat: adapter, maxCalls: 12, maxTokens: 512, onError: message => failures.push({ phase, message }),
  onFrame(frame) {
    if (frame.type !== 'chunk') return;
    const c = frame.chunk;
    if (c.type === 'text-delta') text += c.text;
    if (c.type === 'usage') records.push({ phase, ...c.usage });
    if (c.type === 'finish' && ['error', 'aborted'].includes(c.reason.kind)) failures.push({ phase, ...c.reason });
    if (phase?.endsWith(':steer') && c.type === 'text-delta' && !injected) {
      injected = true; runtime.submit('补充：请在最后另起一行写 STEER_OK。');
    }
  }, onTool: t => tools.push({ phase, name: t.name, isError: Boolean(t.isError) }),
});
try {
  for (const provider of (process.argv[2] ? [process.argv[2]] : ['newapi'])) {
    if (provider !== 'newapi') throw new Error('本冒烟只允许 newapi；DeepSeek 请按 docs/trial-1.md 人工验收');
    if (!process.env[providers[provider].key]) { missing = true; console.log(JSON.stringify({ provider, skipped: `missing ${providers[provider].key}` })); continue; }
    runtime.provider.select(provider, process.argv[3]);
    phase = `${provider}:tools`;
    runtime.submit('必须先调用 read_file 读取 human/design.md，再调用 shell 执行 pwd。两项都完成后，用一句中文说项目名称。');
    await runtime.idle();
    phase = `${provider}:steer`; injected = false; text = '';
    runtime.submit('请写十行关于 Kaltist 的简短设计建议，每行十字左右。');
    await runtime.idle();
    const check = { provider, injected, markerObserved: text.includes('STEER_OK'), toolsVerified: ['read_file', 'shell'].every(name => tools.some(t => t.phase === `${provider}:tools` && t.name === name && !t.isError)) };
    checks.push(check); console.log(JSON.stringify(check));
  }
  console.log(JSON.stringify({ calls: adapter.calls, records, tools, failures }, null, 2));
} finally { await runtime.close(); }
if (failures.length || checks.some(c => !c.injected || !c.markerObserved || !c.toolsVerified)) process.exitCode = 1;
else if (missing) process.exitCode = 2;
