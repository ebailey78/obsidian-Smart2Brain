import { describe, expect, it } from 'vitest';
import { buildQaPrompt } from '../../../../src/llm/prompts/qa';

describe('buildQaPrompt', () => {
    it('creates messages with citations and instructions', () => {
        const messages = buildQaPrompt({
            query: 'What is alpha?',
            retrievedChunks: [
                {
                    chunk: {
                        docId: 'Doc.md',
                        chunkId: 'Doc.md:0',
                        content: 'Alpha is the first letter of the Greek alphabet.',
                        hash: 'hash',
                        headingPath: ['Facts'],
                        path: 'Doc.md',
                        sourceType: 'note',
                        tags: [],
                        updatedAt: 0,
                    },
                    score: 0.9,
                    snippet: 'Alpha is...',
                    citationId: '1',
                },
            ],
            language: 'en',
        });
        expect(messages).toHaveLength(2);
        expect(messages[1].content).toContain('[1]');
        expect(messages[1].content).toContain('Context');
    });
});
