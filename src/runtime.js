import { Context } from '@deepseek-ai/cordis';
import Agent, { installModelSelection } from '@deepseek-ai/dsh-agent';
import Loop from '@deepseek-ai/dsh-agent-loop';
import Llm, { createUserMessage } from '@deepseek-ai/dsh-llm';
import Session from '@deepseek-ai/dsh-session';
import Projection from '@deepseek-ai/dsh-session-projection';
import Prompt from '@deepseek-ai/dsh-system-prompt';
import Tools from '@deepseek-ai/dsh-tools';
import { Compat, Provider } from './provider.js';
import { registerTools } from './tools.js';

export async function createRuntime({ root = process.cwd(), adapter = new Compat(), onFrame = () => {}, onTool = () => {}, onError = () => {}, maxTokens = 1024 } = {}) {
  const ctx = new Context();
  try {
    for (const plugin of [Session, Projection, Prompt, Llm, Tools, Agent, Loop]) await ctx.plugin(plugin);
    const provider = new Provider();
    ctx.llm.registerAdapter(['deepseek', 'newapi'], adapter);
    ctx.systemPrompt.section({ name: 'kaltist', order: 0, text: '你是 Kaltist 试验助手。使用工具核实文件内容。只允许只读工具。不要声称未执行的动作成功。新消息在下一步处理。回答简短。' });
    registerTools(ctx, root);
    ctx.on('agent/error', () => onError('DSH agent 执行失败'));
    ctx.on('agent/assistant-stream', ({ frame }) => onFrame(frame));
    ctx.on('tools/result', (exec, result) => onTool({ name: exec.name, isError: result.isError, content: result.content }));
    const handle = await ctx.agents.create({ sessionId: `kaltist-${crypto.randomUUID()}`, agentOptions: { ...provider.snapshot(), maxTokens }, setup: agentCtx => { installModelSelection(agentCtx, provider); } });
    return {
      agent: handle.agent, provider, adapter,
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
