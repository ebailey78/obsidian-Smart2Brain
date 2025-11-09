import type { ChatMessage } from '../clients/LLMClient';
import type { RetrievedChunk } from '../../core/retrieval/retriever';

export interface SynthesisPromptInput {
    topic: string;
    retrievedChunks: RetrievedChunk[];
    language?: string;
    desiredSections?: string[];
}

export const buildSynthesisPrompt = (input: SynthesisPromptInput): ChatMessage[] => {
    const system: ChatMessage = {
        role: 'system',
        content:
            'You generate well-structured Obsidian notes that synthesize multiple sources. Use markdown headings, bullet lists, and include citations as [n] that map to wiki-links.',
    };

    const sections = input.desiredSections?.length
        ? `Target sections: ${input.desiredSections.join(', ')}`
        : 'Use sections Introduction, Details, Takeaways.';

    const contextBlock = input.retrievedChunks
        .map(
            (chunk) =>
                `[${chunk.citationId}] Path: ${chunk.chunk.path}\nHeading: ${chunk.chunk.headingPath.join(' > ') || 'Root'}\nContent: ${chunk.chunk.content}`
        )
        .join('\n\n');

    const user: ChatMessage = {
        role: 'user',
        content: `Topic: ${input.topic}\n${sections}\nLanguage: ${
            input.language ?? 'en'
        }\nContext:\n${contextBlock}\nInstructions:\n- Produce markdown with clear headings.\n- Include inline citations like [n] referencing provided context.\n- Add a final Sources section with wiki-links [[path]] matching [n].`,
    };

    return [system, user];
};
