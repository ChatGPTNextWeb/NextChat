import { ACCESS_CODE_PREFIX, ApiPath } from "../../constant";
import { BEDROCK_PROVIDER } from "../../bedrock";
import { getClientConfig } from "../../config/client";
import { useAccessStore, useAppConfig, usePluginStore } from "../../store";
import { preProcessImageContent } from "../../utils/chat";
import { fetch } from "../../utils/stream";
import type { ChatOptions, LLMApi, LLMModel, LLMUsage } from "../api";
import { readBedrockTurn } from "./bedrock-turn";

function endpoint(server: string) {
  if (getClientConfig()?.buildMode !== "export") return ApiPath.Bedrock;
  if (!server) throw new Error("Configure a NextChat server for Bedrock");
  const url = new URL(server);
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
  ) {
    throw new Error("Use HTTPS or localhost for the NextChat server");
  }
  return url.origin + ApiPath.Bedrock;
}

async function post(body: object, signal?: AbortSignal) {
  const access = useAccessStore.getState();
  const key =
    access.useCustomConfig && !access.hideUserApiKey
      ? access.bedrockApiKey.trim()
      : "";
  const credential =
    key || (access.accessCode ? ACCESS_CODE_PREFIX + access.accessCode : "");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (credential) headers.Authorization = "Bearer " + credential;
  const response = await fetch(endpoint(access.bedrockServer), {
    method: "POST",
    headers,
    signal,
    redirect: "error",
    body: JSON.stringify({
      ...body,
      ...(access.useCustomConfig &&
        access.bedrockRegion && { region: access.bedrockRegion.trim() }),
    }),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(
      detail?.error?.message ??
        "NextChat Bedrock request failed (HTTP " + response.status + ")",
    );
  }
  return response;
}

export async function discoverBedrockModels(
  service: "runtime" | "mantle",
): Promise<{ models: LLMModel[]; warning?: string }> {
  const response = await post({ action: "models", service });
  const { models, warning } = await response.json();
  return {
    warning,
    models: models.map((name: string, sorted: number) => ({
      name,
      available: true,
      sorted,
      provider: BEDROCK_PROVIDER,
    })),
  };
}

type Tool = (
  args: Record<string, unknown>,
) => Promise<{ data?: unknown; statusText?: string; status: number }>;

export class BedrockApi implements LLMApi {
  async chat(options: ChatOptions) {
    const controller = new AbortController();
    options.onController?.(controller);
    const config = options.config;
    const stream = !!options.config.stream;
    try {
      const [tools, functions] = (
        options.pluginIds?.length
          ? usePluginStore.getState().getAsTools(options.pluginIds)
          : [[], {}]
      ) as [{ function: { name: string } }[], Record<string, Tool>];
      const offered = new Set(tools.map((tool) => tool.function.name));
      // Leave provider defaults alone on models with restricted sampling.
      const sampling =
        config.temperature !== 0.5 ||
        config.top_p !== 1 ||
        !config.model.includes("openai.gpt-");
      const claude = config.model.includes("anthropic.claude");
      const messages: object[] = await Promise.all(
        options.messages.map(async ({ role, content }) => ({
          role,
          content: await preProcessImageContent(content),
        })),
      );
      let answer = "";
      for (let round = 0; round <= 8; round++) {
        const response = await post(
          {
            model: options.config.model,
            messages,
            max_tokens: config.max_tokens,
            ...(sampling && {
              temperature:
                claude &&
                config.temperature === 0.5 &&
                config.top_p != null &&
                config.top_p !== 1
                  ? undefined
                  : config.temperature,
              top_p: claude && config.top_p === 1 ? undefined : config.top_p,
            }),
            stream,
            ...(tools.length && round < 8 ? { tools } : {}),
          },
          controller.signal,
        );
        const turn = await readBedrockTurn(response, stream, (delta) => {
          answer += delta;
          if (stream) options.onUpdate?.(answer, delta);
        });
        if (!turn.calls.length) {
          options.onFinish(answer, response);
          return;
        }
        if (round === 8) throw new Error("Bedrock tool round limit reached");
        for (const {
          function: { name },
        } of turn.calls) {
          if (!offered.has(name) || !Object.hasOwn(functions, name))
            throw new Error("Unknown Bedrock tool");
        }
        messages.push({
          role: "assistant",
          content: turn.content,
          tool_calls: turn.calls,
          bedrock_replay: turn.replay,
        });
        for (const tool of turn.calls) {
          if (controller.signal.aborted) throw new Error("Request aborted");
          const name = tool.function.name;
          options.onBeforeTool?.(tool);
          let content: string;
          try {
            const result = await functions[name](
              JSON.parse(tool.function.arguments),
            );
            const value = result.data ?? result.statusText ?? "";
            content = typeof value === "string" ? value : JSON.stringify(value);
            if (result.status >= 300) throw new Error(content);
            options.onAfterTool?.({ ...tool, content, isError: false });
          } catch (error) {
            content = String(error);
            options.onAfterTool?.({
              ...tool,
              isError: true,
              errorMsg: content,
            });
          }
          messages.push({ role: "tool", tool_call_id: tool.id, content });
        }
      }
    } catch (cause) {
      options.onError?.(
        cause instanceof Error ? cause : new Error(String(cause)),
      );
    }
  }

  // The settings panel refreshes each catalog on demand. Keep the other
  // providers when Home calls mergeModels during application startup.
  async models() {
    return useAppConfig.getState().models.filter((model) => model.available);
  }
  async speech(): Promise<ArrayBuffer> {
    throw new Error("Choose a speech provider");
  }
  async usage(): Promise<LLMUsage> {
    throw new Error("Check usage in the AWS console");
  }
}
