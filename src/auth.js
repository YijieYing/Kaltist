import { join } from 'node:path';
import { mkdir, lstat, chmod } from 'node:fs/promises';
import Credentials from '@deepseek-ai/dsh-credentials-local';
import Authorization from '@deepseek-ai/dsh-authorization';
import Account from '@deepseek-ai/dsh-deepseek-account';
import WebServer from '@deepseek-ai/dsh-host-webserver';

const client = () => ({ version: '0.2.2-rc.5', locale: 'zh-CN', timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60 });

// All storage paths are explicit. Never fall back to DSH_HOME or ~/.dsh.
export async function installAuth(ctx, root, { account = {}, stateDir = join(root, '.kaltist', 'state') } = {}) {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  if ((await lstat(stateDir)).isSymbolicLink()) throw new Error('认证状态目录不能是符号链接');
  await chmod(stateDir, 0o700);
  const path = join(stateDir, 'credentials.yaml');
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('凭据必须是本地普通文件');
    await chmod(path, 0o600);
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await ctx.plugin(Credentials, { path, watch: false });
  await ctx.plugin(Authorization);
  await ctx.plugin(Account, account);
  let server;
  return {
    async status() {
      const state = await ctx.deepseekAccount.getState();
      return { account: state.status, attempt: state.attempt?.phase ?? null,
        apiKey: process.env.DEEPSEEK_API_KEY?.trim() ? '环境变量已设置（未验证）' : '未设置' };
    },
    async login() {
      // Only an explicit /login starts a listener or contacts the account platform.
      server ??= ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 });
      await server;
      return ctx.deepseekAccount.startSignIn(client(), ctx.webServer.getOrigin(), 'web');
    },
    async logout() { return ctx.deepseekAccount.signOut(client()); },
    watch(signal) { return ctx.deepseekAccount.watch(signal); },
  };
}
