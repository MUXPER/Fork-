/* api.js — DeepSeek 统一封装 */

const DS = (() => {
  const KEY_STORAGE = 'ds_api_key';
  const MODEL = 'deepseek-chat';
  const ENDPOINT = 'https://api.deepseek.com/chat/completions';

  /* ---------- Key 管理 ---------- */
  function getKey() {
    return localStorage.getItem(KEY_STORAGE) || '';
  }
  function setKey(k) {
    localStorage.setItem(KEY_STORAGE, k.trim());
  }
  function clearKey() {
    localStorage.removeItem(KEY_STORAGE);
  }
  function hasKey() {
    return !!getKey();
  }

  /* ---------- 错误处理 ---------- */
  class DSException extends Error {
    constructor(message, status) {
      super(message);
      this.name = 'DSException';
      this.status = status;
    }
  }

  function friendlyError(status, body) {
    if (status === 401) return 'API Key 无效或已失效，请重新填写。';
    if (status === 402) return '账户余额不足，请检查 DeepSeek 账户。';
    if (status === 429) return '请求太频繁，稍后再试。';
    if (status >= 500) return 'DeepSeek 服务暂时不可用，稍后再试。';
    return body || `请求失败（${status}）`;
  }

  /* ---------- 非流式：返回完整文本 ---------- */
  async function chat(messages, opts = {}) {
    const key = getKey();
    if (!key) throw new DSException('未设置 API Key', 401);

    const body = {
      model: MODEL,
      messages,
      temperature: opts.temperature ?? 0.9,
      max_tokens: opts.maxTokens ?? 4096,
      stream: false,
    };
    if (opts.json) {
      body.response_format = { type: 'json_object' };
    }

    let res;
    try {
      res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new DSException('网络错误，请检查网络连接。', 0);
    }

    if (!res.ok) {
      let errBody = '';
      try { errBody = (await res.json())?.error?.message || ''; } catch (_) {}
      throw new DSException(friendlyError(res.status, errBody), res.status);
    }

    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content || '';
    return text;
  }

  /* ---------- 流式：onDelta 逐块回调，返回完整文本 ---------- */
  async function chatStream(messages, onDelta, opts = {}) {
    const key = getKey();
    if (!key) throw new DSException('未设置 API Key', 401);

    const body = {
      model: MODEL,
      messages,
      temperature: opts.temperature ?? 0.9,
      max_tokens: opts.maxTokens ?? 4096,
      stream: true,
    };

    let res;
    try {
      res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new DSException('网络错误，请检查网络连接。', 0);
    }

    if (!res.ok) {
      let errBody = '';
      try { errBody = (await res.json())?.error?.message || ''; } catch (_) {}
      throw new DSException(friendlyError(res.status, errBody), res.status);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let full = '';
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const json = JSON.parse(payload);
          const delta = json?.choices?.[0]?.delta?.content || '';
          if (delta) {
            full += delta;
            onDelta(delta, full);
          }
        } catch (_) {
          /* 忽略不完整的 JSON 行 */
        }
      }
    }

    return full;
  }

  /* ---------- 便捷：要求模型返回 JSON 并解析 ---------- */
  async function chatJSON(messages, opts = {}) {
    const raw = await chat(messages, { ...opts, json: true });
    try {
      return JSON.parse(raw);
    } catch (_) {
      // 兜底：从文本里抠出第一个 {...}
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) {
        try { return JSON.parse(m[0]); } catch (_) {}
      }
      throw new DSException('模型返回的 JSON 无法解析。', 0);
    }
  }

  return {
    getKey, setKey, clearKey, hasKey,
    chat, chatStream, chatJSON,
    DSException,
    MODEL,
  };
})();