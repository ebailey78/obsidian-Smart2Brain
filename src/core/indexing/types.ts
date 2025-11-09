export type SourceType = 'note' | 'pdf' | 'html' | 'youtube' | 'txt';

export interface IndexedDocument {
    docId: string;
    path: string;
    title: string;
    content: string;
    tags?: string[];
    sourceType: SourceType;
    updatedAt: number;
}

export interface ChunkingOptions {
    maxCharacters?: number;
    minCharacters?: number;
    overlap?: number;
}

export interface ChunkPayload {
    docId: string;
    chunkId: string;
    content: string;
    hash: string;
    headingPath: string[];
    path: string;
    sourceType: SourceType;
    tags: string[];
    updatedAt: number;
}

export interface EmbeddedChunk extends ChunkPayload {
    vector: number[];
    dims: number;
    modelId: string;
}

export interface ChunkDiff {
    added: ChunkPayload[];
    removedIds: string[];
    unchanged: number;
}
