# TECH-PLAN

## Mission recap
Modernize the Smart Second Brain fork into a modular Obsidian plugin that can ingest external sources, manage embeddings/indexes inside the vault, support OpenAI-compatible providers, and lay groundwork for autonomous tooling while preserving user data and reliability.

## 1. Current architecture map
```
┌───────────────────────────────────────────────────────┐
│ Obsidian Plugin (src/main.ts)                         │
│  - Loads settings into Svelte stores                  │
│  - Registers views/commands                           │
│  - Instantiates SmartSecondBrain                      │
└───────────────┬───────────────────────────────────────┘
                │
┌───────────────▼───────────────────────────────────────┐
│ SmartSecondBrain (src/SmartSecondBrain.ts)            │
│  - Wraps papa-ts (Papa client)                        │
│  - Streams vault docs via obsidianDocumentLoader      │
│  - Calls Papa.embedDocuments / run                    │
│  - Saves Orama vectorstore binaries to plugin dir     │
│  - Forwards vault events (change/delete/rename)       │
└───────────────┬───────────────────────────────────────┘
                │
┌───────────────▼───────────────┐     ┌────────────────────────────┐
│ papa-ts backend (external)    │     │ UI layer (Svelte views)    │
│  - Chunking, embeddings       │     │  - Chat view               │
│  - Vector index (Orama)       │     │  - Settings/onboarding     │
│  - Retrieval and chat RAG     │     │  - Quick settings drawer   │
└───────────────────────────────┘     └────────────────────────────┘
```

**Observations**
- Indexing, embeddings, retrieval, and chunking are opaque; no local abstractions exist.
- No ingestion/autotag/autolink modules; no background job orchestration.
- Settings are dense monolith; missing toggles for future features.
- No automated tests, no CI commands, limited error handling (promises unguarded).

## 2. Target architecture map
```
obsidian-s2b-fork/src
├─ plugin.ts (entry) -> App bootstrap
├─ app/ (Svelte UI + commands)
├─ settings/ (schema + persistence)
├─ core/
│   ├─ fs/ (vault IO, watchers)
│   ├─ chunking/ (heading-aware chunkers, hashing)
│   ├─ embeddings/
│   │    ├─ EmbeddingsProvider (interface)
│   │    ├─ OpenAIProvider, OllamaProvider, LMStudioProvider
│   ├─ index/
│   │    ├─ VectorIndex interface + adapters (Orama, LanceDB, FAISS-js)
│   │    └─ persistence inside vault
│   ├─ retrieval/ (filters, rerank hook)
│   └─ indexing/ (incremental/background job queue)
├─ llm/
│   ├─ clients/ (OpenAI-compatible client, retries, streaming)
│   ├─ prompts/ (QA, tagging, linking, synthesis)
│   └─ agent/ (feature-flagged ReAct runtime)
├─ features/
│   ├─ ingest/ (pdf/html/youtube pipelines)
│   ├─ autotag/
│   ├─ autolink/
│   └─ synthesis/
└─ agent/tools/ (searchVault, createNote, openUrl, etc.)
```

**Key target properties**
- Embeddings/index layers are pluggable and versioned; data lives in `.obsidian/plugins/<id>/…` or inside the vault.
- Incremental, resumable indexing jobs with chunk hashes and metadata.
- Retrieval exposes filters (source type, tags, timestamps) and optional reranking.
- Ingestion writes structured markdown (frontmatter + sections) and feeds directly into indexing queue.
- Auto-tag/autolink operate with dry-run previews and settings toggles.
- Synthesis command composes new notes with wiki-link citations.
- Agent scaffold sits behind a feature flag and uses the same tooling APIs.

## 3. Interfaces to introduce

### Embeddings
```ts
export interface EmbeddingVector {
    chunkId: string;
    values: number[];
    dims: number;
    modelId: string;
}

export interface EmbeddingsProvider {
    readonly id: string;
    readonly defaultModel: string;
    embedTextBatch(
        texts: string[],
        opts: { model?: string; signal?: AbortSignal }
    ): Promise<EmbeddingVector[]>;
    embedDocument?(
        doc: IndexedDocument,
        opts?: { model?: string; signal?: AbortSignal }
    ): Promise<EmbeddingVector[]>;
}
```

Provider implementations: `OpenAIEmbeddingsProvider`, `OllamaEmbeddingsProvider`, `LMStudioEmbeddingsProvider`, plus mocks for tests.

### Vector index
```ts
export interface VectorIndex {
    readonly name: string;
    readonly dimensions: number;
    load(payload: ArrayBuffer | Uint8Array): Promise<void>;
    serialize(): Promise<ArrayBuffer>;
    upsert(vectors: IndexedChunk[]): Promise<void>;
    delete(predicate: VectorDeleteFilter): Promise<void>;
    query(
        queryVector: number[],
        opts: { k: number; filter?: RetrievalFilter }
    ): Promise<VectorMatch[]>;
}
```

Adapters: Orama (existing), LanceDB (future), FAISS-js (future). Metadata filter is handled by `RetrievalFilter`.

### Incremental indexing
```ts
export interface IndexingJob {
    docId: string;
    sourceType: 'note' | 'pdf' | 'html' | 'youtube';
    content: string;
    frontmatter: Record<string, unknown>;
    updatedAt: number;
}

export type ChunkMetadata = {
    docId: string;
    chunkId: string;
    path: string;
    headingPath: string[];
    sourceType: string;
    tags: string[];
    hash: string;
    updatedAt: number;
    modelId: string;
    dims: number;
};
```

`IndexingQueue` orchestrates chunking, hashing, embedding, and persistence with pausable jobs.

## 4. Data schemas

### Vector index metadata (stored per chunk)
| Field        | Type      | Notes |
|--------------|-----------|-------|
| `docId`      | string    | Stable document identifier (vault path or ingestion slug). |
| `chunkId`    | string    | Deterministic chunk hash or UUID. |
| `path`       | string    | Vault path to markdown note. |
| `headingPath`| string[]  | Hierarchical headings (H1 → H4). |
| `sourceType` | `'note' \| 'pdf' \| 'html' \| 'youtube' \| 'txt'` | Enables filters. |
| `tags`       | string[]  | Derived from frontmatter. |
| `updatedAt`  | number    | Unix ms for incremental reindexing. |
| `modelId`    | string    | Embedding model unique id (provider:model@version). |
| `dims`       | number    | Embedding dimensions (guard mismatches). |
| `hash`       | string    | Content hash (sha256) to detect changes. |

### Frontmatter for ingested notes
```yaml
---
title: "<auto or source title>"
sourceType: pdf|html|youtube|txt
sourceUrl: "<original URL or file:/// path>"
ingestedAt: 2025-11-08T22:15:00.000Z
tags:
  - ingest/pending-tagging
chunkVersion: 1
embedding:
  modelId: openai:text-embedding-3-large
  dims: 3072
  hash: "<note-level hash>"
metadata:
  pageCount: 23 # for pdf
  channel: "<youtube channel>"
---
```

Body layout:
1. Summary (LLM optional)
2. Key points (bullets)
3. Full text (collapsible)
4. References/citations

## 5. Milestones & estimates

1. **Foundation refactor (this PR + follow-up)** — 1.5 weeks  
   - Add core folder structure, EmbeddingsProvider/VectorIndex interfaces, incremental chunking utilities, Vitest setup, basic ingestion stub, repo/test docs.

2. **Indexing & embeddings abstraction** — 2 weeks  
   - Implement OpenAI/Ollama/LM Studio embedding providers, Orama VectorIndex adapter, metadata persistence, incremental job queue, settings for provider selection and storage paths.

3. **Retrieval filters + rerank hook** — 1 week  
   - Build metadata-aware query API, add rerank interface (LLM or scoring), expose filters (source type, tags, path prefix) in UI and settings, adapt chat prompts to cite metadata.

4. **Ingestion pipelines** — 2.5 weeks  
   - PDF, HTML, YouTube ingestion modules, readability/markdown conversion, frontmatter scaffolding, ingestion queue with progress UI, direct indexing after ingest.

5. **Auto-tag & auto-link** — 1.5 weeks  
   - Tagging prompts, dry-run preview UI, frontmatter writes, related-notes section with similarity search, settings toggles and per-folder scopes.

6. **Synthesis + agent scaffold** — 2 weeks  
   - Generate-new-note command, prompt templates with citations, agent tool registry (searchVault/createNote/openUrl) behind feature flag, confirmation modals before mutations.

7. **Testing & CI hardening** — ongoing (parallel)  
    - Unit/integration/e2e coverage, Obsidian API mocks, CI pipeline running `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

**Beta runtime status.** The new retrieval + chat runtime (LLM clients + retriever + prompts + `NewRuntime`) now exists behind the “New Retrieval + Chat Runtime (beta)” toggle. When enabled it instantiates an Orama index via the incremental indexer, uses the selected provider (OpenAI/Ollama/LM Studio) for embeddings + chat, and streams answers with citations. Papa-ts remains the default to avoid regressions while the beta pipeline soaks.

## 6. Risk log
| Risk | Impact | Mitigation |
|------|--------|------------|
| Embedding model drift (dims change) | Corrupt vector stores, failed retrieval | Stamp `modelId` + `dims` in metadata and refuse to merge mismatched chunks; provide migration script. |
| Vector store bloat with sync (large binaries) | Sync slowness, storage | Support sharded indices per folder/source and allow storing inside vault folder with pruning; document sync exclusions. |
| HTML/PDF parsing variability | Bad markdown output | Use battle-tested libs (`pdfjs-dist`, `pdf-parse`, `@mozilla/readability`, `turndown`); add snapshot tests and fallback plain-text parser. |
| YouTube transcript availability | Incomplete ingestion | Allow user-supplied transcript uploads and indicate missing transcripts in note frontmatter; integrate `yt-transcript` with graceful failure states. |
| Long-running background jobs blocking UI | Poor UX, timeouts | Use job queue with cooperative yielding + `requestIdleCallback` on desktop, display progress notifications, allow pause/cancel. |
| Secret leakage in logs/UI | Privacy leak | Centralised logging with redaction utilities, never include note content in telemetry; warn users when storing keys in plain settings. |
| Agent overreach mutating notes | Data loss | Feature flag + confirmation modals + dry-run output; enforce tool contract requiring user approval for write operations. |

## 7. Open questions (with initial answers)
1. **Exact current vector store and schema?**  
   Papa-ts uses Orama vectors stored as binary snapshots (one per embedding model). No explicit schema is exposed; we will define our own metadata layer alongside Orama collections stored inside the vault to regain control.

2. **Any hard coupling that blocks modularization?**  
   `SmartSecondBrain` directly manipulates `Papa` for everything, but Papa itself exposes document-level APIs. We can progressively wrap Papa behind our interfaces (first using adapters that proxy to Papa, later allowing swaps). UI components interact only with `SmartSecondBrain`, so refactoring can stay localized.

3. **Best JS libraries for PDF/HTML conversion within bundle constraints?**  
   - PDF: `pdfjs-dist` for parsing + custom page chunker, optionally `pdf-parse` (Node only) when running desktop.  
   - HTML: `@mozilla/readability` + `turndown` to convert cleaned DOM to markdown.  
   - YouTube transcripts: `@distube/ytdl-core` for metadata + `youtube-transcript` (or official API when keys available). Bundle size managed via dynamic imports and workerized parsers.

4. **Minimal agent tool set for v1?**  
   `searchVault(query)` (wraps retrieval API with filters), `createNote(title, content, frontmatter)` (writes to vault with dry-run), `openUrl(url)` (delegates to Obsidian shell). Hook these into a ReAct loop with user confirmation gates.

## 8. Next steps after this plan
1. Merge PoC interfaces + ingestion stub to unblock future work.
2. Flesh out embeddings/index adapters targeting OpenAI/Ollama/LM Studio.
3. Stand up metadata-aware retrieval service with filters and rerank extension point.
4. Expand ingestion into full pipelines with queue + UI, then tackle auto-tag/auto-link + synthesis.

This plan aligns with AGENTS.md mission by prioritizing modularity, vault-contained data, and safe-by-default automation while creating space for future agent features.
