import { App, Notice, TFile, normalizePath } from 'obsidian';
import { Papa, obsidianDocumentLoader, type GenModel } from 'papa-ts';
import { get } from 'svelte/store';
import { wildTest } from './components/Settings/FuzzyModal';
import { isOllamaRunning, getOllamaModels } from './controller/Ollama';
import { isAPIKeyValid } from './controller/OpenAI';
import Log, { LogLvl } from './logging';
import {
    data,
    papaState,
    errorState,
    papaIndexingProgress,
    chatHistory,
    serializeChatHistory,
    runState,
    runContent,
    papaIndexingTimeLeft,
} from './store';
import { _ } from 'svelte-i18n';
import type { IndexedDocument } from './core/indexing/types';
import { IncrementalIndexer } from './core/indexing/incrementalIndexer';
import { OramaIndex } from './core/index/OramaIndex';
import { OpenAIEmbeddingsProvider } from './core/embeddings/providers/OpenAIEmbeddingsProvider';
import { OllamaEmbeddingsProvider } from './core/embeddings/providers/OllamaEmbeddingsProvider';
import { LMStudioEmbeddingsProvider } from './core/embeddings/providers/LMStudioEmbeddingsProvider';
import type { EmbeddingsProvider } from './core/embeddings/EmbeddingsProvider';
import { Retriever } from './core/retrieval/retriever';
import { NewRuntime } from './runtime/chat/NewRuntime';
import type { LLMClient } from './llm/clients/LLMClient';
import { OpenAIClient } from './llm/clients/OpenAIClient';
import { OllamaClient } from './llm/clients/OllamaClient';
import { LMStudioClient } from './llm/clients/LMStudioClient';
import { promises as fs } from 'fs';

export interface BetaRuntimeIndexInfo {
    lastPersistedAt?: number;
    modelId?: string;
    hydratedFromDisk?: boolean;
    lastStatus?: string;
}

export default class SmartSecondBrain {
    private papa: Papa;
    private app: App;
    private needsToSaveVectorStoreData = false;
    private pluginDir: string;
    private betaIndex?: OramaIndex;
    private betaIndexer?: IncrementalIndexer;
    private betaEmbeddings?: EmbeddingsProvider;
    private betaRetriever?: Retriever;
    private betaRuntime?: NewRuntime;
    private betaLLM?: LLMClient;
    private betaAbortController?: AbortController;
    private betaIndexReady = false;
    private isBuildingBetaIndex = false;
    private readonly betaSchemaVersion = '1';

    constructor(app: App, pluginDir: string) {
        this.app = app;
        this.pluginDir = pluginDir;
    }

    async init() {
        const d = get(data);
        const t = get(_);
        if (get(papaState) === 'running') return new Notice(t('notice.still_running'), 4000);
        else if (get(papaState) === 'indexing' || get(papaState) === 'loading') {
            return new Notice(t('notice.still_indexing'), 4000);
        } else if (d.isIncognitoMode && !(await isOllamaRunning())) {
            papaState.set('error');
            errorState.set('ollama-not-running');
            return new Notice(t('notice.ollama_not_running'), 4000);
        } else if (d.isIncognitoMode) {
            const models = await getOllamaModels();
            if (!models.includes(d.ollamaGenModel.model)) {
                papaState.set('error');
                errorState.set('ollama-gen-model-not-installed');
                return new Notice(t('notice.ollama_gen_model'), 4000);
            }
            if (!models.includes(d.ollamaEmbedModel.model)) {
                papaState.set('error');
                errorState.set('ollama-embed-model-not-installed');
                return new Notice(t('notice.ollama_embed_model'), 4000);
            }
        } else if (!d.isIncognitoMode && !(await isAPIKeyValid(d.openAIGenModel.openAIApiKey))) {
            papaState.set('error');
            return new Notice(t('notice.openai_key'), 4000);
        }
        if (get(papaState) !== 'indexing-pause') {
            papaState.set('loading');
            Log.info(
                'Initializing second brain',
                '\nGen Model: ',
                d.isIncognitoMode ? d.ollamaGenModel : d.openAIGenModel,
                '\nEmbed Model: ',
                d.isIncognitoMode ? d.ollamaEmbedModel : d.openAIEmbedModel
            );
            try {
                this.papa = new Papa();
                await this.papa.init({
                    genModel: d.isIncognitoMode ? d.ollamaGenModel : d.openAIGenModel,
                    embedModel: d.isIncognitoMode ? d.ollamaEmbedModel : d.openAIEmbedModel,
                    langsmithApiKey: d.debugginLangchainKey || undefined,
                    logLvl: d.isVerbose ? LogLvl.DEBUG : LogLvl.DISABLED,
                });
            } catch (e) {
                Log.error(e);
                papaState.set('error');
                return new Notice(t('notice.failed', { values: { error: e } }), 4000);
            }
            // check if vector store data exists
            if (await this.app.vault.adapter.exists(this.getVectorStoreFile())) {
                const vectorStoreData = await this.app.vault.adapter.readBinary(this.getVectorStoreFile());
                await this.papa.load(vectorStoreData);
            }
        }
        if (get(data).newRuntimeEnabled) {
            try {
                await this.ensureNewRuntimeReady();
            } catch (error) {
                Log.error('Failed to prepare beta runtime', error);
            }
        }
        const mdFiles = this.app.vault.getMarkdownFiles();
        const docs = await obsidianDocumentLoader(
            this.app,
            mdFiles.filter((mdFile: TFile) => {
                for (const exclude of d.excludeFF) if (wildTest(exclude, mdFile.path)) return false;
                return true;
            })
        );
        papaState.set('indexing');
        let needsSave = false;
        try {
            let lastTime = Date.now();
            const timePerDoc = [];

            let lastTotalDocs = 0;
            for await (const result of this.papa.embedDocuments(docs)) {
                needsSave = (!this.needsToSaveVectorStoreData && result.numAdded > 0) || result.numDeleted > 0;
                const progress = ((result.numAdded + result.numSkipped) / docs.length) * 100;
                papaIndexingProgress.set(Math.max(progress, get(papaIndexingProgress)));
                const currentTime = Date.now();
                timePerDoc.push(currentTime - lastTime);
                const numberOfDocumentsRemaining = docs.length * (1 - get(papaIndexingProgress) / 100);
                const averageTimePerDocumentInSeconds =
                    timePerDoc.reduce((a, b) => a + b, 0) / timePerDoc.length / (result.numAdded + result.numSkipped - lastTotalDocs) / 1000;
                lastTotalDocs = result.numAdded + result.numSkipped;
                if (timePerDoc.length > 5) {
                    timePerDoc.shift();
                    papaIndexingTimeLeft.set(Math.ceil(averageTimePerDocumentInSeconds * numberOfDocumentsRemaining));
                }
                lastTime = currentTime;
                if (get(papaState) === 'indexing-pause') break;
            }
        } catch (e) {
            Log.error(e);
            papaState.set('error');
            errorState.set('failed-indexing');
            new Notice(t('notice.failed_indexing'), 4000);
        }

        this.needsToSaveVectorStoreData = needsSave;
        this.saveVectorStoreData();
        if (get(papaIndexingProgress) === 100) {
            new Notice(t('notice.done'), 2000);
            papaIndexingProgress.set(0);
            papaState.set('idle');
        }
    }

    async cancelIndexing() {
        // if (this.app.vault.adapter.exists(this.getVectorStoreFile())) await this.app.vault.adapter.remove(this.getVectorStoreFile());
        papaState.set('uninitialized');
        papaIndexingProgress.set(0);
    }

    canRunPapa() {
        const t = get(_);
        if (get(papaState) === 'running') return new Notice(t('notice.still_running'), 4000) && false;
        else if (get(papaState) === 'indexing' || get(papaState) === 'indexing-pause' || get(papaState) === 'loading')
            return new Notice(t('notice.still_indexing'), 4000) && false;
        else if (get(papaState) === 'error') return new Notice(t('notice.error'), 4000) && false;
        else if (get(papaState) !== 'idle') return new Notice(t('notice.not_initialized'), 4000) && false;
        return true;
    }

    async runPapa() {
        if (get(data).newRuntimeEnabled) {
            await this.runNewRuntime();
            return;
        }
        papaState.set('running');
        try {
            const cH = get(chatHistory);
            const userQuery = cH[cH.length - 1].content;
            const responseStream = this.papa.run({
                isRAG: get(data).isUsingRag,
                userQuery,
                chatHistory: serializeChatHistory(cH.slice(0, cH.length - 1)),
                lang: get(data).assistantLanguage,
            });
            for await (const response of responseStream) {
                runState.set(response.status);
                runContent.set(response.content);
            }
        } catch (error) {
            const errorMsg = get(_)('notice.run_failed', { values: { error } });
            runContent.set(errorMsg);
            new Notice(errorMsg, 4000);
        }
        papaState.set('idle');
    }

    private async runNewRuntime() {
        papaState.set('running');
        runState.set('retrieving');
        runContent.set('');
        try {
            await this.ensureNewRuntimeReady();
            if (!this.betaRuntime) throw new Error('Beta runtime is not initialized.');
            const cH = get(chatHistory);
            const userQuery = cH[cH.length - 1]?.content ?? '';
            const controller = new AbortController();
            this.betaAbortController = controller;
            const runtimeOptions = this.getRuntimeOptions(controller);
            let buffer = '';
            for await (const event of this.betaRuntime.run(userQuery, runtimeOptions)) {
                if (event.type === 'status') {
                    runState.set(event.status === 'retrieving' ? 'retrieving' : 'generating');
                    if (event.status === 'retrieving') runContent.set('0');
                } else if (event.type === 'token') {
                    if (buffer === '') runState.set('generating');
                    buffer += event.token;
                    runContent.set(buffer);
                } else if (event.type === 'complete') {
                    runState.set('stopped');
                    buffer = event.content;
                    runContent.set(buffer);
                }
            }
        } catch (error) {
            const errorMsg = get(_)('notice.run_failed', { values: { error } });
            runState.set('stopped');
            runContent.set(errorMsg);
            new Notice(errorMsg, 4000);
        } finally {
            this.betaAbortController = undefined;
            papaState.set('idle');
        }
    }

    private getRuntimeOptions(controller: AbortController) {
        const d = get(data);
        const provider = d.newRuntimeProvider;
        const language = d.assistantLanguage;
        const model =
            provider === 'openai'
                ? d.newRuntimeOpenAI.model
                : provider === 'ollama'
                  ? d.newRuntimeOllama.model
                  : d.newRuntimeLMStudio.model;
        const temperature =
            provider === 'openai'
                ? d.newRuntimeOpenAI.temperature
                : provider === 'ollama'
                  ? d.newRuntimeOllama.temperature
                  : d.newRuntimeLMStudio.temperature;
        return {
            mode: 'qa',
            k: d.openAIEmbedModel.k ?? 5,
            signal: controller.signal,
            language,
            model,
            temperature,
        } as const;
    }

    private async ensureNewRuntimeReady() {
        if (!get(data).newRuntimeEnabled) return;
        const paths = this.getBetaPaths();
        if (!this.betaIndex) this.betaIndex = new OramaIndex({ name: 's2b-runtime', storagePath: paths.indexFile });
        else this.betaIndex.setStoragePath(paths.indexFile);
        if (!this.betaEmbeddings || !this.betaIndexer) {
            this.betaEmbeddings = this.createEmbeddingsProvider();
            this.betaIndexer = new IncrementalIndexer(this.betaEmbeddings, this.betaIndex, {
                persistence: {
                    metaPath: paths.metaFile,
                    schemaVersion: this.betaSchemaVersion,
                    modelId: this.getEmbeddingSignature(),
                },
            });
        }
        if (!this.betaRetriever) this.betaRetriever = new Retriever(this.betaEmbeddings, this.betaIndex);
        if (!this.betaLLM) this.betaLLM = this.createLLMClient();
        if (!this.betaRuntime && this.betaRetriever && this.betaLLM) {
            this.betaRuntime = new NewRuntime(this.betaRetriever, this.betaLLM);
        }
        if (!this.betaIndexReady && get(data).betaPersistIndex) {
            this.betaIndexReady = await this.loadBetaIndexFromDisk();
        }
        if (!this.betaIndexReady && !this.isBuildingBetaIndex) {
            await this.buildBetaIndex();
        }
    }

    private createEmbeddingsProvider(): EmbeddingsProvider {
        const d = get(data);
        switch (d.newRuntimeProvider) {
            case 'openai':
                if (!d.newRuntimeOpenAI.apiKey) throw new Error('OpenAI API key missing for beta runtime.');
                return new OpenAIEmbeddingsProvider({
                    apiKey: d.newRuntimeOpenAI.apiKey,
                    baseUrl: d.newRuntimeOpenAI.baseUrl,
                });
            case 'ollama':
                return new OllamaEmbeddingsProvider({
                    baseUrl: d.newRuntimeOllama.baseUrl,
                    model: d.newRuntimeOllama.model,
                });
            case 'lmstudio':
            default:
                return new LMStudioEmbeddingsProvider({
                    baseUrl: d.newRuntimeLMStudio.baseUrl,
                    model: d.newRuntimeLMStudio.model,
                });
        }
    }

    private createLLMClient(): LLMClient {
        const d = get(data);
        switch (d.newRuntimeProvider) {
            case 'openai':
                if (!d.newRuntimeOpenAI.apiKey) throw new Error('OpenAI API key missing for beta runtime.');
                return new OpenAIClient({
                    apiKey: d.newRuntimeOpenAI.apiKey,
                    baseUrl: d.newRuntimeOpenAI.baseUrl,
                });
            case 'ollama':
                return new OllamaClient({ baseUrl: d.newRuntimeOllama.baseUrl });
            case 'lmstudio':
            default:
                return new LMStudioClient({ baseUrl: d.newRuntimeLMStudio.baseUrl });
        }
    }

    private async buildBetaIndex(forceStatus = false) {
        if (!this.betaIndexer) return;
        this.isBuildingBetaIndex = true;
        try {
            const files = this.app.vault.getMarkdownFiles().filter((file) => {
                for (const exclude of get(data).excludeFF) if (wildTest(exclude, file.path)) return false;
                return file.extension === 'md';
            });
            let processed = 0;
            for (const file of files) {
                const doc = await this.toIndexedDocument(file);
                if (!doc) continue;
                await this.betaIndexer.indexDocument(doc);
                processed += 1;
                papaIndexingProgress.set(Math.round((processed / files.length) * 100));
            }
            this.betaIndexReady = true;
            if (get(data).betaPersistIndex) await this.persistBetaIndex('build');
            this.updateBetaRuntimeInfo({
                lastStatus: forceStatus ? 'Rebuilt index' : 'Indexed vault',
                modelId: this.betaIndexer.getModelId(),
            });
        } catch (error) {
            Log.error('Failed to build beta index', error);
            this.updateBetaRuntimeInfo({ lastStatus: 'Index build failed' });
        } finally {
            papaIndexingProgress.set(0);
            this.isBuildingBetaIndex = false;
        }
    }

    private async toIndexedDocument(file: TFile): Promise<IndexedDocument | null> {
        if (file.extension !== 'md') return null;
        const content = await this.app.vault.cachedRead(file);
        const cache = this.app.metadataCache.getFileCache(file);
        const tags = new Set<string>();
        cache?.tags?.forEach((tag) => tags.add(tag.tag.replace(/^#/, '')));
        const frontmatterTags = cache?.frontmatter?.tags;
        if (Array.isArray(frontmatterTags)) {
            frontmatterTags.forEach((tag) => {
                if (typeof tag === 'string') tags.add(tag.replace(/^#/, ''));
            });
        } else if (typeof frontmatterTags === 'string') {
            tags.add(frontmatterTags.replace(/^#/, ''));
        }
        return {
            docId: file.path,
            path: file.path,
            title: file.basename,
            content,
            tags: Array.from(tags),
            sourceType: 'note',
            updatedAt: file.stat.mtime,
        };
    }

    private async indexFileForNewRuntime(file: TFile) {
        if (!get(data).newRuntimeEnabled || !this.betaIndexer) return;
        const doc = await this.toIndexedDocument(file);
        if (!doc) return;
        await this.betaIndexer.indexDocument(doc);
        this.betaIndexReady = true;
        if (get(data).betaPersistIndex) await this.persistBetaIndex('file-change');
    }

    async createFilenameForChat() {
        let fileName = await this.papa.createTitleFromChatHistory(get(data).assistantLanguage, serializeChatHistory(get(chatHistory)));
        // File name cannot contain any of the following characters: \, /, :, *, ?, ", <, >, |, #
        fileName = fileName.replace(/[\\/:*?"<>|#]/g, '');
        return fileName;
    }

    getVectorStoreFile() {
        const d = get(data);
        return normalizePath(this.pluginDir + '/vectorstores/' + (d.isIncognitoMode ? d.ollamaEmbedModel.model : d.openAIEmbedModel.model) + '.bin');
    }

    async saveVectorStoreData() {
        if (this.needsToSaveVectorStoreData && this.papa) {
            Log.debug('Saving vector store data');
            this.needsToSaveVectorStoreData = false;
            // create vectorstores directory if it doesn't exist
            (await this.app.vault.adapter.exists(this.pluginDir + '/vectorstores')) || (await this.app.vault.adapter.mkdir(this.pluginDir + '/vectorstores'));
            await this.app.vault.adapter.writeBinary(this.getVectorStoreFile(), await this.papa.getData());
            Log.info('Saved vector store data');
        }
    }

    async onFileChange(file: TFile) {
        if (!this.papa) return;
        for (const exclude of get(data).excludeFF) if (wildTest(exclude, file.path)) return;
        const docs = await obsidianDocumentLoader(this.app, [file]);
        this.papa.embedDocuments(docs, 'byFile');
        this.needsToSaveVectorStoreData = true;
        await this.indexFileForNewRuntime(file);
    }
    async onFileDelete(file: TFile) {
        if (!this.papa) return;
        for (const exclude of get(data).excludeFF) if (wildTest(exclude, file.path)) return;
        const docs = await obsidianDocumentLoader(this.app, [file]);
        this.papa.deleteDocuments({ docs });
        this.needsToSaveVectorStoreData = true;
        if (get(data).newRuntimeEnabled) {
            await this.betaIndex?.delete({ docIds: [file.path] });
            if (get(data).betaPersistIndex) await this.persistBetaIndex('file-delete');
        }
    }
    async onFileRename(file: TFile, oldPath: string) {
        if (!this.papa) return;
        for (const exclude of get(data).excludeFF) if (wildTest(exclude, file.path)) return;
        await this.papa.deleteDocuments({ sources: [oldPath] });
        const docs = await obsidianDocumentLoader(this.app, [file]);
        this.papa.embedDocuments(docs, 'byFile');
        this.needsToSaveVectorStoreData = true;
        if (get(data).newRuntimeEnabled) {
            await this.betaIndex?.delete({ docIds: [oldPath] });
            await this.indexFileForNewRuntime(file);
        }
    }

    setSimilarityThreshold(value: number) {
        if (this.papa) this.papa.setSimilarityThreshold(value);
    }

    stopRun() {
        if (this.papa) this.papa.stopRun();
        papaState.set('idle');
    }

    setNumOfDocsToRetrieve(k: number) {
        if (this.papa) this.papa.setNumOfDocsToRetrieve(k);
    }

    setGenModel(genModel: GenModel) {
        if (this.papa) this.papa.setGenModel(genModel);
    }

    setTracer(langchainKey: string) {
        if (this.papa) this.papa.setTracer(langchainKey);
    }

    async rebuildBetaRuntimeIndex() {
        await this.deleteBetaPersistence();
        this.betaIndexReady = false;
        await this.buildBetaIndex(true);
        new Notice(get(_)(`notice.beta_rebuild_complete`), 4000);
    }

    async persistBetaRuntimeIndex() {
        try {
            await this.persistBetaIndex('manual', false);
            new Notice(get(_)(`notice.beta_persist_saved`), 3000);
        } catch (error) {
            new Notice(
                get(_)(`notice.beta_persist_failed`, { values: { error: error instanceof Error ? error.message : error } }),
                4000
            );
        }
    }

    private getBetaPaths() {
        const dir = normalizePath(this.pluginDir + '/beta-runtime');
        return {
            dir,
            indexFile: normalizePath(dir + '/orama.index.json'),
            metaFile: normalizePath(dir + '/jobs.meta.json'),
        };
    }

    private async loadBetaIndexFromDisk(): Promise<boolean> {
        if (!this.betaIndex || !this.betaIndexer) return false;
        const { indexFile, metaFile } = this.getBetaPaths();
        const [indexExists, metaExists] = await Promise.all([this.fileExists(indexFile), this.fileExists(metaFile)]);
        if (!indexExists || !metaExists) {
            this.updateBetaRuntimeInfo({ lastStatus: 'No persisted index found', hydratedFromDisk: false });
            return false;
        }
        const loadedIndex = await this.betaIndex.loadFromFile(indexFile);
        if (!loadedIndex) {
            this.updateBetaRuntimeInfo({ lastStatus: 'Failed to load index snapshot', hydratedFromDisk: false });
            return false;
        }
        const hydratedMeta = await this.betaIndexer.hydrateFromDisk();
        if (!hydratedMeta) {
            this.updateBetaRuntimeInfo({ lastStatus: 'Meta mismatch - rebuild required', hydratedFromDisk: false });
            return false;
        }
        this.updateBetaRuntimeInfo({
            hydratedFromDisk: true,
            lastStatus: 'Restored from disk',
            modelId: this.betaIndexer.getModelId(),
        });
        return true;
    }

    private getEmbeddingSignature() {
        const d = get(data);
        switch (d.newRuntimeProvider) {
            case 'ollama':
                return `ollama:${d.newRuntimeOllama.model}`;
            case 'lmstudio':
                return `lmstudio:${d.newRuntimeLMStudio.model}`;
            case 'openai':
            default:
                return `openai:${d.newRuntimeOpenAI.model}`;
        }
    }

    private updateBetaRuntimeInfo(update: Partial<BetaRuntimeIndexInfo>) {
        data.update((current) => {
            current.betaRuntimeIndexInfo = { ...(current.betaRuntimeIndexInfo ?? {}), ...update };
            return current;
        });
    }

    private async persistBetaIndex(reason: string, suppressErrors = true): Promise<boolean> {
        if (!get(data).betaPersistIndex) return false;
        if (!this.betaIndex || !this.betaIndexer) return false;
        try {
            await this.betaIndex.saveToFile();
            await this.betaIndexer.persistMeta();
            this.updateBetaRuntimeInfo({
                lastPersistedAt: Date.now(),
                modelId: this.betaIndexer.getModelId(),
                hydratedFromDisk: false,
                lastStatus: `Persisted (${reason})`,
            });
            return true;
        } catch (error) {
            Log.error('Failed to persist beta index', error);
            this.updateBetaRuntimeInfo({ lastStatus: 'Persist failed' });
            if (!suppressErrors) throw error;
            return false;
        }
    }

    private async deleteBetaPersistence() {
        const { indexFile, metaFile } = this.getBetaPaths();
        await Promise.all([
            fs.rm(indexFile, { force: true }).catch(() => null),
            fs.rm(metaFile, { force: true }).catch(() => null),
        ]);
    }

    private async fileExists(path: string) {
        try {
            await fs.access(path);
            return true;
        } catch (error) {
            return false;
        }
    }
}
