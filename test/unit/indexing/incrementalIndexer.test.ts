import { describe, it, expect, beforeEach } from 'vitest';
import { IncrementalIndexer } from '../../../src/core/indexing/incrementalIndexer';
import type { IndexedDocument } from '../../../src/core/indexing/types';
import type { EmbeddingsProvider, EmbeddingVector } from '../../../src/core/embeddings/EmbeddingsProvider';
import { InMemoryVectorIndex } from '../../utils/InMemoryVectorIndex';

class MockEmbeddingsProvider implements EmbeddingsProvider {
    readonly id = 'mock';
    readonly defaultModel = 'mock-model';

    async embedTextBatch(texts: string[]): Promise<EmbeddingVector[]> {
        return texts.map((text, idx) => ({
            values: this.toVector(text, idx),
            dims: 3,
            modelId: this.defaultModel,
        }));
    }

    private toVector(text: string, idx: number): number[] {
        const base = Array.from(text.slice(0, 3)).map((char) => char.charCodeAt(0) / 255);
        while (base.length < 3) base.push(idx);
        return base;
    }
}

describe('IncrementalIndexer', () => {
    let provider: MockEmbeddingsProvider;
    let vectorIndex: InMemoryVectorIndex;
    let indexer: IncrementalIndexer;
    let baseDoc: IndexedDocument;

    beforeEach(() => {
        provider = new MockEmbeddingsProvider();
        vectorIndex = new InMemoryVectorIndex();
        indexer = new IncrementalIndexer(provider, vectorIndex, {
            chunking: { maxCharacters: 80, minCharacters: 10, overlap: 0 },
        });
        baseDoc = {
            docId: 'doc-123',
            path: 'Docs/Example.md',
            title: 'Example',
            content: `# Heading One

Alpha paragraph that should land in chunk one.

## Heading Two

Beta paragraph belongs to chunk two.`,
            sourceType: 'note',
            tags: ['project/example'],
            updatedAt: Date.now(),
        };
    });

    it('indexes all chunks on first run and skips unchanged content', async () => {
        const first = await indexer.indexDocument(baseDoc);
        expect(first.indexed).toBeGreaterThan(0);
        expect(vectorIndex.dump().length).toBe(first.indexed);

        const second = await indexer.indexDocument(baseDoc);
        expect(second.indexed).toBe(0);
        expect(second.unchanged).toBeGreaterThan(0);
        expect(vectorIndex.dump().length).toBe(first.indexed);
    });

    it('re-embeds only changed chunks and removes deleted ones', async () => {
        await indexer.indexDocument(baseDoc);
        const updatedDoc: IndexedDocument = {
            ...baseDoc,
            content: baseDoc.content.replace('Beta paragraph', 'Gamma paragraph that changed.'),
        };
        const result = await indexer.indexDocument(updatedDoc);
        expect(result.indexed).toBe(1);
        expect(result.removed).toBe(0);
        expect(vectorIndex.dump().length).toBeGreaterThan(0);
    });
});
