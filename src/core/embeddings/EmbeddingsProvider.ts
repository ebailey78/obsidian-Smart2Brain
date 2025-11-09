import type { IndexedDocument } from '../indexing/types';

export interface EmbeddingVector {
    values: number[];
    dims: number;
    modelId: string;
}

export interface EmbeddingsProvider {
    readonly id: string;
    readonly defaultModel: string;
    embedTextBatch(texts: string[], opts?: { model?: string; signal?: AbortSignal }): Promise<EmbeddingVector[]>;
    embedDocument?(
        doc: IndexedDocument,
        opts?: { model?: string; signal?: AbortSignal }
    ): Promise<EmbeddingVector[]>;
}
