import type { ChatRequest, ChatStreamChunk, LLMClient } from './LLMClient';
import { truncate } from './LLMClient';

type FetchLike = typeof fetch;

export interface LMStudioClientOptions {
    baseUrl?: string;
    fetchImpl?: FetchLike;
    maxRetries?: number;
}

const DEFAULT_BASE_URL = 'http://localhost:1234/v1';

export class LMStudioClient implements LLMClient {
    private readonly baseUrl: string;
    private readonly fetchImpl: FetchLike;
    private readonly maxRetries: number;

    constructor(options?: LMStudioClientOptions) {
        this.baseUrl = (options?.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
        this.fetchImpl = options?.fetchImpl ?? fetch;
        this.maxRetries = options?.maxRetries ?? 2;
    }

    async *chat(request: ChatRequest): AsyncIterable<ChatStreamChunk> {
        const url = `${this.baseUrl}/chat/completions`;
        const payload = {
            model: request.model,
            messages: request.messages,
            temperature: request.temperature,
            max_tokens: request.maxTokens,
            stream: true,
        };
        let attempt = 0;
        let content = '';
        while (true) {
            try {
                const response = await this.fetchImpl(url, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify(payload),
                    signal: request.signal,
                });
                if (!response.ok || !response.body) {
                    const body = await response.text();
                    throw new Error(`LM Studio chat failed (${response.status}). Body=${truncate(body)}`);
                }
                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop() ?? '';
                    for (const rawLine of lines) {
                        const line = rawLine.trim();
                        if (!line || !line.startsWith('data:')) continue;
                        const data = line.replace(/^data:\s*/, '');
                        if (data === '[DONE]') {
                            yield { type: 'complete', content };
                            return;
                        }
                        try {
                            const parsed = JSON.parse(data);
                            const delta = parsed.choices?.[0]?.delta?.content;
                            if (delta) {
                                content += delta;
                                yield { type: 'token', token: delta };
                            }
                        } catch {
                            // ignore malformed chunks
                        }
                    }
                }
                break;
            } catch (error) {
                if (attempt >= this.maxRetries || (request.signal?.aborted ?? false)) throw error;
                attempt += 1;
            }
        }
        yield { type: 'complete', content };
    }
}
