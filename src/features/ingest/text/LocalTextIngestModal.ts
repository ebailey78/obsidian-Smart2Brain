import { App, Modal, Notice, Setting } from 'obsidian';
import type { LocalTextIngestOptions } from './LocalTextIngestService';

type SubmitHandler = (options: LocalTextIngestOptions) => Promise<void>;

export class LocalTextIngestModal extends Modal {
    private sourcePath = '';
    private targetFolder = 'Ingested';
    private noteTitle = '';

    constructor(app: App, private readonly onSubmit: SubmitHandler) {
        super(app);
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl('h2', { text: 'Ingest local text (preview)' });
        new Setting(contentEl)
            .setName('Text file path')
            .setDesc('Absolute path to a .txt file on your machine.')
            .addText((text) =>
                text
                    .setPlaceholder('C:\\Users\\me\\Documents\\example.txt')
                    .onChange((value) => (this.sourcePath = value.trim()))
            );
        new Setting(contentEl)
            .setName('Target folder')
            .setDesc('Relative path inside the vault. Defaults to "Ingested".')
            .addText((text) =>
                text.setPlaceholder('Ingested').setValue(this.targetFolder).onChange((value) => (this.targetFolder = value))
            );
        new Setting(contentEl)
            .setName('Note title')
            .setDesc('Optional title override for the generated note.')
            .addText((text) => text.onChange((value) => (this.noteTitle = value.trim())));
        new Setting(contentEl)
            .addButton((btn) =>
                btn
                    .setButtonText('Cancel')
                    .onClick(() => {
                        this.close();
                    })
            )
            .addButton((btn) =>
                btn
                    .setCta()
                    .setButtonText('Ingest')
                    .onClick(async () => {
                        await this.handleSubmit();
                    })
            );
    }

    private async handleSubmit() {
        if (!this.sourcePath) {
            new Notice('Please provide a valid text file path.');
            return;
        }
        try {
            await this.onSubmit({
                sourcePath: this.sourcePath,
                targetFolder: this.targetFolder,
                noteTitle: this.noteTitle,
            });
            this.close();
        } catch (error) {
            new Notice(`Failed to ingest file: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
}
