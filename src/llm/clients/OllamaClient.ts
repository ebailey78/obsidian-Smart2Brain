import type { ChatRequest, ChatStreamChunk, LLMClient } from './LLMClient';
import { truncate } from './LLMClient';

type FetchLike = typeof fetch;

export interface OllamaClientOptions {
    baseUrl?: string;
    fetchImpl?: FetchLike;
    maxRetries?: number;
}

const DEFAULT_BASE_URL = 'http://localhost:11434';

export class OllamaClient implements LLMClient {
    private readonly baseUrl: string;
    private readonly fetchImpl: FetchLike;
    private readonly maxRetries: number;

    constructor(options?: OllamaClientOptions) {
        this.baseUrl = (options?.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
        this.fetchImpl = options?.fetchImpl ?? fetch;
        this.maxRetries = options?.maxRetries ?? 2;
    }

    async *chat(request: ChatRequest): AsyncIterable<ChatStreamChunk> {
        const url = `${this.baseUrl}/api/chat`;
        const payload = {
            model: request.model,
            stream: true,
            messages: request.messages.map((message) => ({
                role: message.role,
                content: message.content,
            })),
            options: {
                temperature: request.temperature,
            },
        };
        let attempt = 0;
        let content = '';
        while (true) {
            try {
                const response = await this.fetchImpl(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                    signal: request.signal,
                });
                if (!response.ok || !response.body) {
                    const body = await response.text();
                    throw new Error(`Ollama chat failed (${response.status}). Body=${truncate(body)}`);
                }
                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';
                let previousLength = 0;
                const processLine = (rawLine: string) => {
                    if (!rawLine) return { delta: '', done: false };
                    const parsed = JSON.parse(rawLine);
                    if (parsed.error) throw new Error(`Ollama chat error: ${parsed.error}`);
                    const messageContent = parsed.message?.content ?? '';
                    const delta = messageContent.slice(previousLength);
                    previousLength = messageContent.length;
                    return { delta, done: Boolean(parsed.done) };
                };
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buffer += decoder.decode(value, { stream: true });
                    let newlineIndex = buffer.indexOf('\n');
                    while (newlineIndex >= 0) {
                        const rawLine = buffer.slice(0, newlineIndex).trim();
                        buffer = buffer.slice(newlineIndex + 1);
                        const result = processLine(rawLine);
                        if (result.delta) {
                            content += result.delta;
                            yield { type: 'token', token: result.delta };
                        }
                        if (result.done) {
                            yield { type: 'complete', content };
                            return;
                        }
                        newlineIndex = buffer.indexOf('\n');
                    }
                }
                if (buffer.trim()) {
                    const result = processLine(buffer.trim());
                    if (result.delta) {
                        content += result.delta;
                        yield { type: 'token', token: result.delta };
                    }
                    if (result.done) {
                        yield { type: 'complete', content };
                        return;
                    }
                }
                break;
            } catch (error) {
                if (attempt >= this.maxRetries || (request.signal?.aborted ?? false)) {
                    throw error;
                }
                attempt += 1;
            }
        }
        yield { type: 'complete', content };
    }
}
