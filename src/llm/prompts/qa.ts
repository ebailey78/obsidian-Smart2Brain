import type { ChatMessage } from '../clients/LLMClient';
import type { RetrievedChunk } from '../../core/retrieval/retriever';

export interface QaPromptInput {
    query: string;
    retrievedChunks: RetrievedChunk[];
    language?: string;
    chatHistory?: string;
}

export const buildQaPrompt = (input: QaPromptInput): ChatMessage[] => {
    const systemMessage: ChatMessage = {
        role: 'system',
        content:
            'You are Smart Second Brain, an Obsidian assistant that answers strictly from the provided context. Cite sources as [n] and reference them using Obsidian wiki links. If the answer is unknown, reply that you do not have enough information.',
    };

    const contextBlock = input.retrievedChunks
        .map(
            (chunk) =>
                `[${chunk.citationId}] Path: ${chunk.chunk.path}\nHeading: ${chunk.chunk.headingPath.join(' > ') || 'Root'}\nContent: ${chunk.chunk.content}`
        )
        .join('\n\n');

    const historyBlock = input.chatHistory ? `Previous conversation:\n${input.chatHistory}\n\n` : '';
    const userMessage: ChatMessage = {
        role: 'user',
        content: `${historyBlock}Answer the question using only this context.\nContext:\n${contextBlock}\n\nQuestion: ${input.query}\nLanguage: ${
            input.language ?? 'en'
        }\nInstructions:\n- Reference sources inline using [n].\n- After the answer, list Sources: and include wiki-links like [[path]] matching [n].`,
    };

    return [systemMessage, userMessage];
};
