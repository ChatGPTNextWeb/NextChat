import { jest } from "@jest/globals";
import { TextDecoder, TextEncoder } from "node:util";
import { ReadableStream } from "node:stream/web";
import { getClientApi, getHeaders } from "../app/client/api";
import { ProtofaceApi } from "../app/client/platforms/protoface";
import { DEFAULT_MODELS, ServiceProvider } from "../app/constant";
import { useAccessStore, useAppConfig, useChatStore } from "../app/store";

const model = "deepseek/deepseek-v4.1-flash-1214";

describe("Protoface client", () => {
  beforeEach(() => {
    useAccessStore.setState({
      useCustomConfig: true,
      protofaceUrl: "https://llm.protoface.com/v1",
      protofaceApiKey: "protoface-test-key",
      openaiApiKey: "other-provider-key",
      azureApiKey: "other-azure-key",
      googleApiKey: "other-google-key",
      anthropicApiKey: "other-anthropic-key",
      accessCode: "",
      needCode: false,
    });
    useAppConfig.setState({
      models: DEFAULT_MODELS.map((model) => ({
        ...model,
        provider: { ...model.provider },
      })),
    });
    useChatStore.getState().currentSession().mask.modelConfig.providerName =
      ServiceProvider.Protoface;
  });

  test("selects the Protoface adapter and its credential", () => {
    expect(getClientApi(ServiceProvider.Protoface).llm).toBeInstanceOf(
      ProtofaceApi,
    );
    expect(getHeaders().Authorization).toBe("Bearer protoface-test-key");
  });

  test("discovers exact model IDs using the Protoface key even while another chat is active", async () => {
    useChatStore.getState().currentSession().mask.modelConfig.providerName =
      ServiceProvider.OpenAI;
    const mocked = jest.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: model }] }),
    } as Response);
    window.fetch = mocked;
    const models = await getClientApi(ServiceProvider.Protoface).llm.models();
    expect(mocked).toHaveBeenCalledWith(
      "https://llm.protoface.com/v1/models",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer protoface-test-key",
        }),
      }),
    );
    expect(models.find((entry) => entry.name === model)).toMatchObject({
      name: model,
      provider: { providerName: ServiceProvider.Protoface },
    });
  });

  test.each([
    [ServiceProvider.OpenAI, ""],
    [ServiceProvider.Azure, ""],
    [ServiceProvider.Google, ""],
    [ServiceProvider.Anthropic, ""],
    [ServiceProvider.OpenAI, "protoface-test-key"],
    [ServiceProvider.Azure, "protoface-test-key"],
    [ServiceProvider.Google, "protoface-test-key"],
    [ServiceProvider.Anthropic, "protoface-test-key"],
  ])(
    "isolates discovery credentials from an active %s chat with Protoface key %s",
    async (provider, key) => {
      useAccessStore.setState({ protofaceApiKey: key });
      useChatStore.getState().currentSession().mask.modelConfig.providerName =
        provider as ServiceProvider;
      const mocked = jest.fn<typeof fetch>().mockResolvedValue({
        ok: true,
        json: async () => ({ data: [{ id: model }] }),
      } as Response);
      window.fetch = mocked;
      await getClientApi(ServiceProvider.Protoface).llm.models();
      expect(mocked.mock.calls[0][1]?.headers).toEqual({
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(key ? { Authorization: "Bearer protoface-test-key" } : {}),
      });
    },
  );

  test.each(["", "protoface-test-key"])(
    "uses the hosted app access code only when a Protoface key is absent (%s)",
    async (key) => {
      useAccessStore.setState({
        useCustomConfig: false,
        protofaceApiKey: key,
        accessCode: "app-test-code",
        needCode: true,
      });
      useChatStore.getState().currentSession().mask.modelConfig.providerName =
        ServiceProvider.Google;
      const mocked = jest.fn<typeof fetch>().mockResolvedValue({
        ok: true,
        json: async () => ({ data: [{ id: model }] }),
      } as Response);
      window.fetch = mocked;
      await getClientApi(ServiceProvider.Protoface).llm.models();
      expect(mocked).toHaveBeenCalledWith("/api/protoface/v1/models", {
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: key
            ? "Bearer protoface-test-key"
            : "Bearer nk-app-test-code",
        },
      });
    },
  );

  test("does not send an app access code to a direct Protoface endpoint", async () => {
    useAccessStore.setState({
      protofaceApiKey: "",
      accessCode: "app-test-code",
      needCode: true,
    });
    const mocked = jest.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: model }] }),
    } as Response);
    window.fetch = mocked;
    await getClientApi(ServiceProvider.Protoface).llm.models();
    expect(mocked.mock.calls[0][1]?.headers).toEqual({
      "Content-Type": "application/json",
      Accept: "application/json",
    });
  });

  test("keeps other providers available when the application merges discovered Protoface models", async () => {
    window.fetch = jest.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: model }] }),
    } as Response);
    const discovered = await getClientApi(
      ServiceProvider.Protoface,
    ).llm.models();
    useAppConfig.getState().mergeModels(discovered);
    const merged = useAppConfig.getState().models;
    expect(
      merged.find(
        (entry) =>
          entry.name === "gpt-3.5-turbo" &&
          entry.provider.providerName === ServiceProvider.OpenAI,
      )?.available,
    ).toBe(true);
    expect(
      merged.find(
        (entry) => entry.provider.providerName === ServiceProvider.Google,
      )?.available,
    ).toBe(true);
    expect(
      merged.find(
        (entry) =>
          entry.name === model &&
          entry.provider.providerName === ServiceProvider.Protoface,
      )?.available,
    ).toBe(true);
  });

  test("sends a nonstreaming chat through the shared OpenAI request implementation", async () => {
    const mocked = jest.fn<typeof fetch>().mockResolvedValue({
      json: async () => ({ choices: [{ message: { content: "OK" } }] }),
    } as Response);
    window.fetch = mocked;
    const onFinish = jest.fn();
    await getClientApi(ServiceProvider.Protoface).llm.chat({
      messages: [{ role: "user", content: "Reply OK" }],
      config: { model, providerName: ServiceProvider.Protoface, stream: false },
      onFinish,
    });
    expect(mocked.mock.calls[0][0]).toBe(
      "https://llm.protoface.com/v1/chat/completions",
    );
    const options = mocked.mock.calls[0][1]!;
    expect(JSON.parse(options.body as string)).toMatchObject({
      model,
      stream: false,
      messages: [{ role: "user", content: "Reply OK" }],
    });
    expect(options.headers).toMatchObject({
      Authorization: "Bearer protoface-test-key",
    });
    expect(onFinish).toHaveBeenCalledWith("OK", expect.anything());
  });

  test("streams reasoning and text through the shared SSE parser", async () => {
    Object.assign(globalThis, { TextDecoder, TextEncoder });
    const chunks = [
      { choices: [{ delta: { reasoning_content: "Checking" } }] },
      { choices: [{ delta: { content: "OK" } }] },
    ];
    const text =
      chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") +
      "data: [DONE]\n\n";
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      },
    });
    window.fetch = jest.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "text/event-stream" }),
      body,
    } as unknown as Response);
    const finished = new Promise<string>((resolve, reject) => {
      getClientApi(ServiceProvider.Protoface).llm.chat({
        messages: [{ role: "user", content: "Reply OK" }],
        config: {
          model,
          providerName: ServiceProvider.Protoface,
          stream: true,
        },
        onFinish: resolve,
        onError: reject,
      });
    });
    expect(await finished).toContain("Checking");
    expect(await finished).toContain("OK");
    expect(window.fetch).toHaveBeenCalledWith(
      "https://llm.protoface.com/v1/chat/completions",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer protoface-test-key",
        }),
      }),
    );
  });
});
