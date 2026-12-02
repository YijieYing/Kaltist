import { LlmAdapter, LlmError, attributionHeaders } from '@deepseek-ai/dsh-llm';

export const providers = {
  deepseek: { base: 'https://api.deepseek.com/anthropic', key: 'DEEPSEEK_API_KEY', model: process.env.DEEPSEEK_MODEL || 'deepseek-flash' },
  newapi: { base: 'https://newapi.hangjuan.cn/v1', key: 'SWN_key', model: process.env.NEWAPI_MODEL || 'gpt-6-luna' },
};

export class Provider {
  constructor(config = providers) { this.config = config; this.auth = 'api-key'; this.select('deepseek'); }
  authenticate(mode) {
    if (!['api-key', 'account'].includes(mode)) throw new Error('认证方式必须是 api-key 或 account');
    this.auth = mode; this.changed?.(this.snapshot());
    return this.status();
  }
  status() { return { ...this.current, auth: this.current.provider === 'newapi' ? 'api-key' : this.auth }; }
  select(name, model) {
    if (!Object.hasOwn(this.config, name)) throw new Error('未知 provider');
    if (model !== undefined && !/^[\w./:-]{1,160}$/.test(model)) throw new Error('无效 model');
    this.current = { provider: name, model: model || this.config[name].model };
    this.changed?.(this.snapshot());
    return this.status();
  }
  snapshot() { return { ...this.current, provider: this.current.provider === 'deepseek' ? (this.auth === 'account' ? 'deepseek-account' : 'deepseek-official') : this.current.provider }; }
}

const count = n => Number.isSafeInteger(n) && n >= 0;
export function usage(raw) {
  if (!raw || !count(raw.prompt_tokens) || !count(raw.completion_tokens)) return null;
  const hit = raw.prompt_cache_hit_tokens ?? raw.prompt_tokens_details?.cached_tokens;
  const validHit = count(hit) && hit <= raw.prompt_tokens;
  return {
    inputTokens: raw.prompt_tokens - (validHit ? hit : 0), outputTokens: raw.completion_tokens,
    totalTokens: raw.prompt_tokens + raw.completion_tokens,
    ...(validHit ? { cacheReadTokens: hit } : {}),
    ...(count(raw.completion_tokens_details?.reasoning_tokens) ? { reasoningTokens: raw.completion_tokens_details.reasoning_tokens } : {}),
  };
}
export function formatUsage(u) {
  if (!u) return 'input=? output=? cache_hit=?（服务端未返回）';
  return `input=${u.inputTokens + (u.cacheReadTokens ?? 0) + (u.cacheWriteTokens ?? 0)} output=${u.outputTokens} cache_hit=${u.cacheReadTokens ?? '?'} reasoning=${u.reasoningTokens ?? '?'}`;
}

export function messagesFor(messages, reasoning) {
  return messages.map(m => {
    if (m.content.some(b => !['text', 'reasoning', 'tool-call'].includes(b.type))) throw new Error('原型仅支持文本与工具');
    const text = m.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
    const result = { role: m.role === 'developer' ? 'user' : m.role, content: text };
    if (m.role === 'tool') result.tool_call_id = m.toolCallId;
    if (m.role === 'assistant') {
      const calls = m.content.filter(b => b.type === 'tool-call');
      if (calls.length) result.tool_calls = calls.map(b => ({ id: b.id, type: 'function', function: { name: b.name, arguments: b.arguments } }));
      if (reasoning) result.reasoning_content = m.content.filter(b => b.type === 'reasoning').map(b => b.text).join('');
    }
    return result;
  });
}

// Compat is only for NewAPI Chat Completions. Replace with an official OpenAI
// adapter after it passes these wire tests; never route DeepSeek through it.
// SSE framing is independent of network chunk boundaries, including UTF-8 splits.
export async function* events(body) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const bytes of body) {
    buffer += decoder.decode(bytes, { stream: true });
    let match;
    while ((match = /\r?\n\r?\n/.exec(buffer))) {
      const frame = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      const data = frame.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
      if (data === '[DONE]') return;
      if (data) yield JSON.parse(data);
    }
    if (buffer.length > 2_000_000) throw new Error('SSE frame too large');
  }
  if (buffer.trim()) throw new Error('Truncated SSE frame');
}

export class Compat extends LlmAdapter {
  constructor(config = providers, request = fetch, limit = 30) { super(); this.config = config; this.request = request; this.calls = 0; this.limit = limit; }
  async *stream(options) {
    if (options.provider !== 'newapi') throw new LlmError('Compat 仅支持 newapi', 'PROVIDER');
    const route = this.config[options.provider];
    const key = process.env[route.key]?.trim();
    if (!key) throw new LlmError(`缺少环境变量 ${route.key}`, 'AUTH');
    if (this.calls >= this.limit) throw new LlmError('本进程 API 调用上限已到', 'BUDGET');
    this.calls++;
    const signal = AbortSignal.any([options.signal ?? new AbortController().signal, AbortSignal.timeout(90_000)]);
    let response;
    try {
      response = await this.request(`${route.base}/chat/completions`, {
        method: 'POST', signal,
        headers: { ...attributionHeaders(), 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: options.model, messages: messagesFor(options.messages, options.model.includes('reasoner')),
          stream: true, stream_options: { include_usage: true }, max_tokens: options.maxTokens ?? 1024,
          ...(options.tools?.length ? { tools: options.tools.map(t => ({ type: 'function', function: t })) } : {}) }),
      });
      if (!response.ok) { await response.body?.cancel(); throw new LlmError(`HTTP ${response.status}`, 'HTTP', { status: response.status }); }
      const blocks = new Map(); let finish; let lastUsage; let nextIndex = 0;
      for await (const event of events(response.body)) {
        if (event.error) throw new LlmError('Provider stream error', 'PROVIDER');
        if (event.usage) lastUsage = usage(event.usage);
        const choice = event.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) finish = choice.finish_reason;
        const delta = choice.delta ?? {};
        for (const [field, type] of [['reasoning_content', 'reasoning'], ['content', 'text']]) {
          if (!delta[field]) continue;
          if (!blocks.has(type)) { blocks.set(type, { index: nextIndex++, block: { type, text: '' } }); yield { type: 'block-start', index: blocks.get(type).index, blockType: type }; }
          const item = blocks.get(type); item.block.text += delta[field];
          yield { type: `${type}-delta`, index: item.index, text: delta[field] };
        }
        for (const call of delta.tool_calls ?? []) {
          const id = `tool-${call.index}`;
          if (!blocks.has(id)) { blocks.set(id, { index: nextIndex++, block: { type: 'tool-call', id: call.id ?? '', name: '', arguments: '' } }); yield { type: 'block-start', index: blocks.get(id).index, blockType: 'tool-call' }; }
          const item = blocks.get(id);
          if (call.id) item.block.id = call.id;
          item.block.name += call.function?.name ?? '';
          item.block.arguments += call.function?.arguments ?? '';
          yield { type: 'tool-call-delta', index: item.index, id: item.block.id, name: item.block.name, argumentsDelta: call.function?.arguments ?? '' };
        }
      }
      if (!finish) throw new LlmError('流结束但没有 finish_reason', 'TRUNCATED');
      if (!['stop', 'tool_calls', 'length'].includes(finish)) throw new LlmError('未支持的 finish_reason', 'FINISH');
      for (const { index, block } of blocks.values()) yield { type: 'block-end', index, block };
      if (lastUsage) yield { type: 'usage', usage: lastUsage };
      yield { type: 'finish', reason: { kind: finish === 'length' ? 'max-tokens' : finish === 'tool_calls' ? 'tool-calls' : 'stop' } };
    } catch (error) {
      // Never forward provider response bodies, headers, or raw fetch errors containing secrets.
      if (error instanceof LlmError) throw error;
      throw new LlmError(signal.aborted ? '请求取消或超时' : '网络或流解析失败', signal.aborted ? 'ABORTED' : 'TRANSPORT');
    }
  }
}
