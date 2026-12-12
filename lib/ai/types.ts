export interface ChatContentPartText {
  type: "text";
  text: string;
}

export interface ChatContentPartImage {
  type: "image_url";
  image_url: { url: string };
}

export type ChatContentPart = ChatContentPartText | ChatContentPartImage;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | ChatContentPart[];
}

export interface ChatCompletionRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  response_format?: { type: "json_object" };
}

export interface ChatCompletionUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
}

export interface ChatCompletionResponse {
  model?: string;
  usage?: ChatCompletionUsage;
  choices: Array<{
    message: {
      content: string | null | Array<{ type?: string; text?: string }>;
    };
  }>;
}

export interface ChatClient {
  chat: {
    completions: {
      create(body: ChatCompletionRequest): Promise<ChatCompletionResponse>;
    };
  };
}

export interface TranscriptionClient {
  transcribe(file: File, model: string): Promise<string>;
}
