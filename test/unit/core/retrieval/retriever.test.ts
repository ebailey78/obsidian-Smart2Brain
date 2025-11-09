import { describe, expect, it, vi } from 'vitest';
import { Retriever } from '../../../../src/core/retrieval/retriever';
import type { EmbeddingsProvider } from '../../../../src/core/embeddings/EmbeddingsProvider';
import type { ChunkPayload } from '../../../../src/core/indexing/types';
import { OramaIndex } from '../../../../src/core/index/OramaIndex';

class MockEmbeddings implements EmbeddingsProvider {
    id = 'mock';
    defaultModel = 'mock';

    async embedTextBatch(): Promise<{ values: number[]; dims: number; modelId: string }[]> {
        return [{ values: [0.1, 0.2, 0.3], dims: 3, modelId: 'mock:default' }];
    }
}

const chunk = (overrides: Partial<ChunkPayload>): ChunkPayload => ({
    docId: 'Doc.md',
    chunkId: 'Doc.md:0',
    content: 'Sample content referencing topic alpha.',
    hash: 'hash',
    headingPath: ['Heading'],
    path: 'Folder/Doc.md',
    sourceType: 'note',
    tags: ['project/alpha'],
    updatedAt: Date.now(),
    ...overrides,
});

describe('Retriever', () => {
    it('applies metadata filters to retrieved chunks', async () => {
        const index = new OramaIndex({ name: 'test', dimensions: 3 });
        const mockMatches = [
            { chunkId: 'Doc.md:0', docId: 'Doc.md', score: 0.9, metadata: chunk({}) },
            {
                chunkId: 'Other.md:0',
                docId: 'Other.md',
                score: 0.8,
                metadata: chunk({ chunkId: 'Other.md:0', path: 'Misc/Other.md', tags: ['project/beta'] }),
            },
        ];
        vi.spyOn(index, 'query').mockResolvedValue(mockMatches);
        const retriever = new Retriever(new MockEmbeddings(), index);
        const results = await retriever.retrieve('alpha', { filters: { tags: ['project/alpha'] } });
        expect(results).toHaveLength(1);
        expect(results[0].chunk.path).toBe('Folder/Doc.md');
    });
});
