export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
    role: ChatRole;
    content: string;
}

export interface ChatRequest {
    messages: ChatMessage[];
    model: string;
    temperature?: number;
    maxTokens?: number;
    signal?: AbortSignal;
}

export type ChatStreamChunk =
    | { type: 'token'; token: string }
    | {
          type: 'complete';
          content: string;
          raw?: unknown;
      };

export interface LLMClient {
    chat(request: ChatRequest): AsyncIterable<ChatStreamChunk>;
}

export const redactKey = (value?: string) => {
    if (!value) return '<redacted>';
    if (value.length <= 8) return `${value[0]}***${value[value.length - 1]}`;
    return `${value.slice(0, 4)}…${value.slice(-4)}`;
};

export const truncate = (value: string, max = 200) => (value.length > max ? `${value.slice(0, max)}…` : value);
