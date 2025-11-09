import type { EmbeddingsProvider, EmbeddingVector } from '../EmbeddingsProvider';
import type { IndexedDocument } from '../../indexing/types';

type FetchLike = typeof fetch;

export interface OllamaEmbeddingsProviderOptions {
    baseUrl?: string;
    model?: string;
    fetchImpl?: FetchLike;
}

const DEFAULT_BASE_URL = 'http://localhost:11434';
const DEFAULT_MODEL = 'nomic-embed-text';

export class OllamaEmbeddingsProvider implements EmbeddingsProvider {
    readonly id = 'ollama';
    readonly defaultModel: string;
    private readonly baseUrl: string;
    private readonly fetchImpl: FetchLike;

    constructor(options?: OllamaEmbeddingsProviderOptions) {
        this.baseUrl = (options?.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
        this.defaultModel = options?.model ?? DEFAULT_MODEL;
        this.fetchImpl = options?.fetchImpl ?? fetch;
    }

    async embedTextBatch(texts: string[], opts?: { model?: string; signal?: AbortSignal }): Promise<EmbeddingVector[]> {
        if (!texts.length) return [];
        const model = opts?.model ?? this.defaultModel;
        const vectors: EmbeddingVector[] = [];
        for (const [idx, text] of texts.entries()) {
            const response = await this.fetchImpl(`${this.baseUrl}/api/embeddings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ model, prompt: text }),
                signal: opts?.signal,
            });
            const json = await this.parseResponse(response);
            const embedding: number[] = json.embedding;
            if (!Array.isArray(embedding)) {
                throw new Error(`Ollama embeddings response missing vector for batch index ${idx}.`);
            }
            vectors.push({
                values: embedding,
                dims: embedding.length,
                modelId: `${this.id}:${model}`,
            });
        }
        return vectors;
    }

    async embedDocument(doc: IndexedDocument, opts?: { model?: string; signal?: AbortSignal }): Promise<EmbeddingVector[]> {
        return this.embedTextBatch([doc.content], opts);
    }

    private async parseResponse(response: Response) {
        if (!response.ok) {
            const body = await response.text();
            throw new Error(`Ollama embeddings request failed (${response.status}). Body=${truncate(body)}`);
        }
        return response.json();
    }
}

const truncate = (value: string, max = 200) => (value.length > max ? `${value.slice(0, max)}…` : value);
