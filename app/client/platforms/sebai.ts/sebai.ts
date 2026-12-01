import { ApiPath, DEFAULT_API_HOST, ServiceProvider } from "@/app/constant";
import { useAccessStore } from "@/app/store/access";
import { LLMModel } from "@/app/client/model";
import { OpenAIApi } from "./openai";
import { isApp } from "@/app/utils";
import { ApiKeyManager } from "@/app/utils/api-key-manager";

export class SebAiApi extends OpenAIApi {
  constructor() {
    super(ServiceProvider.SebAI);
  }

  path(path: string): string {
    const accessStore = useAccessStore.getState();
    let apiKey = accessStore.sebaiApiKey;
    if (apiKey.length === 0 && isApp) {
      const apiKeyManager = ApiKeyManager.getInstance();
      apiKey = apiKeyManager.getApiKeyByProvider(ServiceProvider.SebAI);
    }
    let baseUrl = DEFAULT_API_HOST;
    if (!isApp && window.location.host === "nextchat.club") {
      baseUrl = DEFAULT_API_HOST;
    }
    const subPath = path.startsWith("/v1") ? path.slice(3) : path;
    let url = `${baseUrl}${ApiPath.SebAI}${subPath}`;
    if (isApp) {
      url = `${accessStore.sebaiUrl}${subPath}`;
    }
    return url;
  }

  get apiKey() {
    return useAccessStore.getState().sebaiApiKey;
  }

  // Seb AI authenticates with the X-API-Key header. The shared client also
  // sends an Authorization: Bearer header, which Seb AI ignores.
  get headers() {
    return { ...super.headers, "X-API-Key": this.apiKey };
  }

  async listModels(): Promise<LLMModel[]> {
    const apiKey = useAccessStore.getState().sebaiApiKey;
    const url = this.path("v1/models");
    const res = await fetch(url, {
      headers: {
        ...this.headers,
        Authorization: `Bearer ${apiKey}`,
        "X-API-Key": apiKey,
      },
    });
    const json = await res.json();
    if (json?.data && Array.isArray(json.data)) {
      return json.data.map((model: any) => ({
        name: model.id,
        available: true,
        provider: {
          id: "sebai",
          providerName: "SebAI",
          providerType: "sebai",
        },
      }));
    }
    return [];
  }
}
