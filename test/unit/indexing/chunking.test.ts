import { describe, it, expect } from 'vitest';
import { chunkMarkdownDocument, hashChunkContent } from '../../../src/core/indexing/chunking';
import type { IndexedDocument } from '../../../src/core/indexing/types';

const baseDoc: IndexedDocument = {
    docId: 'doc-1',
    path: 'Test Note.md',
    title: 'Test Note',
    content: `# Title

Alpha paragraph spanning multiple sentences.

## Section

Bravo paragraph here.

## Section

Charlie paragraph here.`,
    sourceType: 'note',
    updatedAt: Date.now(),
};

describe('hashChunkContent', () => {
    it('creates deterministic hashes', () => {
        const one = hashChunkContent('hello world');
        const two = hashChunkContent('hello world');
        const three = hashChunkContent('hello world!');
        expect(one).toEqual(two);
        expect(three).not.toEqual(one);
    });
});

describe('chunkMarkdownDocument', () => {
    it('splits documents into heading-aware chunks', () => {
        const chunks = chunkMarkdownDocument(baseDoc, { maxCharacters: 80, minCharacters: 10, overlap: 0 });
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks[0].headingPath[0]).toBe('Title');
        expect(chunks.some((chunk) => chunk.headingPath.includes('Section'))).toBe(true);
    });

    it('produces identical hashes for unchanged content', () => {
        const first = chunkMarkdownDocument(baseDoc);
        const second = chunkMarkdownDocument({ ...baseDoc });
        expect(first.map((chunk) => chunk.hash)).toEqual(second.map((chunk) => chunk.hash));
    });

    it('changes hashes when paragraph text updates', () => {
        const baseline = chunkMarkdownDocument(baseDoc);
        const updated = chunkMarkdownDocument({
            ...baseDoc,
            content: baseDoc.content.replace('Bravo paragraph', 'Updated content block'),
        });
        const difference = updated.filter((chunk, index) => chunk.hash !== baseline[index]?.hash);
        expect(difference.length).toBeGreaterThan(0);
    });
});
