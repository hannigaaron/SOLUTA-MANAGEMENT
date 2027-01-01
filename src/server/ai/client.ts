import Anthropic from "@anthropic-ai/sdk";

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };

export type LlmMessage = { role: "user" | "assistant"; content: string | ContentBlock[] };
export type LlmTool = { name: string; description: string; input_schema: Record<string, unknown> };

export type LlmRequest = {
  model: string;
  system: string;
  messages: LlmMessage[];
  tools?: LlmTool[];
  forceTool?: string;
  maxTokens: number;
};
export type LlmResponse = {
  content: ContentBlock[];
  stopReason: string | null;
  usage: { input: number; output: number };
};

export interface LlmClient {
  create(req: LlmRequest): Promise<LlmResponse>;
}

export const MODELS = {
  main: () => process.env.AI_MODEL || "claude-sonnet-5-5",
  fast: () => process.env.AI_MODEL_FAST || "claude-haiku-5-5",
};

const NO_FORCED_TOOL = new Set<string>();

class AnthropicClient implements LlmClient {
  private client: Anthropic;
  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey, maxRetries: 2, timeout: 60_000 });
  }
  async create(req: LlmRequest): Promise<LlmResponse> {
    // Manche Modelle (z. B. Sonnet 5.5) lehnen tool_choice "tool" ab. Dann nutzen wir "auto"
    // mit einer Anweisung im Systemprompt und merken uns das pro Modell.
    const canForce = !!req.forceTool && !NO_FORCED_TOOL.has(req.model);
    const call = (force: boolean) =>
      this.client.messages.create({
        model: req.model,
        max_tokens: req.maxTokens,
        system: req.forceTool && !force ? `${req.system}\n\nRufe zwingend das Werkzeug "${req.forceTool}" auf. Antworte nicht mit Text.` : req.system,
        messages: req.messages as Anthropic.MessageParam[],
        ...(req.tools?.length ? { tools: req.tools as Anthropic.Tool[] } : {}),
        ...(force && req.forceTool ? { tool_choice: { type: "tool" as const, name: req.forceTool } } : {}),
      });
    let res;
    try {
      res = await call(canForce);
    } catch (e) {
      const err = e as { status?: number; message?: string };
      if (canForce && err.status === 400 && /tool_choice/.test(err.message ?? "")) {
        NO_FORCED_TOOL.add(req.model);
        res = await call(false);
      } else throw e;
    }
    const content: ContentBlock[] = [];
    for (const b of res.content) {
      if (b.type === "text") content.push({ type: "text", text: b.text });
      else if (b.type === "tool_use") content.push({ type: "tool_use", id: b.id, name: b.name, input: b.input as Record<string, unknown> });
    }
    return { content, stopReason: res.stop_reason, usage: { input: res.usage.input_tokens, output: res.usage.output_tokens } };
  }
}

let override: LlmClient | null = null;
/** Nur für Tests. */
export function setLlmClientForTests(c: LlmClient | null) {
  override = c;
}

export function aiConfigured(): boolean {
  return override !== null || !!process.env.ANTHROPIC_API_KEY;
}

export function getLlm(): LlmClient | null {
  if (override) return override;
  const key = process.env.ANTHROPIC_API_KEY;
  return key ? new AnthropicClient(key) : null;
}
