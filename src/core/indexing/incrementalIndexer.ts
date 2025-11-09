import type { EmbeddingsProvider } from '../embeddings/EmbeddingsProvider';
import type { VectorIndex } from '../index/VectorIndex';
import { chunkMarkdownDocument } from './chunking';
import type { ChunkPayload, ChunkingOptions, IndexedDocument } from './types';
import { promises as fs } from 'fs';
import { dirname } from 'path';

export interface IndexingSummary {
    indexed: number;
    removed: number;
    unchanged: number;
}

interface PersistenceOptions {
    metaPath: string;
    schemaVersion?: string;
    modelId?: string;
}

interface IndexerMetaFile {
    schemaVersion: string;
    modelId?: string;
    dims?: number;
    docs: Record<string, ChunkPayload[]>;
    updatedAt: number;
}

const DEFAULT_SCHEMA_VERSION = '1';

export class IncrementalIndexer {
    private chunkCache = new Map<string, Map<string, ChunkPayload>>();
    private readonly chunkingOptions?: ChunkingOptions;
    private persistence?: PersistenceOptions;
    private metaDirty = false;
    private writingMeta = false;
    private currentModelId?: string;
    private currentDims?: number;

    constructor(
        private readonly embeddings: EmbeddingsProvider,
        private readonly vectorIndex: VectorIndex,
        private readonly options?: {
            chunking?: ChunkingOptions;
            persistence?: PersistenceOptions;
        }
    ) {
        this.persistence = options?.persistence;
        this.chunkingOptions = options?.chunking;
    }

    async hydrateFromDisk(): Promise<boolean> {
        if (!this.persistence?.metaPath) return false;
        try {
            const raw = await fs.readFile(this.persistence.metaPath, 'utf-8');
            const meta = JSON.parse(raw) as IndexerMetaFile;
            if (meta.schemaVersion !== (this.persistence.schemaVersion ?? DEFAULT_SCHEMA_VERSION)) return false;
            if (this.persistence.modelId && meta.modelId && meta.modelId !== this.persistence.modelId) return false;
            this.currentModelId = meta.modelId;
            this.currentDims = meta.dims;
            this.chunkCache = new Map(
                Object.entries(meta.docs).map(([docId, chunks]) => [
                    docId,
                    new Map(chunks.map((chunk) => [chunk.chunkId, chunk])),
                ])
            );
            return true;
        } catch (error) {
            return false;
        }
    }

    async indexDocument(doc: IndexedDocument, opts?: { model?: string; signal?: AbortSignal }): Promise<IndexingSummary> {
        const chunkingOptions = this.options?.chunking;
        if (!this.chunkCache.has(doc.docId)) {
            const persisted = await this.vectorIndex.getChunksByDocId(doc.docId);
            this.chunkCache.set(doc.docId, new Map(persisted.map((chunk) => [chunk.chunkId, chunk])));
        }
        const previousChunks = this.chunkCache.get(doc.docId) ?? new Map();
        const nextChunks = chunkMarkdownDocument(doc, this.chunkingOptions);
        const nextChunkMap = new Map(nextChunks.map((chunk) => [chunk.chunkId, chunk]));

        const changedChunks = nextChunks.filter((chunk) => {
            const previous = previousChunks.get(chunk.chunkId);
            return !previous || previous.hash !== chunk.hash;
        });
        const removedIds = [...previousChunks.keys()].filter((chunkId) => !nextChunkMap.has(chunkId));

        if (changedChunks.length) {
            const embeddings = await this.embeddings.embedTextBatch(
                changedChunks.map((chunk) => chunk.content),
                { model: opts?.model, signal: opts?.signal }
            );
            if (embeddings.length !== changedChunks.length) {
                throw new Error('Embeddings provider returned mismatched vector count.');
            }
            const embeddedChunks = changedChunks.map((chunk, idx) => {
                const embedding = embeddings[idx];
                if (!embedding || embedding.values.length === 0) {
                    throw new Error(`Embedding missing for chunk ${chunk.chunkId}`);
                }
                this.currentModelId = embedding.modelId;
                this.currentDims = embedding.dims;
                return {
                    ...chunk,
                    vector: embedding.values,
                    dims: embedding.dims,
                    modelId: embedding.modelId,
                };
            });
            await this.vectorIndex.upsert(embeddedChunks);
        }

        if (removedIds.length) {
            await this.vectorIndex.delete({ chunkIds: removedIds });
        }

        this.chunkCache.set(doc.docId, nextChunkMap);
        await this.persistMeta();

        return {
            indexed: changedChunks.length,
            removed: removedIds.length,
            unchanged: nextChunks.length - changedChunks.length,
        };
    }

    getCachedChunks(docId: string): ChunkPayload[] {
        return [...(this.chunkCache.get(docId)?.values() ?? [])];
    }

    getModelId() {
        return this.currentModelId;
    }

    getDimensions() {
        return this.currentDims;
    }

    async persistMeta() {
        if (!this.persistence?.metaPath) return;
        this.metaDirty = true;
        if (this.writingMeta) return;
        this.writingMeta = true;
        try {
            while (this.metaDirty) {
                this.metaDirty = false;
                await writeMetaFile(this.persistence.metaPath, this.serializeMeta());
            }
        } finally {
            this.writingMeta = false;
        }
    }

    private serializeMeta(): IndexerMetaFile {
        const docs: Record<string, ChunkPayload[]> = {};
        for (const [docId, chunks] of this.chunkCache.entries()) {
            docs[docId] = [...chunks.values()];
        }
        return {
            schemaVersion: this.persistence?.schemaVersion ?? DEFAULT_SCHEMA_VERSION,
            modelId: this.currentModelId,
            dims: this.currentDims,
            docs,
            updatedAt: Date.now(),
        };
    }
}

const writeMetaFile = async (path: string, data: IndexerMetaFile) => {
    await fs.mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data));
    await fs.rename(tmp, path);
};
