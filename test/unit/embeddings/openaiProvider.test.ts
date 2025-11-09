import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OpenAIEmbeddingsProvider } from '../../../src/core/embeddings/providers/OpenAIEmbeddingsProvider';

const createResponse = (data: unknown, ok = true, status = 200) =>
    ({
        ok,
        status,
        json: () => Promise.resolve(data),
        text: () => Promise.resolve(JSON.stringify(data)),
    }) as Response;

describe('OpenAIEmbeddingsProvider', () => {
    const fetchMock = vi.fn<Parameters<typeof fetch>, Promise<Response>>();

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockReset();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('sends batched request and parses embeddings', async () => {
        fetchMock.mockResolvedValue(createResponse({ data: [{ embedding: [0.1, 0.2, 0.3] }] }));
        const provider = new OpenAIEmbeddingsProvider({ apiKey: 'sk-test', fetchImpl: fetchMock });
        const result = await provider.embedTextBatch(['hello world']);
        expect(fetchMock).toHaveBeenCalledWith('https://api.openai.com/v1/embeddings', expect.objectContaining({ method: 'POST' }));
        expect(result[0]).toEqual({
            values: [0.1, 0.2, 0.3],
            dims: 3,
            modelId: 'openai:text-embedding-3-small',
        });
    });

    it('throws with redacted key when request fails', async () => {
        fetchMock.mockResolvedValue(createResponse({ error: 'bad key' }, false, 401));
        const provider = new OpenAIEmbeddingsProvider({ apiKey: 'sk-1234567890', fetchImpl: fetchMock });
        await expect(provider.embedTextBatch(['test'])).rejects.toThrow(/Key=sk-1…7890/);
    });
});
