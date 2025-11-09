# Tasks Backlog

Issue-style backlog aligned with AGENTS.md. Each item includes acceptance criteria (AC).

## 1. Core abstractions
1. **Embeddings provider interface + adapters**  
   - AC1: `EmbeddingsProvider` interface lives under `src/core/embeddings`.  
   - AC2: Implement OpenAI, Ollama, LM Studio providers selectable via settings.  
   - AC3: Providers expose model metadata (dims, max batch) and handle AbortSignal cancellation.  
   - AC4: Unit tests mock HTTP calls and verify batching + error surfacing.

2. **Vector index abstraction**  
   - AC1: `VectorIndex` interface supports load/serialize/upsert/query/delete with metadata filter input.  
   - AC2: Default Orama adapter stores files under `.obsidian/plugins/<id>/index/<model>/`.  
   - AC3: Metadata schema persisted per chunk (docId, chunkId, path, hash, dims, tags, sourceType).  
   - AC4: Integration test proves we can save/load and retrieve same results deterministically.

3. **Incremental indexing job runner**  
   - AC1: `IndexingQueue` class accepts jobs with content hash and resumes after restart.  
   - AC2: Jobs chunk documents (heading-aware) and re-embed only changed hashes.  
   - AC3: Progress + ETA published via store and cancellable.  
   - AC4: Background worker yields to UI and enforces rate limits.

## 2. Retrieval & synthesis
4. **Metadata-aware retrieval service**  
   - AC1: `core/retrieval` exposes `retrieve(query, filters, reranker?)`.  
   - AC2: Filters support source type, tag intersection, date range, path prefix.  
   - AC3: Optional rerank hook accepts LLM client returning re-ordered matches.  
   - AC4: Unit tests cover filtering logic; integration test with in-memory index ensures deterministic results.

5. **Generate new note (synthesis)**  
   - AC1: Adds command + UI to enter topic and target folder.  
   - AC2: Executes retrieval + LLM prompt to draft structured markdown with wiki-link citations.  
   - AC3: Saves note under configured folder with frontmatter and logs run metadata.  
   - AC4: Dry-run preview available before writing; integration test mocks LLM to assert note format.

## 3. Ingestion & automation
6. **Ingestion pipelines**  
   - AC1: `features/ingest/pdf|html|youtube` convert sources to markdown with summary/key points/full text.  
   - AC2: Each pipeline writes frontmatter (`sourceType`, `sourceUrl`, `ingestedAt`, metadata).  
   - AC3: Pipelines push resulting notes into indexing queue immediately.  
   - AC4: UI wizard supports batch ingestion with progress + error reporting.

7. **Auto-tagging module**  
   - AC1: LLM prompt returns 3–7 tags, preferring existing vault tags (passed in).  
   - AC2: Provides dry-run UI listing proposed changes and per-note confirmation.  
   - AC3: Writes to frontmatter `tags` without mutating other keys; supports selective folders.  
   - AC4: Unit tests validate prompt parsing and tag merge logic.

8. **Auto-linking module**  
   - AC1: After save, run similarity search to append “Related notes” wiki-links.  
   - AC2: Optional inline linking for exact title matches with toggle + scope.  
   - AC3: Exposes dry-run panel and respects write protections.  
   - AC4: Tests cover deduplication and formatting of wiki-links.

## 4. Agent groundwork
9. **Tool registry + feature flag**  
   - AC1: `agent/tools` exports registry with `searchVault`, `createNote`, `openUrl`.  
   - AC2: Minimal ReAct loop implemented but gated behind feature flag + confirmation modals.  
   - AC3: Tools reuse retrieval/index APIs; createNote enforces dry-run.  
   - AC4: Unit tests verify JSON tool call parsing and permission prompts.

## 5. Platform & QA
10. **Testing and CI pipeline**  
    - AC1: Add Vitest + e2e smoke harness mocking Obsidian API.  
    - AC2: CI runs `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.  
    - AC3: Coverage threshold enforced; failures block PR.  
    - AC4: Document local test commands in `SETUP.md` and `CONFIG.md`.

11. **Security & privacy hardening**  
    - AC1: Logging utilities redact secrets + note content by default.  
    - AC2: Provider keys stored via Obsidian secure storage when available; fallback warns user.  
    - AC3: `SECURITY.md` documents data flows, sync implications, and bug reporting process.  
    - AC4: Add automated check preventing accidental note mutation without confirmation.
