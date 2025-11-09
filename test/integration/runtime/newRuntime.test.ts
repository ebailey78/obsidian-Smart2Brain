import { describe, expect, it } from 'vitest';
import { NewRuntime } from '../../../src/runtime/chat/NewRuntime';
import type { RetrievedChunk } from '../../../src/core/retrieval/retriever';
import type { LLMClient, ChatRequest, ChatStreamChunk } from '../../../src/llm/clients/LLMClient';

class StubRetriever {
    constructor(private readonly chunks: RetrievedChunk[]) {}
    async retrieve() {
        return this.chunks;
    }
}

class StubLLM implements LLMClient {
    constructor(private readonly tokens: string[]) {}
    async *chat(_request: ChatRequest): AsyncIterable<ChatStreamChunk> {
        for (const token of this.tokens) {
            yield { type: 'token', token };
        }
        yield { type: 'complete', content: this.tokens.join('') };
    }
}

const retrievedChunk: RetrievedChunk = {
    chunk: {
        docId: 'Doc.md',
        chunkId: 'Doc.md:0',
        content: 'Alpha is the beginning.',
        hash: 'hash',
        headingPath: ['Alpha'],
        path: 'Vault/Doc.md',
        sourceType: 'note',
        tags: [],
        updatedAt: 0,
    },
    score: 0.9,
    snippet: 'Alpha is the beginning.',
    citationId: '1',
};

describe('NewRuntime', () => {
    it('streams tokens and appends citations', async () => {
        const runtime = new NewRuntime(new StubRetriever([retrievedChunk]) as unknown as any, new StubLLM(['Hello', ' ', 'world']));
        const events = [];
        for await (const event of runtime.run('What is alpha?', { model: 'stub' })) {
            events.push(event);
        }
        const final = events.find((event) => event.type === 'complete');
        expect(final?.content).toContain('Hello world');
        expect(final?.content).toContain('Sources');
        expect(final?.content).toContain('[[Vault/Doc.md]]');
    });
});
