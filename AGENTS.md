## 0) Mission

Evaluate and modernize the fork of **Smart Second Brain (S2B)**, then extend it to:

1. ingest external sources (PDF/HTML/YouTube) into markdown notes,
2. auto-tag and auto-link notes,
3. support OpenAI-compatible LLMs (OpenAI, Ollama, LM Studio),
4. keep embeddings and indices inside the vault,
5. add “generate new note” synthesis,
6. prepare groundwork for a tool-using agent.

You are Codex. Produce actionable diffs, tests, and docs. Optimize for reliability and maintainability over cleverness.

## 1) Context and Constraints

* Codebase: Obsidian plugin (TypeScript), currently implements RAG over vault notes with local vector store.
* Non-negotiables:

  * All embeddings and indices must be storable within the vault (or `.obsidian/plugins/<plugin-id>/…`).
  * Preserve user data. Never mutate notes without explicit calls guarded by settings and dry-run previews.
  * Support OpenAI-compatible APIs. User can swap providers.
  * License: original project is **AGPL-3.0**. All additions must remain compatible.
* Performance: large vaults should index incrementally and avoid re-embedding unchanged chunks.

## 2) Deliverables

* **Report**: `TECH-PLAN.md` with current architecture map, risks, and proposed changes.
* **Implementation**:

  * `core/indexing/` refactor with incremental and background jobs.
  * `core/embeddings/` provider abstraction and dimension/version stamping.
  * `core/retrieval/` with metadata filtering (source type, date, tags).
  * `features/ingest/` for PDF, HTML, YouTube → markdown.
  * `features/autotag/` and `features/autolink/` modules.
  * `features/synthesis/` new note creation flows.
  * `agent/tools/` registry and minimal ReAct loop (scaffold, behind a feature flag).
* **Tests**: unit + integration + end-to-end smoke (mock Obsidian API).
* **CI**: lint, typecheck, test, build.
* **Docs**: updated `README.md`, `SETUP.md`, `CONFIG.md`, `SECURITY.md`, `CHANGELOG.md`.

## 3) Repository Survey Tasks

1. Build graph:

   * List packages, entrypoints, Obsidian manifest, main plugin class, settings, UI components.
   * Identify vector store usage (likely Orama or custom). Map index schema.
   * Locate chunker, embedder, retrieval, chat prompt code.
2. Quality pass:

   * Types, strict TS config, null safety, error handling, logging strategy.
   * Long-running operations, cancellation, race conditions, file watchers.
   * Token/secret handling and provider abstraction.
3. Test baseline:

   * Current tests and coverage.
   * Mocking strategy for Obsidian API.
   * How to run plugin locally (dev build), how to package.

## 4) Proposed Folder Structure (target state)

```
obsidian-s2b-fork/
  src/
    app/                     # UI and commands
    plugin.ts                # main entry
    settings/
    core/
      fs/                    # vault IO, file watchers
      chunking/              # heading-aware + fallback chunkers
      embeddings/            # providers: openai, ollama, local
      index/                 # vector store adapters (orama|faiss-js|lancedb-js)
      retrieval/             # similarity + filters, rerank hook
    llm/
      clients/               # OpenAI-compatible client, retry, streaming
      prompts/               # templates for QA, synthesis, tagging, linking
      agent/                 # minimal tool runtime (feature-flag)
      tools/                 # searchVault, createNote, openUrl, etc.
    features/
      ingest/
        pdf/
        html/
        youtube/
      autotag/
      autolink/
      synthesis/
    telemetry/               # timing + perf logs (opt-in)
  test/
    unit/
    integration/
    fixtures/
  scripts/
  manifest.json
  package.json
```

## 5) Feature Specs

### 5.1 Embeddings & Indexing

* Abstraction: `EmbeddingsProvider` interface:

  * `embedTextBatch(texts: string[], opts: { model: string }): Promise<number[][]>`
* Provider implementations:

  * OpenAI, Ollama, LM Studio; pluggable via settings.
* Index metadata schema:

  * `docId`, `chunkId`, `path`, `headingPath`, `sourceType` (`note|pdf|html|youtube`),
  * `updatedAt`, `modelId`, `dims`, `hash`.
* Incremental strategy:

  * Content hash per chunk. Re-embed only changed hashes.
  * Queue + backpressure. Cancelable jobs.
* Storage:

  * Default to Orama (JS, fast, simple). Wrap behind `VectorIndex` interface so we can swap later.

### 5.2 Retrieval

* Query flow:

  * Embed query → `k` nearest by cosine → optional LLM rerank hook.
  * Filters: `sourceType`, path prefix, tag intersection.
* Returns chunks with source links formatted as Obsidian wiki-links.

### 5.3 Ingestion

* PDF: extract text (prefer `pdfjs-dist` or `pdf-parse`), page-aware sections.
* HTML: fetch + readability → markdown (e.g., `turndown`).
* YouTube: use official transcript API if available or user-provided transcript; store URL.
* Write markdown:

  * Frontmatter: `sourceType`, `sourceUrl`, `ingestedAt`.
  * Structured sections: summary (LLM), key points, full text (collapsible).
* Immediately index new note.

### 5.4 Auto-Tagging

* Prompt LLM: “Return 3–7 tags from the following note. Prefer existing tags: …”
* Write to frontmatter `tags: []`. Provide dry-run preview UI.

### 5.5 Auto-Linking

* After save: similarity search top-N related notes → append “Related notes:” list of wiki-links.
* Optional inline linking for exact title matches.
* Provide dry-run and per-folder scopes.

### 5.6 Synthesis

* Command: **Generate new note from topic**.
* Retrieval over vault + ingested docs; LLM composes structured markdown with citations as wiki-links.
* Save under configurable folder.

### 5.7 Agent Scaffold (Feature Flag)

* `tools/` registry with:

  * `searchVault(query)`, `createNote(title, content)`, `openUrl(url)`.
* ReAct loop prompt + JSON tool calls.
* Always require explicit user confirmation before mutating notes.

## 6) Testing Strategy

* Unit: chunking, hashing, embedding adapters, index adapters, frontmatter updates.
* Integration: ingest → note creation → indexing → retrieval → synthesis.
* E2E smoke: minimal vault in temp dir, simulate commands.
* Mocks: OpenAI/Ollama HTTP, Obsidian API.
* Determinism: seedable tests, golden files for generated markdown with masked timestamps.

## 7) CI and Quality Gates

* `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
* Fail PR if:

  * coverage < threshold,
  * types fail,
  * lints fail,
  * bundle size grows > configured budget without approval.

## 8) Security & Privacy

* Never log note content by default.
* Redact tokens in logs.
* Settings: provider keys stored via Obsidian secure storage if available; warn if plain text.

## 9) Performance Budget

* Index throughput target: ≥ 2k tokens/sec on mid-tier machine for embedding pipeline.
* Retrieval latency target: < 150 ms for top-10 nearest on medium vault.
* Background jobs yield to UI. Rate-limit embeddings.

## 10) Developer Commands (assumed)

```bash
# Setup
pnpm install

# Dev build with live reload
pnpm dev

# Typecheck and lint
pnpm typecheck
pnpm lint

# Run tests
pnpm test

# Production build (outputs to build/ or dist/)
pnpm build

# Local install helper (copies to your test vault's .obsidian/plugins/<id>)
pnpm run install-local -- --vaultPath "~/Vaults/TestVault"
```

## 11) Definition of Done

* All deliverables in §2 complete.
* Manual test plan executed on small and medium vaults.
* No unhandled promise rejections, no blocking UI during long ops.
* Docs updated. Changelog written. Version bumped.

## 12) Risk Log (track in `TECH-PLAN.md`)

* Embedding model drift (dims/quality).
* Vector index file bloat with sync systems.
* HTML parsing variability.
* YouTube transcript availability.

## 13) Open Questions (Codex to answer in `TECH-PLAN.md`)

* Exact current vector store and schema?
* Any hard coupling that blocks modularization?
* Best JS libraries for PDF/HTML conversion given bundle constraints?
* Minimal agent tool set for v1 without overreach?



