import type { EmbeddingsProvider } from '../embeddings/EmbeddingsProvider';
import type { ChunkPayload, SourceType } from '../indexing/types';
import { OramaIndex } from '../index/OramaIndex';

export interface RetrievalFilters {
    sourceTypes?: SourceType[];
    tags?: string[];
    pathPrefix?: string;
    updatedAfter?: number;
    updatedBefore?: number;
}

export interface RetrieveOptions {
    k?: number;
    filters?: RetrievalFilters;
    model?: string;
    signal?: AbortSignal;
}

export interface RetrievedChunk {
    chunk: ChunkPayload;
    score: number;
    snippet: string;
    citationId: string;
}

export class Retriever {
    constructor(private readonly embeddings: EmbeddingsProvider, private readonly index: OramaIndex) {}

    async retrieve(query: string, options?: RetrieveOptions): Promise<RetrievedChunk[]> {
        const vectors = await this.embeddings.embedTextBatch([query], {
            model: options?.model,
            signal: options?.signal,
        });
        if (!vectors.length) return [];
        const vector = vectors[0];
        const matches = await this.index.query(vector.values, { k: options?.k ?? 5 });
        const filtered = this.applyFilters(matches, options?.filters);
        return filtered.map((match, idx) => ({
            chunk: match.metadata,
            score: match.score,
            snippet: buildSnippet(match.metadata.content),
            citationId: `${idx + 1}`,
        }));
    }

    private applyFilters(matches: Awaited<ReturnType<OramaIndex['query']>>, filters?: RetrievalFilters) {
        if (!filters) return matches;
        return matches.filter((match) => {
            const meta = match.metadata;
            if (filters.sourceTypes?.length && !filters.sourceTypes.includes(meta.sourceType)) return false;
            if (filters.tags?.length && !filters.tags.every((tag) => meta.tags?.includes(tag))) return false;
            if (filters.pathPrefix && !meta.path.startsWith(filters.pathPrefix)) return false;
            if (filters.updatedAfter && meta.updatedAt < filters.updatedAfter) return false;
            if (filters.updatedBefore && meta.updatedAt > filters.updatedBefore) return false;
            return true;
        });
    }
}

const buildSnippet = (content: string, limit = 220) => {
    const normalized = content.replace(/\s+/g, ' ').trim();
    return normalized.length > limit ? `${normalized.slice(0, limit)}…` : normalized;
};
