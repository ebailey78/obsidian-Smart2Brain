import type { EmbeddingsProvider, EmbeddingVector } from '../EmbeddingsProvider';
import type { IndexedDocument } from '../../indexing/types';

type FetchLike = typeof fetch;

export interface OpenAIEmbeddingsProviderOptions {
    apiKey: string;
    baseUrl?: string;
    defaultModel?: string;
    organization?: string;
    fetchImpl?: FetchLike;
}

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';

export class OpenAIEmbeddingsProvider implements EmbeddingsProvider {
    readonly id = 'openai';
    readonly defaultModel: string;
    private readonly apiKey: string;
    private readonly baseUrl: string;
    private readonly organization?: string;
    private readonly fetchImpl: FetchLike;

    constructor(options: OpenAIEmbeddingsProviderOptions) {
        this.apiKey = options.apiKey;
        this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
        this.organization = options.organization;
        this.defaultModel = options.defaultModel ?? 'text-embedding-3-small';
        this.fetchImpl = options.fetchImpl ?? fetch;
        if (!this.apiKey) throw new Error('OpenAIEmbeddingsProvider requires an API key.');
    }

    async embedTextBatch(texts: string[], opts?: { model?: string; signal?: AbortSignal }): Promise<EmbeddingVector[]> {
        if (!texts.length) return [];
        const model = opts?.model ?? this.defaultModel;
        const response = await this.fetchImpl(`${this.baseUrl}/embeddings`, {
            method: 'POST',
            headers: this.getHeaders(),
            body: JSON.stringify({ model, input: texts }),
            signal: opts?.signal,
        });
        const json = await this.parseResponse(response, 'OpenAI embeddings');
        return json.data.map((item: { embedding: number[] }) => ({
            values: item.embedding,
            dims: item.embedding.length,
            modelId: `${this.id}:${model}`,
        }));
    }

    async embedDocument(doc: IndexedDocument, opts?: { model?: string; signal?: AbortSignal }): Promise<EmbeddingVector[]> {
        return this.embedTextBatch([doc.content], opts);
    }

    private getHeaders(): Record<string, string> {
        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
        };
        if (this.organization) headers['OpenAI-Organization'] = this.organization;
        return headers;
    }

    private async parseResponse(response: Response, context: string) {
        if (!response.ok) {
            const text = await response.text();
            throw new Error(`${context} request failed (${response.status}). Key=${redact(this.apiKey)} Body=${truncate(text)}`);
        }
        return response.json();
    }
}

const redact = (secret: string) => {
    if (!secret) return '<redacted>';
    if (secret.length <= 8) return `${secret[0]}***${secret[secret.length - 1]}`;
    return `${secret.slice(0, 4)}…${secret.slice(-4)}`;
};

const truncate = (value: string, max = 200) => (value.length > max ? `${value.slice(0, max)}…` : value);
