import type { EmbeddingsProvider, EmbeddingVector } from '../EmbeddingsProvider';
import type { IndexedDocument } from '../../indexing/types';

type FetchLike = typeof fetch;

export interface LMStudioEmbeddingsProviderOptions {
    baseUrl?: string;
    model?: string;
    fetchImpl?: FetchLike;
}

const DEFAULT_BASE_URL = 'http://localhost:1234/v1';
const DEFAULT_MODEL = 'text-embedding-nomic-ada-002';

export class LMStudioEmbeddingsProvider implements EmbeddingsProvider {
    readonly id = 'lmstudio';
    readonly defaultModel: string;
    private readonly baseUrl: string;
    private readonly fetchImpl: FetchLike;

    constructor(options?: LMStudioEmbeddingsProviderOptions) {
        this.baseUrl = (options?.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
        this.defaultModel = options?.model ?? DEFAULT_MODEL;
        this.fetchImpl = options?.fetchImpl ?? fetch;
    }

    async embedTextBatch(texts: string[], opts?: { model?: string; signal?: AbortSignal }): Promise<EmbeddingVector[]> {
        if (!texts.length) return [];
        const model = opts?.model ?? this.defaultModel;
        const response = await this.fetchImpl(`${this.baseUrl}/embeddings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, input: texts }),
            signal: opts?.signal,
        });
        const json = await this.parseResponse(response);
        return json.data.map((item: { embedding: number[] }) => ({
            values: item.embedding,
            dims: item.embedding.length,
            modelId: `${this.id}:${model}`,
        }));
    }

    async embedDocument(doc: IndexedDocument, opts?: { model?: string; signal?: AbortSignal }): Promise<EmbeddingVector[]> {
        return this.embedTextBatch([doc.content], opts);
    }

    private async parseResponse(response: Response) {
        if (!response.ok) {
            const body = await response.text();
            throw new Error(`LM Studio embeddings request failed (${response.status}). Body=${truncate(body)}`);
        }
        return response.json();
    }
}

const truncate = (value: string, max = 200) => (value.length > max ? `${value.slice(0, max)}…` : value);
