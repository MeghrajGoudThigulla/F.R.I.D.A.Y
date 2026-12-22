// F.R.I.D.A.Y - OpenAI-Compatible BYOK Provider Adapter
// Supports Groq (verified Dec 2026 models), OpenRouter (openrouter/free), and Custom Local/Ollama (/v1).
// Model deprecations checked Dec 22, 2026: Groq llama-3.3-70b-versatile & llama-3.1-8b-instant shut down Aug 16, 2026.

export const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b';
export const GROQ_SUPPORTED_MODELS = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.6-27b',
  'openai/gpt-oss-20b',
] as const;

export const OPENROUTER_DEFAULT_MODEL = 'openrouter/free';

export const CUSTOM_OPENAI_DEFAULT_BASE_URL = 'http://localhost:11434/v1';

export type OpenAICompatibleProviderId = 'groq' | 'openrouter' | 'custom_openai';

export interface OpenAICompatibleRequest {
  provider: OpenAICompatibleProviderId;
  apiKey?: string;
  baseUrl?: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  timeoutMs?: number;
}

export function normalizeGroqModelId(model?: string): string {
  const trimmed = model?.trim();
  if (trimmed && (GROQ_SUPPORTED_MODELS as readonly string[]).includes(trimmed)) {
    return trimmed;
  }
  // Automatically migrate deprecated llama-3.3-70b-versatile / llama-3.1-8b-instant IDs
  if (trimmed === 'llama-3.1-8b-instant') return 'openai/gpt-oss-20b';
  return GROQ_DEFAULT_MODEL;
}

export function validateEndpointUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid custom OpenAI-compatible base URL.');
  }

  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]');

  if (!isHttps && !isLocalHttp) {
    throw new Error('Custom endpoint must use https:// (or http://localhost for local Ollama/LM Studio).');
  }

  return parsed.toString().replace(/\/+$/, '');
}

export function resolveChatCompletionsEndpoint(provider: OpenAICompatibleProviderId, customBaseUrl?: string): string {
  if (provider === 'groq') {
    return 'https://api.groq.com/openai/v1/chat/completions';
  }
  if (provider === 'openrouter') {
    return 'https://openrouter.ai/api/v1/chat/completions';
  }
  const safeBase = validateEndpointUrl(customBaseUrl || CUSTOM_OPENAI_DEFAULT_BASE_URL);
  return safeBase.endsWith('/chat/completions') ? safeBase : `${safeBase}/chat/completions`;
}

export async function callOpenAICompatibleJson(req: OpenAICompatibleRequest): Promise<string> {
  const apiKey = req.apiKey?.trim();
  if (req.provider !== 'custom_openai' && !apiKey) {
    throw new Error(`${req.provider === 'groq' ? 'Groq' : 'OpenRouter'} API key is required.`);
  }

  const endpoint = resolveChatCompletionsEndpoint(req.provider, req.baseUrl);
  const resolvedModel = req.provider === 'groq' ? normalizeGroqModelId(req.model) : req.model.trim();
  if (!resolvedModel) {
    throw new Error('Model ID is required.');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (req.provider === 'openrouter') {
    headers['X-Title'] = 'F.R.I.D.A.Y Career Copilot';
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), req.timeoutMs ?? 25_000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: resolvedModel,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: req.systemInstruction },
          { role: 'user', content: req.userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      const label =
        req.provider === 'groq' ? 'Groq' : req.provider === 'openrouter' ? 'OpenRouter' : 'Custom OpenAI';
      throw new Error(`${label} API Error (${response.status}): ${errorText.slice(0, 200)}`);
    }

    const json = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = json.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Empty response received from model provider.');
    }
    return content;
  } finally {
    clearTimeout(timeout);
  }
}
