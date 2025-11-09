import type { Retriever, RetrievedChunk } from '../../core/retrieval/retriever';
import type { LLMClient, ChatMessage, ChatStreamChunk } from '../../llm/clients/LLMClient';
import { buildQaPrompt } from '../../llm/prompts/qa';
import { buildSynthesisPrompt } from '../../llm/prompts/synthesis';
import type { SourceType } from '../../core/indexing/types';

export type RuntimeMode = 'qa' | 'synthesis';

export interface RuntimeCitation {
    id: string;
    path: string;
    headingPath: string[];
    sourceType: SourceType;
}

export type RuntimeEvent =
    | { type: 'status'; status: 'retrieving' | 'generating' }
    | { type: 'token'; token: string }
    | { type: 'complete'; content: string; citations: RuntimeCitation[] };

export interface RuntimeOptions {
    mode?: RuntimeMode;
    k?: number;
    language?: string;
    signal?: AbortSignal;
    synthesisTopic?: string;
    desiredSections?: string[];
    temperature?: number;
    model: string;
}

export class NewRuntime {
    constructor(private readonly retriever: Retriever, private readonly client: LLMClient) {}

    async *run(query: string, opts: RuntimeOptions): AsyncIterable<RuntimeEvent> {
        yield { type: 'status', status: 'retrieving' };
        const retrieved = await this.retriever.retrieve(query, { k: opts.k, signal: opts.signal });
        const prompt = this.buildPrompt(query, retrieved, opts);
        yield { type: 'status', status: 'generating' };
        let finalContent = '';
        for await (const chunk of this.client.chat({
            messages: prompt.messages,
            model: opts.model,
            temperature: opts.temperature,
            signal: opts.signal,
        })) {
            if (chunk.type === 'token') {
                finalContent += chunk.token;
                yield { type: 'token', token: chunk.token };
            } else if (chunk.type === 'complete') {
                finalContent = chunk.content ?? finalContent;
            }
        }
        const citations = buildCitations(retrieved);
        const withSources = appendSources(finalContent, citations);
        yield { type: 'complete', content: withSources, citations };
    }

    private buildPrompt(query: string, chunks: RetrievedChunk[], opts: RuntimeOptions): { messages: ChatMessage[] } {
        if (opts.mode === 'synthesis') {
            return {
                messages: buildSynthesisPrompt({
                    topic: opts.synthesisTopic ?? query,
                    retrievedChunks: chunks,
                    language: opts.language,
                    desiredSections: opts.desiredSections,
                }),
            };
        }
        return {
            messages: buildQaPrompt({
                query,
                retrievedChunks: chunks,
                language: opts.language,
            }),
        };
    }
}

const buildCitations = (chunks: RetrievedChunk[]): RuntimeCitation[] =>
    chunks.map((chunk) => ({
        id: chunk.citationId,
        path: chunk.chunk.path,
        headingPath: chunk.chunk.headingPath,
        sourceType: chunk.chunk.sourceType,
    }));

const appendSources = (content: string, citations: RuntimeCitation[]) => {
    if (!citations.length) return content;
    const lines = citations.map((citation) => `[${citation.id}] [[${citation.path}]]`);
    return `${content.trim()}\n\nSources:\n${lines.join('\n')}`;
};
