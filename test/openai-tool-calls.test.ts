import { jest } from "@jest/globals";
import type { fetchEventSource } from "@fortaine/fetch-event-source";

const stream = jest.fn<typeof fetchEventSource>();
jest.unstable_mockModule("@fortaine/fetch-event-source", () => ({
  fetchEventSource: stream,
  EventStreamContentType: "text/event-stream",
}));

async function runCalls(chunks: unknown[][]) {
  const { usePluginStore } = await import("../app/store");
  const { ChatGPTApi } = await import("../app/client/platforms/openai");
  const lookup = jest.fn(() => ({ status: 200, data: "ok" }));
  jest
    .spyOn(usePluginStore.getState(), "getAsTools")
    .mockReturnValue([[], { lookup }]);

  await new ChatGPTApi().chat({
    messages: [{ role: "user", content: "Look up these cities" }],
    config: { model: "gpt-4", stream: true },
    onFinish: jest.fn(),
  });

  const send = stream.mock.calls[0][1].onmessage!;
  for (const tool_calls of chunks) {
    const data = JSON.stringify({ choices: [{ delta: { tool_calls } }] });
    send({ data, event: "", id: "" });
  }
  send({ data: "[DONE]", event: "", id: "" });
  await jest.advanceTimersByTimeAsync(100);
  return lookup.mock.calls;
}

beforeEach(() => {
  jest.useFakeTimers();
  stream.mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const first = {
  index: 0,
  id: "a",
  type: "function",
  function: { name: "lookup", arguments: '{"city":' },
};
const second = { ...first, index: 1, id: "b" };
const paris = { index: 0, function: { arguments: '"Paris"}' } };
const rome = { index: 1, function: { arguments: '"Rome"}' } };

test("keeps both tool calls when a stream event contains two deltas", async () => {
  const calls = await runCalls([
    [first, second],
    [paris, rome],
  ]);
  expect(calls).toEqual([[{ city: "Paris" }], [{ city: "Rome" }]]);
  const { messages } = JSON.parse(stream.mock.calls[1][1].body as string);
  expect(messages.slice(-2)).toEqual([
    expect.objectContaining({ role: "tool", tool_call_id: "a" }),
    expect.objectContaining({ role: "tool", tool_call_id: "b" }),
  ]);
});

test("routes interleaved argument fragments by tool call index", async () => {
  const calls = await runCalls([[first], [second], [paris], [rome]]);
  expect(calls).toEqual([[{ city: "Paris" }], [{ city: "Rome" }]]);
});

test("accepts a single tool call with an unindexed continuation", async () => {
  const calls = await runCalls([[first], [{ function: paris.function }]]);
  expect(calls).toEqual([[{ city: "Paris" }]]);
});
