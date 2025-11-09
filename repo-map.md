# Repo Map

## High-level structure
- `manifest.json` – Obsidian plugin manifest (id `smart-second-brain`, desktop-only, min app `1.5.0`).
- `src/main.ts` – plugin entry that registers settings tab, ribbon commands, views, global metadata/vault listeners, and persists `PluginData`. Loads `SmartSecondBrain` and wires Svelte stores to Obsidian events.
- `src/SmartSecondBrain.ts` – orchestrates everything related to the `papa-ts` backend (init, incremental embeddings via `Papa.embedDocuments`, running chats, vector store persistence under `.obsidian/plugins/smart-second-brain/vectorstores`).
- `src/store.ts` – Svelte store singletons for plugin state, chat history, run state, error state, etc. Utilities for serialising chats.
- `src/components/**` – Svelte components grouped by feature: `Chat` UI, onboarding flow, modal dialogs, settings (Ollama/OpenAI config), base UI primitives.
- `src/views/**` – Obsidian `ItemView` wrappers embedding the Svelte components (`ChatView`, onboarding/setup view, settings view).
- `src/controller/**` – Thin “service” modules for talking to Ollama/OpenAI HTTP endpoints and handling chat message UX (markdown rendering, copy buttons, etc.).
- `src/lang/**` – i18n catalogues consumed via `svelte-i18n`.
- `src/logging.ts` – small log-level gated console logger.
- `styles.css` – global styles injected by the plugin.

## Data & runtime flow
1. On load the plugin hydrates `PluginData` from Obsidian storage into the `data` store and instantiates `SmartSecondBrain`.
2. `SmartSecondBrain.init()` validates provider configuration (Ollama running, OpenAI key), instantiates a `Papa` client, then uses `obsidianDocumentLoader` to stream every markdown file (minus `excludeFF`) into the Papa embedding pipeline. The resulting Orama vector store binary is saved per-embedding model in `.obsidian/plugins/smart-second-brain/vectorstores/<model>.bin`.
3. The plugin registers Obsidian vault listeners (`metadataCache.changed`, `vault.delete`, `vault.rename`) that forward single-file updates into `SmartSecondBrain` which in turn calls Papa’s incremental embedding/deletion helpers.
4. Chat UI (`src/components/Chat/*.svelte`) reads from the `chatHistory` store, dispatches user prompts, and renders assistant responses streamed via `SmartSecondBrain.runPapa()` which yields tokens from Papa’s RAG runner.
5. Settings UI (`src/components/Settings/*.svelte`) edits the `data` store, hitting helper controllers to verify provider connectivity (Ollama models, OpenAI key). `views/Settings.ts` exposes the tab inside Obsidian settings.

## Commands, settings, and views
- Commands registered in `main.ts`: `open-chat`, `pull-model`, `remove-model`; each spawns the respective view or modal. No ingestion, tagging, linking, or synthesis commands yet.
- Settings (see `PluginData` in `main.ts`): toggles for chat layout, RAG usage, assistant language, incognito (Ollama vs OpenAI), per-provider model choices, similarity threshold (`k`) and folder exclusions, quick settings UI, onboarding + autostart flags. There is no notion of embeddings provider abstraction or ingestion controls.
- Views defined under `src/views`: chat view (main UI embedded in sidebar or main pane), onboarding wizard, settings.

## Vector store, chunking, retrieval
- All retrieval/indexing logic lives inside the external `papa-ts` dependency. The plugin simply streams Obsidian documents into Papa and saves returned `.bin` snapshots; no local schema/types exist in this repo.
- Chunking strategy, embeddings provider implementation, and reranking live in `papa-ts` and are opaque here; we only pass boolean flags (`isUsingRag`) and thresholds stored in settings. There is no way to filter by metadata, source type, or tags today.

## UI modules of note
- `components/Chat/Chat.svelte` – wraps history view, streaming output, clipboard actions.
- `components/Chat/Input.svelte` – user prompt entry, handles editing/resubmission.
- `components/Chat/QuickSettingsDrawer.svelte` – quick toggles for RAG, languages, similarity thresholds, writes into the Svelte store and calls `SmartSecondBrain.setSimilarityThreshold`.
- `components/Settings/Settings.svelte` – multi-step settings UI controlling provider credentials, folder exclusions, incognito mode, verbose logging, etc.
- `components/Onboarding/*.svelte` – guides user through verifying Ollama, pulling models, and running quick smoke checks.
- `components/Modal/*` – generic modals for pulling/removing Ollama models, with streaming progress display in `PullModal`.

## Debt hotspots & extension gaps
- **Monolithic `SmartSecondBrain`** couples job orchestration, Papa lifecycle, and Obsidian adapters. No DI or abstraction for embeddings/vector index providers.
- **No incremental hashing/caching** beyond Papa’s internal behaviour. We call `embedDocuments` every time; no local hashing metadata stored alongside chunks for diffing.
- **Missing ingestion/autotag/autolink/synthesis** – no modules or folder structure exist for these features. Non-note sources cannot be added today.
- **Settings sprawl** – `PluginData` is a single object; toggles like auto-tag/autolink do not exist and there’s no feature flag scaffolding for agents.
- **Observability & cancellation** – progress bars rely on Papa callbacks only; there’s no job queue, background worker, or cancellation tokens.
- **Testing** – there is zero automated testing or mocking for the Obsidian API. CI workflows currently only run release packaging; no lint/typecheck/test commands exist.
- **Type safety** – `tsconfig` inherits from `@tsconfig/svelte` but does not enable `strict`; Svelte components rely on implicit `any`. Controller APIs return `any` JSON blobs without validation.
- **Secret handling** – OpenAI keys stored in plain text within plugin data; no secure storage integration or redaction in logs.

## Notable files for future work
- `src/SmartSecondBrain.ts` – future home for index job scheduling, provider abstractions, and ingestion hooks.
- `src/controller/Ollama.ts` & `src/controller/OpenAI.ts` – seeds for provider adapters; need to be expanded into `core/embeddings` and `llm/clients`.
- `src/components/Settings/models.ts` – location for provider configuration metadata (context window, etc.) that will need extension for LM Studio and custom endpoints.
- `src/components/Modal/PullModal.ts` – example of long-running job UI that can inspire ingestion progress UIs.
- `src/store.ts` – current global state; will need new stores for indexing job queue, ingestion runs, and auto-tag/autolink dry-run previews.

## External dependencies
- `papa-ts@0.5.6` – backend orchestrating RAG/Orama vector store (critical path, but opaque).
- Obsidian API (`obsidian` typings) – plugin runtime.
- `svelte`, `svelte-i18n` – UI stack.
- `monkey-around` – used to inject behaviour into Obsidian views (see `main.ts`).
- Tooling: `vite`, `tailwindcss`, `biome`. No Vitest/Playwright yet (to be added).

These notes should serve as the baseline architecture map before executing the AGENTS.md modernization plan.
