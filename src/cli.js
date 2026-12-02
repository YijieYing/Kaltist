import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createRuntime } from './runtime.js';
import { formatUsage } from './provider.js';
import { redact } from './tools.js';

let failed = false, seenUsage = false;
const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = await createRuntime({ root, onError: message => { failed = true; console.error(message); }, onFrame(frame) {
  if (frame.type === 'start') { seenUsage = false; process.stdout.write(`\n[step ${frame.step}]\n`); }
  if (frame.type === 'chunk') {
    const c = frame.chunk;
    if (c.type === 'text-delta') process.stdout.write(redact(c.text));
    if (c.type === 'usage') { seenUsage = true; console.log(`\n[${formatUsage(c.usage)}]`); }
    if (c.type === 'finish' && ['error', 'aborted'].includes(c.reason.kind)) { failed = true; console.error('\n[请求失败]', redact(JSON.stringify(c.reason))); }
  }
  if (frame.type === 'end' && !seenUsage) console.log(`\n[${formatUsage(null)}]`);
}, onTool: t => console.log(`\n[tool ${t.name}: ${t.isError ? 'error' : 'ok'}]`) });
const args = process.argv.slice(2);
try {
  if (args[0] === '--once') {
    if (!args[1]) throw new Error('用法：--once "提示词" [provider] [model]');
    if (args[2]) runtime.provider.select(args[2], args[3]);
    runtime.submit(args[1]); await runtime.idle();
  } else {
    console.log('Kaltist 0-B | /provider deepseek|newapi [model] | /quit\n流式期间直接输入：下一步处理。每进程最多 30 次请求。');
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
    rl.on('line', line => {
      try {
        if (line === '/quit') { runtime.agent.cancel({ kind: 'user' }); rl.close(); return; }
        if (line.startsWith('/provider ')) { const [, name, model] = line.trim().split(/\s+/); console.log('[下一请求路由]', runtime.provider.select(name, model)); return; }
        runtime.submit(line);
      } catch (error) { console.error(redact(error.message)); }
    });
    rl.on('SIGINT', () => { runtime.agent.cancel({ kind: 'user' }); rl.close(); });
    await new Promise(resolve => rl.once('close', resolve));
    await runtime.idle();
  }
} catch (error) { failed = true; console.error(redact(error.message)); }
finally { await runtime.close(); }
if (failed) process.exitCode = 1;
