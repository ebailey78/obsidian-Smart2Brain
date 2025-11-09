import type { ChunkPayload, EmbeddedChunk } from '../indexing/types';

export interface VectorDeleteFilter {
    chunkIds?: string[];
    docIds?: string[];
}

export interface VectorMatch {
    chunkId: string;
    docId: string;
    score: number;
    metadata: ChunkPayload;
}

export interface VectorIndex {
    readonly name: string;
    readonly dimensions: number;
    load(payload: ArrayBuffer | Uint8Array): Promise<void>;
    serialize(): Promise<ArrayBuffer>;
    upsert(chunks: EmbeddedChunk[]): Promise<void>;
    delete(filter: VectorDeleteFilter): Promise<void>;
    query(queryVector: number[], opts: { k: number; filter?: VectorDeleteFilter }): Promise<VectorMatch[]>;
    getChunksByDocId(docId: string): Promise<ChunkPayload[]>;
}
