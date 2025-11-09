# Blockers

## 1. Replacing papa-ts runtime
- **Details**: Implementing the new `EmbeddingsProvider` adapters and `OramaIndex` gives us building blocks, but replacing every `papa-ts` usage in `SmartSecondBrain`, chat controllers, and settings requires rewriting the full RAG + chat runtime (retrieval, prompts, streaming, LangChain equivalents). That scope touches most of the plugin and needs a dedicated design for prompt templates, LLM client abstractions, multi-provider routing, and backwards compatibility for existing chats/settings.
- **Impact**: Without a new retrieval + generation pipeline, wiring the incremental indexer into the current UI would break the chat experience entirely, so we cannot safely remove the papa-ts dependency yet.
- **Proposal**:
  1. Finalize the target LLM client abstraction (OpenAI/Ollama/LM Studio) and prompt library so we can replace `SmartSecondBrain.runPapa`.
  2. Introduce a feature flag to dogfood the new pipeline while keeping papa-ts as the fallback until feature parity is achieved.
  3. Plan incremental migrations (indexing → retrieval → chat run loop) with regression tests before flipping defaults.
