import { Context } from '@deepseek-ai/cordis';
import Agent, { installModelSelection } from '@deepseek-ai/dsh-agent';
import * as Native from '@deepseek-ai/dsh-tool-executor-native';
import * as ApiKey from '@deepseek-ai/dsh-llm-deepseek-api-key';
import * as AccountRoute from '@deepseek-ai/dsh-llm-deepseek-account';
import { installAuth } from './auth.js';
import Loop from '@deepseek-ai/dsh-agent-loop';
import Llm, { createUserMessage, LlmError } from '@deepseek-ai/dsh-llm';
import Session from '@deepseek-ai/dsh-session';
import Projection from '@deepseek-ai/dsh-session-projection';
import Prompt from '@deepseek-ai/dsh-system-prompt';
import Tools from '@deepseek-ai/dsh-tools';
import { Compat, Provider } from './provider.js';
import { registerTools } from './tools.js';

export async function createRuntime({ root = process.cwd(), adapter, compat = new Compat(), authOptions = {}, deepseekOptions = {}, onFrame = () => {}, onTool = () => {}, onError = () => {}, maxTokens = 1024, maxCalls = 30 } = {}) {
  const ctx = new Context();
  try {
    for (const plugin of [Session, Projection, Prompt, Llm, Tools, Native, Agent, Loop]) await ctx.plugin(plugin);
    const provider = new Provider();
    const auth = await installAuth(ctx, root, authOptions);
    if (adapter) ctx.llm.registerAdapter(['deepseek-official', 'deepseek-account', 'newapi'], adapter);
    else {
      const config = { streamIdleTimeoutMs: 90_000, retryPolicy: { mode: 'normal', maxRetries: 0 }, ...deepseekOptions };
      await ctx.plugin(ApiKey, config);
      await ctx.plugin(AccountRoute, config);
      ctx.llm.registerAdapter(['newapi'], compat);
    }
    ctx.systemPrompt.section({ name: 'kaltist', order: 0, text: '你是 Kaltist 试验助手。使用工具核实文件内容。只允许只读工具。不要声称未执行的动作成功。新消息在下一步处理。回答简短。' });
    registerTools(ctx, root);
    ctx.on('deepseek-account/session-expired', () => onError('DSH 请求失败 [ACCOUNT_TOKEN_INVALID]：请重新 /login'));
    ctx.on('agent/error', ({ error }) => onError(`DSH 请求失败 [${safeCode(error?.code)}]`));
    ctx.on('agent/assistant-stream', ({ agent, frame }) => {
      const route = agent.session.requestContext();
      // Do not expose raw provider failure bodies or nested causes at the UI boundary.
      if (frame.type === 'chunk' && frame.chunk.type === 'finish' && ['error', 'aborted'].includes(frame.chunk.reason.kind)) {
        frame = { ...frame, chunk: { type: 'finish', reason: { kind: frame.chunk.reason.kind, message: '请求失败或取消' } } };
      }
      onFrame(frame, route);
    });
    ctx.on('tools/result', (exec, result) => onTool({ name: exec.name, isError: result.isError, content: result.content }));
    let calls = 0;
    ctx.on('agent/pre-step', async (_, next) => {
      if (calls >= maxCalls) throw new LlmError('本进程请求上限已到', 'BUDGET');
      calls++;
      return next();
    });
    const handle = await ctx.agents.create({ sessionId: `kaltist-${crypto.randomUUID()}`, agentOptions: { ...provider.snapshot(), maxTokens }, setup: agentCtx => { installModelSelection(agentCtx); } });
    provider.changed = selection => handle.agent.model.select(selection);
    return {
      agent: handle.agent, provider, auth, adapter: adapter ?? compat,
      submit(text) {
        if (!text.trim()) return;
        const message = createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } });
        // steer wakes an idle agent too and preserves FIFO next-step ordering.
        handle.agent.steer(message);
      },
      idle: () => handle.agent.whenIdle(),
      async close() { handle.agent.cancel({ kind: 'user' }); await handle.agent.whenIdle(); await handle.dispose(); await ctx.fiber.dispose(); },
    };
  } catch (error) { await ctx.fiber.dispose(); throw error; }
}

function safeCode(code) { return typeof code === 'string' && /^[A-Z_]{1,60}$/.test(code) ? code : 'FAILED'; }
