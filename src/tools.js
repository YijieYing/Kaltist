import { realpath, open } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
export function redact(text) {
  for (const name of ['DEEPSEEK_API_KEY', 'SWN_key']) {
    const secret = process.env[name]?.trim();
    if (secret) text = text.split(secret).join('[REDACTED]');
  }
  return text;
}
export async function read(root, path) {
  if (typeof path !== 'string' || !/^(README\.md|package\.json|last\.md|human\/design\.md|(?:src|test|docs)\/[a-zA-Z0-9_./-]+\.(?:js|md|json))$/.test(path)) throw new Error('路径不在试验读取白名单');
  if (path.split('/').some(p => p.startsWith('.'))) throw new Error('拒绝隐藏或上级路径');
  const base = await realpath(root), target = await realpath(resolve(base, path));
  const rel = relative(base, target);
  if (rel.startsWith(`..${sep}`) || rel === '..' || rel.startsWith(sep) || rel.split(sep).some(p => p.startsWith('.'))) throw new Error('路径越界');
  // Refuse symlinks even when they point inside the workspace.
  if (target !== resolve(base, path)) throw new Error('拒绝符号链接');
  const file = await open(target, 'r');
  try {
    if (!(await file.stat()).isFile()) throw new Error('仅支持普通文件');
    const buffer = Buffer.alloc(16_384);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    return redact(buffer.subarray(0, bytesRead).toString('utf8'));
  } finally { await file.close(); }
}
export async function shell(root, command, signal) {
  const allowed = { pwd: '/bin/pwd', ls: '/bin/ls' };
  if (!Object.hasOwn(allowed, command)) throw new Error('受限 shell 只接受 pwd 或 ls；不能带参数、重定向或管道');
  const { stdout } = await run('/bin/sh', ['-c', allowed[command]], {
    cwd: root, env: { PATH: '/usr/bin:/bin', LANG: 'C' }, timeout: 3000, maxBuffer: 16_384, signal,
  });
  return redact(stdout);
}
export function registerTools(ctx, root) {
  const register = (name, description, property, execute, values) => ctx.tools.register({
    name, description,
    parameters: { type: 'object', properties: { [property]: { type: 'string', ...(values ? { enum: values } : {}) } }, required: [property], additionalProperties: false },
    output: { schema: { type: 'string' }, render: (_, value) => [{ type: 'text', text: value }] },
    execute: async (args, exec) => {
      if (!args || typeof args[property] !== 'string' || Object.keys(args).length !== 1) throw new Error('参数无效');
      exec.signal.throwIfAborted();
      return execute(args[property], exec.signal);
    },
  });
  register('read_file', '读取项目白名单内文本文件，最多 16KiB。支持 README.md、human/design.md、src、test、docs。', 'path', path => read(root, path));
  register('shell', '只读受限 shell。只可执行固定命令 pwd 或 ls，不可带参数。', 'command', (cmd, signal) => shell(root, cmd, signal), ['pwd', 'ls']);
}
