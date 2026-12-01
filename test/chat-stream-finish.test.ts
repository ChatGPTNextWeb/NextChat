import { jest } from "@jest/globals";

type StreamCallbacks = {
  onopen: (response: Response) => Promise<void>;
  onmessage: (event: { data: string }) => void;
  onclose: () => void;
};

const fetchEventSource =
  jest.fn<(url: string, callbacks: StreamCallbacks) => Promise<void>>();

jest.unstable_mockModule("@fortaine/fetch-event-source", () => ({
  EventStreamContentType: "text/event-stream",
  fetchEventSource,
}));
jest.unstable_mockModule("@/app/store", () => ({
  useAccessStore: { getState: () => ({ useCustomConfig: false }) },
  useAppConfig: { getState: () => ({ modelConfig: { max_tokens: 20 } }) },
  useChatStore: {
    getState: () => ({
      currentSession: () => ({ mask: { modelConfig: {} } }),
    }),
  },
  usePluginStore: { getState: () => ({ getAsTools: () => [[], {}] }) },
}));
jest.unstable_mockModule("@/app/client/api", () => ({
  getHeaders: () => ({}),
}));
jest.unstable_mockModule("@/app/utils", () => ({
  getMessageTextContent: (message: { content: string }) => message.content,
  isDalle3: () => false,
  isVisionModel: () => false,
  getTimeoutMSByModel: () => 1000,
}));
jest.unstable_mockModule("@/app/utils/model", () => ({
  collectModelsWithDefaultModel: jest.fn(),
}));
jest.unstable_mockModule("@/app/utils/stream", () => ({ fetch: jest.fn() }));
jest.unstable_mockModule("@/app/config/client", () => ({
  getClientConfig: () => ({}),
}));
jest.unstable_mockModule("@/app/locales", () => ({ default: {} }));

const { ChatGPTApi } = await import("@/app/client/platforms/openai");
const { ClaudeApi } = await import("@/app/client/platforms/anthropic");

function openAIContent(content: string) {
  return { choices: [{ delta: { content }, finish_reason: null }] };
}
function openAIStop(reason: string) {
  return { choices: [{ delta: {}, finish_reason: reason }] };
}
function anthropicContent(text: string) {
  return { type: "content_block_delta", delta: { type: "text_delta", text } };
}
function anthropicStop(reason: string) {
  return { type: "message_delta", delta: { stop_reason: reason } };
}

const providers = [
  {
    name: "OpenAI",
    api: new ChatGPTApi(),
    model: "gpt-5",
    content: openAIContent,
    tokenLimit: [openAIStop("length"), { choices: [] }, "[DONE]"],
    normalStop: [openAIStop("stop"), "[DONE]"],
  },
  {
    name: "Anthropic",
    api: new ClaudeApi(),
    model: "claude-sonnet-4",
    content: anthropicContent,
    tokenLimit: [anthropicStop("max_tokens"), { type: "message_stop" }],
    normalStop: [anthropicStop("end_turn"), { type: "message_stop" }],
  },
];

describe.each(providers)("$name stream completion", (provider) => {
  test.each([
    {
      name: "token limit after partial text",
      text: "Partial reply",
      cut: true,
    },
    { name: "token limit before any text", text: "", cut: true },
    { name: "normal stop", text: "Complete reply", cut: false },
  ])("handles $name", async ({ text, cut }) => {
    const response = {
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "text/event-stream" }),
    } as Response;
    let frame: FrameRequestCallback | undefined;
    const requestAnimationFrame = jest
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((callback) => {
        frame = callback;
        return 1;
      });

    fetchEventSource.mockImplementation(async (_url, callbacks) => {
      await callbacks.onopen(response);
      const chunks = [
        ...(text ? [provider.content(text)] : []),
        ...(cut ? provider.tokenLimit : provider.normalStop),
      ];
      for (const chunk of chunks) {
        callbacks.onmessage({
          data: typeof chunk === "string" ? chunk : JSON.stringify(chunk),
        });
      }
      callbacks.onclose();
      frame?.(0);
    });

    const onFinish =
      jest.fn<
        (message: string, response: Response, isTruncated?: boolean) => void
      >();
    const onError = jest.fn();
    try {
      await provider.api.chat({
        messages: [{ role: "user", content: "Write a reply" }],
        config: { model: provider.model, stream: true },
        onFinish,
        onError,
      });
      await fetchEventSource.mock.results.at(-1)?.value;

      expect(onFinish).toHaveBeenCalledTimes(1);
      const [message, rawResponse, isTruncated] = onFinish.mock.calls[0];
      expect(message).toBe(text);
      expect(rawResponse).toBe(response);
      expect(Boolean(isTruncated)).toBe(cut);
      expect(onError).not.toHaveBeenCalled();
    } finally {
      requestAnimationFrame.mockRestore();
    }
  });
});
