import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'os';
import { join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { OramaIndex } from '../../../src/core/index/OramaIndex';
import type { EmbeddedChunk } from '../../../src/core/indexing/types';

const chunk = (): EmbeddedChunk => ({
    docId: 'Doc.md',
    chunkId: 'Doc.md:0',
    content: 'Alpha beta gamma.',
    hash: 'hash',
    headingPath: ['Heading'],
    path: 'Doc.md',
    sourceType: 'note',
    tags: [],
    updatedAt: Date.now(),
    vector: [0.1, 0.2, 0.3],
    dims: 3,
    modelId: 'openai:text-embedding-3-small',
});

describe('OramaIndex persistence', () => {
    let tempDir: string;

    beforeEach(async () => {
        tempDir = await mkdtemp(join(tmpdir(), 'orama-'));
    });

    afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true });
    });

    it('saves and loads snapshots from disk', async () => {
        const indexFile = join(tempDir, 'orama.index.json');
        const original = new OramaIndex({ name: 'test', dimensions: 3, storagePath: indexFile });
        await original.upsert([chunk()]);
        await original.saveToFile();

        const restored = new OramaIndex({ name: 'test', storagePath: indexFile });
        const loaded = await restored.loadFromFile(indexFile);
        expect(loaded).toBe(true);
        const results = await restored.query([0.1, 0.2, 0.3], { k: 1 });
        expect(results[0].metadata.path).toBe('Doc.md');
    });
});
