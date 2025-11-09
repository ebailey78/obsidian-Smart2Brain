import { create, insertMultiple, remove, search, save as saveSnapshot, load as loadSnapshot, MODE_VECTOR_SEARCH } from '@orama/orama';
import type { Orama, SearchParamsVector, WhereCondition, RawData } from '@orama/orama';
import { promises as fs } from 'fs';
import { dirname } from 'path';
import type { ChunkPayload, EmbeddedChunk } from '../indexing/types';
import type { VectorDeleteFilter, VectorIndex, VectorMatch } from './VectorIndex';

type ChunkSchema = {
    id: 'string';
    chunkId: 'string';
    docId: 'string';
    path: 'string';
    headingPath: 'string[]';
    tags: 'string[]';
    sourceType: 'string';
    updatedAt: 'number';
    modelId: 'string';
    dims: 'number';
    hash: 'string';
    content: 'string';
    embedding: `vector[${number}]`;
};

type ChunkDocument = {
    id: string;
    chunkId: string;
    docId: string;
    path: string;
    headingPath: string[];
    tags: string[];
    sourceType: string;
    updatedAt: number;
    modelId: string;
    dims: number;
    hash: string;
    content: string;
    embedding: number[];
};

type RawOramaData = RawData;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface OramaIndexOptions {
    name: string;
    dimensions?: number;
}

export class OramaIndex implements VectorIndex {
    readonly name: string;
    dimensions: number;
    private db?: Orama<ChunkSchema>;
    private storagePath?: string;

    constructor(options: OramaIndexOptions & { storagePath?: string }) {
        this.name = options.name;
        this.dimensions = options.dimensions ?? 0;
        this.storagePath = options.storagePath;
    }

    setStoragePath(path: string) {
        this.storagePath = path;
    }

    async load(payload: ArrayBuffer | Uint8Array): Promise<void> {
        const buffer = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
        const raw: RawOramaData = JSON.parse(textDecoder.decode(buffer));
        const vectorSize = (
            raw as RawOramaData & {
                index?: { vectorIndexes?: { embedding?: { size?: number } } };
            }
        ).index?.vectorIndexes?.embedding?.size;
        if (typeof vectorSize === 'number') {
            this.dimensions = vectorSize;
        }
        await this.ensureDb(this.dimensions || vectorSize);
        if (!this.db) throw new Error('Failed to initialize Orama database.');
        loadSnapshot(this.db, raw);
    }

    async serialize(): Promise<ArrayBuffer> {
        if (!this.db) {
            return new ArrayBuffer(0);
        }
        const snapshot = await saveSnapshot(this.db);
        return textEncoder.encode(JSON.stringify(snapshot)).buffer;
    }

    async saveToFile(path?: string): Promise<void> {
        const targetPath = path ?? this.storagePath;
        if (!targetPath) throw new Error('No storage path configured for Orama index.');
        const buffer = new Uint8Array(await this.serialize());
        await ensureDir(dirname(targetPath));
        const tmpPath = `${targetPath}.tmp`;
        await fs.writeFile(tmpPath, buffer);
        await fs.rename(tmpPath, targetPath);
    }

    async loadFromFile(path?: string): Promise<boolean> {
        const targetPath = path ?? this.storagePath;
        if (!targetPath) throw new Error('No storage path configured for Orama index.');
        try {
            const payload = await fs.readFile(targetPath);
            await this.load(payload);
            return true;
        } catch (error) {
            return false;
        }
    }

    async upsert(chunks: EmbeddedChunk[]): Promise<void> {
        if (!chunks.length) return;
        await this.ensureDb(chunks[0].dims);
        const docs = chunks.map((chunk) => this.toDocument(chunk));
        for (const doc of docs) {
            try {
                await remove(this.db!, doc.id);
            } catch (_) {
                // document missing, safe to ignore
            }
        }
        await insertMultiple(this.db!, docs);
    }

    async delete(filter: VectorDeleteFilter): Promise<void> {
        if (!this.db) return;
        if (filter.chunkIds?.length) {
            for (const chunkId of filter.chunkIds) {
                try {
                    await remove(this.db, chunkId);
                } catch (_) {
                    // ignore
                }
            }
        }
        if (filter.docIds?.length) {
            for (const docId of filter.docIds) {
                const chunks = await this.getChunksByDocId(docId);
                for (const chunk of chunks) {
                    try {
                        await remove(this.db, chunk.chunkId);
                    } catch (_) {
                        // ignore
                    }
                }
            }
        }
    }

    async query(queryVector: number[], opts: { k: number; filter?: VectorDeleteFilter }): Promise<VectorMatch[]> {
        if (!this.db) return [];
        const vectorParams: SearchParamsVector<Orama<ChunkSchema>> = {
            mode: MODE_VECTOR_SEARCH,
            vector: {
                value: queryVector,
                property: 'embedding',
            },
            limit: opts.k,
            where: this.buildWhere(opts.filter),
        };
        const result = await search(this.db, vectorParams);
        return result.hits.map((hit) => {
            const document = hit.document as ChunkDocument;
            return {
                chunkId: document.chunkId,
                docId: document.docId,
                score: hit.score,
                metadata: this.fromDocument(document),
            };
        });
    }

    async getChunksByDocId(docId: string): Promise<ChunkPayload[]> {
        if (!this.db) return [];
        const result = await search(this.db, {
            term: undefined,
            limit: 1000,
            where: { docId },
        });
        return result.hits.map((hit) => this.fromDocument(hit.document as ChunkDocument));
    }

    private async ensureDb(dimensions?: number) {
        if (this.db) return;
        const dims = dimensions ?? this.dimensions;
        if (!dims) throw new Error('Cannot initialize Orama index without vector dimensions.');
        this.dimensions = dims;
        this.db = await create({
            schema: {
                id: 'string',
                chunkId: 'string',
                docId: 'string',
                path: 'string',
                headingPath: 'string[]',
                tags: 'string[]',
                sourceType: 'string',
                updatedAt: 'number',
                modelId: 'string',
                dims: 'number',
                hash: 'string',
                content: 'string',
                embedding: `vector[${dims}]`,
            },
        });
    }

    private toDocument(chunk: EmbeddedChunk): ChunkDocument {
        return {
            id: chunk.chunkId,
            chunkId: chunk.chunkId,
            docId: chunk.docId,
            path: chunk.path,
            headingPath: chunk.headingPath,
            tags: chunk.tags,
            sourceType: chunk.sourceType,
            updatedAt: chunk.updatedAt,
            modelId: chunk.modelId,
            dims: chunk.dims,
            hash: chunk.hash,
            content: chunk.content,
            embedding: chunk.vector,
        };
    }

    private fromDocument(doc: ChunkDocument): ChunkPayload {
        return {
            docId: doc.docId,
            chunkId: doc.chunkId,
            content: doc.content,
            hash: doc.hash,
            headingPath: doc.headingPath,
            path: doc.path,
            sourceType: doc.sourceType as ChunkPayload['sourceType'],
            tags: doc.tags,
            updatedAt: doc.updatedAt,
        };
    }

    private buildWhere(filter?: VectorDeleteFilter): WhereCondition<ChunkSchema> | undefined {
        if (!filter) return undefined;
        const clauses: WhereCondition<ChunkSchema>[] = [];
        if (filter.docIds?.length) {
            clauses.push({ docId: filter.docIds.length === 1 ? filter.docIds[0] : filter.docIds });
        }
        if (filter.chunkIds?.length) {
            clauses.push({ chunkId: filter.chunkIds.length === 1 ? filter.chunkIds[0] : filter.chunkIds });
        }
        if (!clauses.length) return undefined;
        if (clauses.length === 1) return clauses[0];
        return { and: clauses };
    }
}

const ensureDir = async (dir: string) => {
    try {
        await fs.mkdir(dir, { recursive: true });
    } catch (_) {
        // noop
    }
};
