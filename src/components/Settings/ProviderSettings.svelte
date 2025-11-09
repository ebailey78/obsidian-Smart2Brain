<script lang="ts">
    import { Notice } from 'obsidian';
    import { t } from 'svelte-i18n';
    import SettingContainer from './SettingContainer.svelte';
    import TextComponent from '../base/Text.svelte';
    import { data, plugin } from '../../store';
    import { get } from 'svelte/store';

    let isValidating = false;

    const providerOptions: Array<{ value: 'openai' | 'ollama' | 'lmstudio'; label: string }> = [
        { value: 'openai', label: 'OpenAI' },
        { value: 'ollama', label: 'Ollama' },
        { value: 'lmstudio', label: 'LM Studio' },
    ];

    const persist = () => {
        const instance = get(plugin);
        instance?.saveSettings();
    };

    async function validateProvider() {
        isValidating = true;
        try {
            const provider = $data.newRuntimeProvider;
            if (provider === 'openai') await validateOpenAI();
            else if (provider === 'ollama') await validateOllama();
            else await validateLMStudio();
            new Notice(get(t)('settings.beta_provider_valid'));
        } catch (error) {
            new Notice(
                get(t)('settings.beta_provider_invalid', {
                    values: { error: error instanceof Error ? error.message : error },
                })
            );
        } finally {
            isValidating = false;
        }
    }

    async function validateOpenAI() {
        const cfg = $data.newRuntimeOpenAI;
        const response = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/models`, {
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${cfg.apiKey}`,
            },
        });
        if (!response.ok) throw new Error(await response.text());
    }

    async function validateLMStudio() {
        const cfg = $data.newRuntimeLMStudio;
        const response = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/models`, {
            headers: {
                'Content-Type': 'application/json',
            },
        });
        if (!response.ok) throw new Error(await response.text());
    }

    async function validateOllama() {
        const cfg = $data.newRuntimeOllama;
        const response = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/api/tags`);
        if (!response.ok) throw new Error(await response.text());
    }
</script>

<SettingContainer name={$t('settings.beta_provider')}>
    <select
        class="dropdown"
        bind:value={$data.newRuntimeProvider}
        on:change={() => {
            persist();
        }}
    >
        {#each providerOptions as option}
            <option value={option.value}>{option.label}</option>
        {/each}
    </select>
</SettingContainer>

{#if $data.newRuntimeProvider === 'openai'}
    <SettingContainer name="Base URL">
        <TextComponent
            value={$data.newRuntimeOpenAI.baseUrl}
            changeFunc={(value) => {
                $data.newRuntimeOpenAI.baseUrl = value;
                persist();
            }}
        />
    </SettingContainer>
    <SettingContainer name="API Key">
        <TextComponent
            value={$data.newRuntimeOpenAI.apiKey}
            changeFunc={(value) => {
                $data.newRuntimeOpenAI.apiKey = value;
                persist();
            }}
        />
    </SettingContainer>
    <SettingContainer name="Model">
        <TextComponent
            value={$data.newRuntimeOpenAI.model}
            changeFunc={(value) => {
                $data.newRuntimeOpenAI.model = value;
                persist();
            }}
        />
    </SettingContainer>
{/if}

{#if $data.newRuntimeProvider === 'ollama'}
    <SettingContainer name="Base URL">
        <TextComponent
            value={$data.newRuntimeOllama.baseUrl}
            changeFunc={(value) => {
                $data.newRuntimeOllama.baseUrl = value;
                persist();
            }}
        />
    </SettingContainer>
    <SettingContainer name="Model">
        <TextComponent
            value={$data.newRuntimeOllama.model}
            changeFunc={(value) => {
                $data.newRuntimeOllama.model = value;
                persist();
            }}
        />
    </SettingContainer>
{/if}

{#if $data.newRuntimeProvider === 'lmstudio'}
    <SettingContainer name="Base URL">
        <TextComponent
            value={$data.newRuntimeLMStudio.baseUrl}
            changeFunc={(value) => {
                $data.newRuntimeLMStudio.baseUrl = value;
                persist();
            }}
        />
    </SettingContainer>
    <SettingContainer name="Model">
        <TextComponent
            value={$data.newRuntimeLMStudio.model}
            changeFunc={(value) => {
                $data.newRuntimeLMStudio.model = value;
                persist();
            }}
        />
    </SettingContainer>
{/if}

<SettingContainer name={$t('settings.beta_validate')}>
    <button class="mod-cta" on:click={validateProvider} disabled={isValidating}>
        {isValidating ? $t('settings.beta_validating') : $t('settings.beta_validate')}
    </button>
</SettingContainer>
