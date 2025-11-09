import { describe, expect, it, vi } from 'vitest';
import { OllamaClient } from '../../../src/llm/clients/OllamaClient';

const encoder = new TextEncoder();
const streamFromString = (value: string) =>
    new ReadableStream({
        start(controller) {
            controller.enqueue(encoder.encode(value));
            controller.close();
        },
    });

describe('OllamaClient', () => {
    it('emits incremental tokens from Ollama streaming responses', async () => {
        const payload = [
            JSON.stringify({ message: { content: 'Hello' }, done: false }),
            JSON.stringify({ message: { content: 'Hello world' }, done: true }),
        ].join('\n');
        const fetchMock = vi.fn().mockResolvedValue(new Response(streamFromString(payload), { status: 200 }));
        const client = new OllamaClient({ baseUrl: 'http://localhost:11434', fetchImpl: fetchMock });
        const tokens: string[] = [];
        for await (const chunk of client.chat({ messages: [{ role: 'user', content: 'hi' }], model: 'llama2' })) {
            if (chunk.type === 'token') tokens.push(chunk.token);
        }
        expect(tokens.join('')).toBe('Hello world');
    });
});
