import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'os';
import { join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { IncrementalIndexer } from '../../../src/core/indexing/incrementalIndexer';
import { InMemoryVectorIndex } from '../../utils/InMemoryVectorIndex';
import type { EmbeddingVector, EmbeddingsProvider } from '../../../src/core/embeddings/EmbeddingsProvider';
import type { IndexedDocument } from '../../../src/core/indexing/types';

class PersistMockProvider implements EmbeddingsProvider {
    readonly id = 'persist-mock';
    readonly defaultModel = 'persist-mock';

    async embedTextBatch(texts: string[]): Promise<EmbeddingVector[]> {
        return texts.map(() => ({
            values: [0.1, 0.2, 0.3],
            dims: 3,
            modelId: this.defaultModel,
        }));
    }
}

const sampleDoc: IndexedDocument = {
    docId: 'Doc.md',
    path: 'Doc.md',
    title: 'Doc',
    content: '# Title\n\nHello world content.',
    tags: [],
    sourceType: 'note',
    updatedAt: Date.now(),
};

describe('IncrementalIndexer persistence', () => {
    let tempDir: string;

    beforeEach(async () => {
        tempDir = await mkdtemp(join(tmpdir(), 'indexer-'));
    });

    afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true });
    });

    it('hydrates chunk cache from jobs.meta.json', async () => {
        const metaPath = join(tempDir, 'jobs.meta.json');
        const provider = new PersistMockProvider();
        const vectorIndex = new InMemoryVectorIndex();
        const indexer = new IncrementalIndexer(provider, vectorIndex, {
            chunking: { maxCharacters: 80 },
            persistence: { metaPath, modelId: provider.defaultModel },
        });
        await indexer.indexDocument(sampleDoc);
        const reloaded = new IncrementalIndexer(provider, vectorIndex, {
            chunking: { maxCharacters: 80 },
            persistence: { metaPath, modelId: provider.defaultModel },
        });
        const hydrated = await reloaded.hydrateFromDisk();
        expect(hydrated).toBe(true);
        expect(reloaded.getCachedChunks('Doc.md').length).toBeGreaterThan(0);
    });

    it('refuses to hydrate when model signature differs', async () => {
        const metaPath = join(tempDir, 'jobs.meta.json');
        const provider = new PersistMockProvider();
        const vectorIndex = new InMemoryVectorIndex();
        const indexer = new IncrementalIndexer(provider, vectorIndex, {
            persistence: { metaPath, modelId: provider.defaultModel },
        });
        await indexer.indexDocument(sampleDoc);
        const reloaded = new IncrementalIndexer(provider, vectorIndex, {
            persistence: { metaPath, modelId: 'different-model' },
        });
        const hydrated = await reloaded.hydrateFromDisk();
        expect(hydrated).toBe(false);
    });
});
