import { describe, expect, it, vi } from 'vitest';
import { OpenAIClient } from '../../../src/llm/clients/OpenAIClient';

const encoder = new TextEncoder();
const streamFromString = (value: string) =>
    new ReadableStream({
        start(controller) {
            controller.enqueue(encoder.encode(value));
            controller.close();
        },
    });

describe('OpenAIClient', () => {
    it('streams tokens from OpenAI-compatible responses', async () => {
        const payload =
            'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n' +
            'data: {"choices":[{"delta":{"content":" world"}}]}\n\n' +
            'data: [DONE]\n\n';
        const fetchMock = vi.fn().mockResolvedValue(new Response(streamFromString(payload), { status: 200 }));
        const client = new OpenAIClient({ apiKey: 'sk-test', fetchImpl: fetchMock });
        const tokens: string[] = [];
        for await (const chunk of client.chat({ messages: [], model: 'gpt-test' })) {
            if (chunk.type === 'token') tokens.push(chunk.token);
        }
        expect(tokens.join('')).toBe('Hello world');
    });
});
