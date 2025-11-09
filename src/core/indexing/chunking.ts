import { createHash } from 'crypto';
import type { ChunkingOptions, ChunkPayload, IndexedDocument } from './types';

const DEFAULT_CHUNKING: Required<ChunkingOptions> = {
    maxCharacters: 1200,
    minCharacters: 400,
    overlap: 120,
};

export const hashChunkContent = (content: string): string => {
    return createHash('sha256').update(content).digest('hex');
};

const cloneHeadingPath = (headings: string[]) => headings.filter(Boolean);

export function chunkMarkdownDocument(doc: IndexedDocument, options?: ChunkingOptions): ChunkPayload[] {
    const config: Required<ChunkingOptions> = { ...DEFAULT_CHUNKING, ...options };
    const normalized = doc.content.replace(/\r\n/g, '\n');
    const lines = normalized.split('\n');
    const paragraphs: { text: string; headingPath: string[] }[] = [];
    const headingStack: string[] = [];
    let currentParagraph: string[] = [];
    let lastHeadingPath: string[] = [];

    const flushParagraph = () => {
        if (!currentParagraph.length) return;
        paragraphs.push({
            text: currentParagraph.join('\n').trim(),
            headingPath: cloneHeadingPath(lastHeadingPath),
        });
        currentParagraph = [];
    };

    for (const line of lines) {
        const headingMatch = /^(#{1,6})\s+(.*)/.exec(line);
        if (headingMatch) {
            flushParagraph();
            const level = headingMatch[1].length;
            headingStack.splice(level - 1);
            headingStack[level - 1] = headingMatch[2].trim();
            lastHeadingPath = cloneHeadingPath(headingStack);
            continue;
        }
        if (line.trim() === '') {
            flushParagraph();
            continue;
        }
        currentParagraph.push(line);
    }
    flushParagraph();

    const chunks: ChunkPayload[] = [];
    let buffer = '';
    let bufferHeading: string[] = [];
    let chunkIndex = 0;
    for (const paragraph of paragraphs) {
        const prospectiveLength = buffer.length + paragraph.text.length + 1;
        if (buffer && prospectiveLength > config.maxCharacters && buffer.length >= config.minCharacters) {
            chunks.push(createChunk(doc, buffer, bufferHeading, chunkIndex++));
            buffer = paragraph.text;
            bufferHeading = paragraph.headingPath;
            continue;
        }
        if (!buffer) {
            bufferHeading = paragraph.headingPath;
            buffer = paragraph.text;
        } else {
            buffer = `${buffer}\n\n${paragraph.text}`;
        }
    }
    if (buffer) {
        chunks.push(createChunk(doc, buffer, bufferHeading, chunkIndex++));
    }

    if (config.overlap > 0 && chunks.length > 1) {
        for (let i = 1; i < chunks.length; i++) {
            const prev = chunks[i - 1];
            const overlapSlice = prev.content.slice(-config.overlap).trim();
            if (overlapSlice) {
                chunks[i].content = `${overlapSlice}\n\n${chunks[i].content}`;
                chunks[i].hash = hashChunkContent(chunks[i].content);
            }
        }
    }

    return chunks;
}

function createChunk(doc: IndexedDocument, content: string, headingPath: string[], chunkIndex: number): ChunkPayload {
    const chunkId = `${doc.docId}:${chunkIndex}`;
    return {
        docId: doc.docId,
        chunkId,
        content,
        hash: hashChunkContent(content),
        headingPath,
        path: doc.path,
        sourceType: doc.sourceType,
        tags: doc.tags ?? [],
        updatedAt: doc.updatedAt,
    };
}
