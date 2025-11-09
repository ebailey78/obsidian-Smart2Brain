import type { VectorDeleteFilter, VectorIndex, VectorMatch } from '../../src/core/index/VectorIndex';
import type { ChunkPayload, EmbeddedChunk } from '../../src/core/indexing/types';

export class InMemoryVectorIndex implements VectorIndex {
    readonly name = 'in-memory';
    dimensions = 0;
    private store = new Map<string, EmbeddedChunk>();

    async load(): Promise<void> {
        return;
    }

    async serialize(): Promise<ArrayBuffer> {
        return new ArrayBuffer(0);
    }

    async upsert(chunks: EmbeddedChunk[]): Promise<void> {
        for (const chunk of chunks) {
            this.store.set(chunk.chunkId, chunk);
            this.dimensions = chunk.dims;
        }
    }

    async delete(filter: VectorDeleteFilter): Promise<void> {
        if (filter.chunkIds) {
            filter.chunkIds.forEach((id) => this.store.delete(id));
        }
        if (filter.docIds) {
            for (const entry of this.store.values()) {
                if (filter.docIds.includes(entry.docId)) {
                    this.store.delete(entry.chunkId);
                }
            }
        }
    }

    async query(_queryVector: number[], opts: { k: number; filter?: VectorDeleteFilter }): Promise<VectorMatch[]> {
        let chunks = [...this.store.values()];
        if (opts.filter?.docIds?.length) {
            chunks = chunks.filter((chunk) => opts.filter?.docIds?.includes(chunk.docId));
        }
        if (opts.filter?.chunkIds?.length) {
            chunks = chunks.filter((chunk) => opts.filter?.chunkIds?.includes(chunk.chunkId));
        }
        return chunks.slice(0, opts.k).map((chunk) => ({
            chunkId: chunk.chunkId,
            docId: chunk.docId,
            score: 0,
            metadata: this.toPayload(chunk),
        }));
    }

    async getChunksByDocId(docId: string): Promise<ChunkPayload[]> {
        return this.dump()
            .filter((chunk) => chunk.docId === docId)
            .map((chunk) => this.toPayload(chunk));
    }

    dump(): EmbeddedChunk[] {
        return [...this.store.values()];
    }

    private toPayload(chunk: EmbeddedChunk): ChunkPayload {
        const { vector, dims, modelId, ...rest } = chunk;
        return rest;
    }
}
