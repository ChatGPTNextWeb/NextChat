import { jest } from "@jest/globals";
import { getClientApi } from "../app/client/api";
import { BedrockApi } from "../app/client/platforms/bedrock";
import { BEDROCK_MODELS } from "../app/bedrock";
import { ServiceProvider, StoreKey } from "../app/constant";
import { useAccessStore, usePluginStore } from "../app/store";
import { isVisionModel, showPlugins } from "../app/utils";
import { collectModelTableWithDefaultModel } from "../app/utils/model";

const model = BEDROCK_MODELS[0];
const fakeAccess = () => {
  const original = useAccessStore.getState();
  jest.spyOn(useAccessStore, "getState").mockReturnValue({
    ...original,
    useCustomConfig: true,
    bedrockRegion: "us-west-2",
    bedrockApiKey: "local-fixture",
    bedrockServer: "https://private.invalid",
    openaiApiKey: "irrelevant",
    accessCode: "fixture-code",
  });
};

afterEach(() => {
  jest.restoreAllMocks();
  jest.mocked(window.fetch).mockClear();
});

test("preserves the Bedrock client when custom or default IDs use different casing", () => {
  const id = "runtime/converse/custom.profile-v1:0";
  const table = collectModelTableWithDefaultModel(
    [],
    id + "@bedrock",
    id + "@Bedrock",
  );
  expect(table[id + "@bedrock"]).toMatchObject({
    isDefault: true,
    provider: { id: "bedrock", providerName: "Bedrock" },
  });
});

test("routes Bedrock presets with plugin and image controls", () => {
  expect(getClientApi(ServiceProvider.Bedrock).llm).toBeInstanceOf(BedrockApi);
  for (const entry of BEDROCK_MODELS) {
    expect(showPlugins(ServiceProvider.Bedrock, entry)).toBe(true);
    expect(isVisionModel(entry)).toBe(!entry.includes("gpt-oss"));
  }
});

test("sync excludes the key and the trusted server on backup and restore", async () => {
  jest.mocked(window.fetch).mockResolvedValueOnce({
    ok: true,
    json: async () => ({ en: [], tw: [], cn: [] }),
  } as Response);
  const { getLocalAppState, setLocalAppState } = await import(
    "../app/utils/sync"
  );
  fakeAccess();
  const state = getLocalAppState();
  const access = state[StoreKey.Access];
  expect(access).not.toHaveProperty("bedrockApiKey");
  expect(access).not.toHaveProperty("bedrockServer");
  expect(access.bedrockRegion).toBe("us-west-2");
  Object.assign(access, {
    bedrockServer: "https://changed.invalid",
    bedrockApiKey: "remote-key",
  });
  const write = jest
    .spyOn(useAccessStore, "setState")
    .mockImplementation(() => {});
  setLocalAppState(state);
  expect(write).toHaveBeenCalledTimes(1);
  expect(write.mock.calls[0][0]).not.toHaveProperty("bedrockServer");
  expect(write.mock.calls[0][0]).not.toHaveProperty("bedrockApiKey");
});

test("round-trips a plugin result with the original call ID on a non-streamed turn", async () => {
  fakeAccess();
  const fn = jest.fn(async () => ({ status: 200, data: { country: "FR" } }));
  const tool = {
    type: "function",
    function: { name: "locate", parameters: { type: "object" } },
  };
  jest
    .spyOn(usePluginStore.getState(), "getAsTools")
    .mockReturnValue([[tool], { locate: fn }]);
  const call = {
    id: "abc",
    type: "function",
    function: { name: "locate", arguments: '{"city":"Paris"}' },
  };
  const mocked = jest.mocked(window.fetch);
  mocked.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      choices: [
        { finish_reason: "tool_calls", message: { tool_calls: [call] } },
      ],
    }),
  } as Response);
  const answer = {
    ok: true,
    json: async () => ({
      choices: [{ finish_reason: "stop", message: { content: "France" } }],
    }),
  } as Response;
  mocked.mockResolvedValueOnce(answer);
  const done = jest.fn();
  const failed = jest.fn();
  await new BedrockApi().chat({
    config: { model, providerName: ServiceProvider.Bedrock, stream: false },
    messages: [{ role: "user", content: "Locate Paris" }],
    onFinish: done,
    onError: failed,
  });
  expect(failed).not.toHaveBeenCalled();
  expect(done).toHaveBeenCalledWith("France", answer);
  expect(fn).toHaveBeenCalledWith({ city: "Paris" });
  const [url, init] = mocked.mock.calls.at(-1)!;
  expect(url).toBe("/api/bedrock");
  expect(new Headers(init?.headers).get("authorization")).toBe(
    "Bearer local-fixture",
  );
  expect(JSON.parse(String(init?.body))).toMatchObject({
    model,
    region: "us-west-2",
    tools: [tool],
    messages: [
      { role: "user", content: "Locate Paris" },
      { role: "assistant", tool_calls: [call] },
      { role: "tool", tool_call_id: "abc", content: '{"country":"FR"}' },
    ],
  });
});

test("uses an access code, never the OpenAI key, with server-side signing", async () => {
  const original = useAccessStore.getState();
  jest.spyOn(useAccessStore, "getState").mockReturnValue({
    ...original,
    useCustomConfig: false,
    bedrockApiKey: "unused",
    openaiApiKey: "other",
    accessCode: "fixture-code",
  });
  const mocked = jest.mocked(window.fetch);
  mocked.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ choices: [{ message: { content: "OK" } }] }),
  } as Response);
  const done = jest.fn();
  await new BedrockApi().chat({
    config: { model },
    messages: [{ role: "user", content: "Hi" }],
    onFinish: done,
  });
  expect(done).toHaveBeenCalled();
  expect(
    new Headers(mocked.mock.calls.at(-1)![1]?.headers).get("authorization"),
  ).toBe("Bearer nk-fixture-code");
});
