"use client";

import {
  ACCESS_CODE_PREFIX,
  ApiPath,
  DEFAULT_MODELS,
  PROTOFACE_BASE_URL,
  ServiceProvider,
} from "@/app/constant";
import { getClientConfig } from "@/app/config/client";
import { useAccessStore } from "@/app/store";
import { protofaceEndpoint } from "@/app/utils/protoface";
import { fetch } from "@/app/utils/stream";
import { LLMModel, SpeechOptions } from "../api";
import { ChatGPTApi, OpenAIListModelResponse } from "./openai";

export class ProtofaceApi extends ChatGPTApi {
  path(path: string): string {
    const access = useAccessStore.getState();
    const customUrl = access.useCustomConfig ? access.protofaceUrl : "";
    const baseUrl =
      customUrl ||
      (getClientConfig()?.isApp ? PROTOFACE_BASE_URL : ApiPath.Protoface);

    return protofaceEndpoint(baseUrl, path);
  }

  async models(): Promise<LLMModel[]> {
    const access = useAccessStore.getState();
    const url = this.path("v1/models");
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    const apiKey = access.protofaceApiKey.trim();
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    } else if (
      url.startsWith(`${ApiPath.Protoface}/`) &&
      access.needCode &&
      access.accessCode.trim()
    ) {
      headers.Authorization = `Bearer ${ACCESS_CODE_PREFIX}${access.accessCode.trim()}`;
    }
    const response = await fetch(url, {
      headers,
    });
    if (!response.ok) {
      throw new Error(`Failed to load Protoface models (${response.status})`);
    }
    const catalog = (await response.json()) as OpenAIListModelResponse;
    const models = (catalog.data ?? []).map((model, index) => ({
      name: model.id,
      available: true,
      sorted: 1000 + index,
      provider: {
        id: "protoface",
        providerName: ServiceProvider.Protoface,
        providerType: "protoface",
        sorted: 16,
      },
    }));
    return [
      ...DEFAULT_MODELS.filter(
        (model) => model.provider.id !== "protoface",
      ).map((model) => ({ ...model, provider: { ...model.provider } })),
      ...models,
    ];
  }

  async usage() {
    return { used: 0, total: 0 };
  }

  async speech(_options: SpeechOptions): Promise<ArrayBuffer> {
    throw new Error("Protoface speech synthesis is not supported.");
  }
}
