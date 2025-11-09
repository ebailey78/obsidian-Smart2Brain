import { describe, expect, it } from 'vitest';
import { OramaIndex } from '../../../src/core/index/OramaIndex';
import type { EmbeddedChunk } from '../../../src/core/indexing/types';

const chunk = (overrides?: Partial<EmbeddedChunk>): EmbeddedChunk => ({
    docId: 'DocA',
    chunkId: overrides?.chunkId ?? 'DocA:0',
    content: 'Example content',
    hash: 'hash-a',
    headingPath: ['Heading'],
    path: 'DocA.md',
    sourceType: 'note',
    tags: ['tag/a'],
    updatedAt: Date.now(),
    vector: [0.1, 0.2, 0.3],
    dims: 3,
    modelId: 'openai:text-embedding-3-small',
    ...overrides,
});

describe('OramaIndex', () => {
    it('persists and restores vectors with metadata', async () => {
        const index = new OramaIndex({ name: 'test', dimensions: 3 });
        await index.upsert([chunk()]);
        const matches = await index.query([0.1, 0.2, 0.3], { k: 1 });
        expect(matches).toHaveLength(1);
        expect(matches[0].metadata.path).toBe('DocA.md');

        const buffer = await index.serialize();
        const restored = new OramaIndex({ name: 'test' });
        await restored.load(buffer);
        const restoredMatches = await restored.query([0.1, 0.2, 0.3], { k: 1 });
        expect(restoredMatches[0].metadata.docId).toBe('DocA');
    });

    it('removes chunks by document id', async () => {
        const index = new OramaIndex({ name: 'delete-test', dimensions: 3 });
        await index.upsert([chunk({ chunkId: 'DocA:0' }), chunk({ chunkId: 'DocA:1' })]);
        await index.delete({ docIds: ['DocA'] });
        const matches = await index.query([0.1, 0.2, 0.3], { k: 5 });
        expect(matches).toHaveLength(0);
    });
});
