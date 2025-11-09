import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OllamaEmbeddingsProvider } from '../../../src/core/embeddings/providers/OllamaEmbeddingsProvider';

const createResponse = (data: unknown, ok = true, status = 200) =>
    ({
        ok,
        status,
        json: () => Promise.resolve(data),
        text: () => Promise.resolve(JSON.stringify(data)),
    }) as Response;

describe('OllamaEmbeddingsProvider', () => {
    const fetchMock = vi.fn<Parameters<typeof fetch>, Promise<Response>>();

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockReset();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('calls Ollama endpoint per text', async () => {
        fetchMock.mockResolvedValue(createResponse({ embedding: [0.4, 0.5] }));
        const provider = new OllamaEmbeddingsProvider({ model: 'nomic-embed-text', fetchImpl: fetchMock });
        const result = await provider.embedTextBatch(['chunk-a']);
        expect(fetchMock).toHaveBeenCalledWith(
            'http://localhost:11434/api/embeddings',
            expect.objectContaining({
                method: 'POST',
                body: JSON.stringify({ model: 'nomic-embed-text', prompt: 'chunk-a' }),
            })
        );
        expect(result[0]).toEqual({
            values: [0.4, 0.5],
            dims: 2,
            modelId: 'ollama:nomic-embed-text',
        });
    });
});
