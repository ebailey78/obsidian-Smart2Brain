import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LMStudioEmbeddingsProvider } from '../../../src/core/embeddings/providers/LMStudioEmbeddingsProvider';

const createResponse = (data: unknown, ok = true, status = 200) =>
    ({
        ok,
        status,
        json: () => Promise.resolve(data),
        text: () => Promise.resolve(JSON.stringify(data)),
    }) as Response;

describe('LMStudioEmbeddingsProvider', () => {
    const fetchMock = vi.fn<Parameters<typeof fetch>, Promise<Response>>();

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockReset();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('sends OpenAI-compatible request', async () => {
        fetchMock.mockResolvedValue(createResponse({ data: [{ embedding: [0.9, 0.1] }] }));
        const provider = new LMStudioEmbeddingsProvider({ baseUrl: 'http://localhost:9999/v1', model: 'mxbai-test', fetchImpl: fetchMock });
        const result = await provider.embedTextBatch(['note']);
        expect(fetchMock).toHaveBeenCalledWith(
            'http://localhost:9999/v1/embeddings',
            expect.objectContaining({
                body: JSON.stringify({ model: 'mxbai-test', input: ['note'] }),
            })
        );
        expect(result[0].modelId).toBe('lmstudio:mxbai-test');
    });
});
