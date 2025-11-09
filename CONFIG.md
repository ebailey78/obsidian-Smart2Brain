# Configuration Guide

## Feature Flags
- **New Retrieval + Chat Runtime (beta)** (`Settings → Advanced`): when enabled, chat requests flow through the Orama-based RAG stack instead of the legacy papa-ts pipeline. Toggle requires a re-initialisation (`Reinitialize Smart Second Brain`) so the vault can be indexed.

## Provider Settings
- Located under the beta runtime toggle. Choose between **OpenAI**, **Ollama**, or **LM Studio**.
- **OpenAI**
  - `Base URL`: defaults to `https://api.openai.com/v1`.
  - `API Key`: required for embeddings + chat. Stored in Obsidian’s plugin data (consider using a separate key).
  - `Model`: e.g. `gpt-4o-mini`.
- **Ollama**
  - `Base URL`: default `http://localhost:11434`.
  - `Model`: any locally available chat model (e.g. `llama3`).
- **LM Studio**
  - `Base URL`: default `http://localhost:1234/v1` (LM Studio OpenAI server).
  - `Model`: the exposed model alias from LM Studio.

Use the **Validate provider** button after editing credentials or URLs to ensure connectivity before running the beta runtime.

## Indexing Behaviour
- The beta runtime builds an in-memory Orama index of markdown notes (respecting the global exclude list). The index refreshes on file change, delete, or rename events.
- Progress for the beta index temporarily reuses the global indexing progress indicator; it resets to `0%` once indexing completes.

## Persistence (beta runtime)
- Enable **Persist beta index** in the settings to write two files under `.obsidian/plugins/smart-second-brain/beta-runtime/`:
  - `orama.index.json` – serialized Orama vector store.
  - `jobs.meta.json` – incremental indexer metadata (per-doc chunk hashes).
- Persistence uses atomic temp files; disabling the toggle keeps everything in-memory and deletes the files on rebuild.
- Use the **Rebuild beta index** button if the diagnostics indicate a schema/model mismatch or corruption; this clears persisted files and re-indexes the vault.

## Runtime Options
- Retrieval depth (`k`) currently reuses the embedding model’s `k` from the primary settings (default `100`).
- Temperature per provider is configurable under its section (defaults to `0.2`).

## Storage
- Legacy papa-ts vector stores remain under `.obsidian/plugins/smart-second-brain/vectorstores`.
- The beta runtime presently keeps its Orama index in memory for the session; persistence to disk will be added in a future milestone.
