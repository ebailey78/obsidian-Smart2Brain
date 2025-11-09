import { App, TFile, normalizePath } from 'obsidian';
import { basename, extname } from 'path';
import { promises as fs } from 'fs';
import SmartSecondBrain from '../../../SmartSecondBrain';

export interface LocalTextIngestOptions {
    sourcePath: string;
    targetFolder?: string;
    noteTitle?: string;
}

const sanitizeForYaml = (value: string) => value.replace(/"/g, '\\"');

export class LocalTextIngestService {
    constructor(private readonly app: App, private readonly smartBrain?: SmartSecondBrain) {}

    async ingest(options: LocalTextIngestOptions): Promise<string> {
        const absoluteSource = options.sourcePath.trim();
        if (!absoluteSource.endsWith('.txt')) {
            throw new Error('Only .txt files are supported for this preview pipeline.');
        }
        const rawText = await fs.readFile(absoluteSource, 'utf8');
        const targetFolder = options.targetFolder?.trim() ?? 'Ingested';
        const noteTitle = this.buildTitle(options.noteTitle, absoluteSource);
        const vaultRelativeFolder = normalizePath(targetFolder);

        await this.ensureFolder(vaultRelativeFolder);

        let notePath = normalizePath(`${vaultRelativeFolder}/${noteTitle}.md`);
        if (await this.app.vault.adapter.exists(notePath)) {
            notePath = normalizePath(
                `${vaultRelativeFolder}/${noteTitle}-${new Date().getTime().toString().slice(-6)}.md`
            );
        }

        const frontmatter = [
            '---',
            `title: "${sanitizeForYaml(noteTitle)}"`,
            'sourceType: txt',
            `sourcePath: "${sanitizeForYaml(absoluteSource)}"`,
            `ingestedAt: "${new Date().toISOString()}"`,
            'tags: []',
            '---',
        ].join('\n');

        const noteBody = `${frontmatter}

# Summary
> TODO: Summarize this ingested source.

## Key Points
- Add highlights here.

## Original Content

${rawText.trim()}
`;

        await this.app.vault.adapter.write(notePath, noteBody);
        const file = this.app.vault.getAbstractFileByPath(notePath);
        if (file instanceof TFile && this.smartBrain) {
            await this.smartBrain.onFileChange(file);
        }
        return notePath;
    }

    private buildTitle(customTitle: string | undefined, sourcePath: string) {
        if (customTitle?.trim()) return customTitle.trim();
        const base = basename(sourcePath, extname(sourcePath));
        return base.replace(/[\\/:*?"<>|#]/g, ' ').trim() || 'ingested-note';
    }

    private async ensureFolder(folder: string) {
        if (!folder || folder === '.' || folder === './') return;
        const exists = await this.app.vault.adapter.exists(folder);
        if (!exists) {
            await this.app.vault.createFolder(folder);
        }
    }
}
