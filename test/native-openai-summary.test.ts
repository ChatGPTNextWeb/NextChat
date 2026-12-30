import { jest } from "@jest/globals";
import { waitFor } from "@testing-library/react";
import { ServiceProvider } from "../app/constant";
import { useAccessStore } from "../app/store/access";
import { useChatStore } from "../app/store/chat";
import { useAppConfig } from "../app/store/config";
import {
  isNativeOpenAIChatPath,
  isNativeOpenAIProxyBase,
} from "../app/utils/model";

const fetchMock = jest.mocked(window.fetch);
const nativeURL = "https://api.openai.com";
const compatibleURL = "https://gateway.example";

async function captureAutomaticTitle(baseURL: string, compressModel = "") {
  fetchMock.mockClear();
  fetchMock.mockResolvedValue({
    status: 200,
    json: async () => ({ choices: [{ message: { content: "A title" } }] }),
  } as Response);
  useAccessStore.setState({ openaiUrl: baseURL, useCustomConfig: true });
  const store = useChatStore.getState();
  const current = store.currentSession();
  const target = {
    ...current,
    mask: {
      ...current.mask,
      modelConfig: {
        ...current.mask.modelConfig,
        model: "gpt-4o-mini",
        providerName: ServiceProvider.OpenAI,
        compressModel,
        compressProviderName: ServiceProvider.OpenAI,
        sendMemory: false,
      },
    },
  };

  store.summarizeSession(true, target);
  const url = baseURL + "/v1/chat/completions";
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith(url, expect.anything());
  });
  const [, options] = fetchMock.mock.calls.find(
    ([address]) => address === url,
  )!;
  return JSON.parse(options!.body as string);
}

describe("automatic OpenAI title requests", () => {
  afterEach(() => {
    useAppConfig.setState({ customModels: "" });
  });

  test("migrates only the native implicit summary model with native Luna settings", async () => {
    const body = await captureAutomaticTitle(nativeURL);
    expect(body).toMatchObject({
      model: "gpt-6-luna",
      reasoning_effort: "none",
      max_completion_tokens: 4000,
      stream: false,
    });
    expect(body).not.toHaveProperty("max_tokens");
    expect(body).not.toHaveProperty("temperature");
    expect(body).not.toHaveProperty("top_p");
    expect(body).not.toHaveProperty("presence_penalty");
    expect(body).not.toHaveProperty("frequency_penalty");
  });

  test("keeps the existing request on a compatible endpoint", async () => {
    const body = await captureAutomaticTitle(compatibleURL);
    expect(body).toMatchObject({ model: "gpt-4o-mini", temperature: 0.5 });
    expect(body).not.toHaveProperty("reasoning_effort");
  });

  test("does not apply native payload rules to an explicit gateway model", async () => {
    const body = await captureAutomaticTitle(compatibleURL, "gpt-6-luna");
    expect(body).toMatchObject({ model: "gpt-6-luna", temperature: 0.5 });
    expect(body).not.toHaveProperty("reasoning_effort");
  });

  test("does not rewrite an explicitly configured native compression model", async () => {
    const body = await captureAutomaticTitle(nativeURL, "gpt-4o-mini");
    expect(body.model).toBe("gpt-4o-mini");
  });

  test("does not select Luna when it has been disabled in custom models", async () => {
    useAppConfig.setState({ customModels: "-gpt-6-luna" });
    const body = await captureAutomaticTitle(nativeURL);
    expect(body.model).toBe("gpt-4o-mini");
  });
});

describe("native OpenAI routing", () => {
  test("only advertises the native proxy for the actual upstream origin", () => {
    expect(isNativeOpenAIProxyBase(undefined)).toBe(true);
    expect(isNativeOpenAIProxyBase("api.openai.com/")).toBe(true);
    expect(isNativeOpenAIProxyBase("https://gateway.example")).toBe(false);
    expect(isNativeOpenAIProxyBase("https://api.openai.com/example")).toBe(
      false,
    );
  });

  test("requires server confirmation for the app proxy, and never matches Azure or a custom origin", () => {
    const proxy = "/api/openai/v1/chat/completions";
    expect(isNativeOpenAIChatPath(proxy, false)).toBe(false);
    expect(isNativeOpenAIChatPath(proxy, true)).toBe(true);
    expect(
      isNativeOpenAIChatPath(nativeURL + "/v1/chat/completions", false),
    ).toBe(true);
    expect(
      isNativeOpenAIChatPath(compatibleURL + "/v1/chat/completions", true),
    ).toBe(false);
    expect(
      isNativeOpenAIChatPath(
        "/api/azure/deployments/demo/chat/completions",
        true,
      ),
    ).toBe(false);
  });
});
