/** @jest-environment node */
import { jest } from "@jest/globals";
import { EventStreamCodec } from "@smithy/core/event-streams";
import { fromUtf8, toUtf8 } from "@smithy/core/serde";
import { bedrockResponse } from "../app/api/bedrock/transport";
import { readBedrockTurn } from "../app/client/platforms/bedrock-turn";
import { requestBody, type Wire } from "../app/api/bedrock/request";
import { routeFor } from "../app/api/bedrock/target";
import { completion } from "../app/api/bedrock/reply";

const config = {
  region: "us-east-1",
  service: "runtime",
  auth: { type: "key", key: "test" },
} as const;
const chat = "chat/openai.gpt-oss-20b-1:0";
const converse = "converse/us.amazon.nova-lite-v1:0";
const responses = "responses/us.openai.gpt-5.4";
const messages = "messages/us.anthropic.claude-haiku-4-5-20251001-v1:0";
const originalFetch = global.fetch;
const mock = jest.fn<typeof fetch>();
beforeEach(() => {
  global.fetch = mock.mockReset();
});
afterEach(() => {
  global.fetch = originalFetch;
});

const sse = (...events: Wire[]) =>
  events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join("");
const chatDelta = (content: string, finish_reason?: string) => ({
  choices: [{ delta: { content }, finish_reason }],
});
const codec = new EventStreamCodec(toUtf8, fromUtf8);
function frame(type: string, data: Wire) {
  return codec.encode({
    headers: {
      ":message-type": { type: "string", value: "event" },
      ":event-type": { type: "string", value: type },
    },
    body: fromUtf8(JSON.stringify(data)),
  });
}
const toolUse = { name: "locate", toolUseId: "a", input: { city: "Paris" } };
function tool(id = "a", index = 0, input: unknown = "{}") {
  return [
    frame("contentBlockStart", {
      contentBlockIndex: index,
      start: { toolUse: { toolUseId: id, name: "locate" } },
    }),
    frame("contentBlockDelta", {
      contentBlockIndex: index,
      delta: { toolUse: { input } },
    }),
    frame("contentBlockStop", { contentBlockIndex: index }),
  ];
}
const nativeUsage = {
  inputTokens: 100,
  cacheReadInputTokens: 60,
  cacheWriteInputTokens: 9,
  outputTokens: 20,
  totalTokens: 189,
};
const metadata = frame("metadata", { usage: nativeUsage });
const stop = (stopReason = "tool_use") => frame("messageStop", { stopReason });
const frames = (...parts: Uint8Array[]) =>
  new Response(Uint8Array.from(Buffer.concat(parts)));

async function turn(model: string, data: Response, stream = true) {
  mock.mockResolvedValueOnce(data);
  return readBedrockTurn(
    await bedrockResponse(config, { model, messages: [], stream }),
    stream,
    () => {},
  );
}

test.each([
  "malformed_tool_use",
  "end_turn",
  "unknown",
  "guardrail_intervened",
  "content_filtered",
  "max_tokens",
])("rejects %s with tools in both reply modes", async (reason) => {
  const full = {
    output: { message: { content: [{ toolUse }] } },
    stopReason: reason,
  };
  await expect(turn(converse, Response.json(full), false)).rejects.toThrow();
  await expect(
    turn(converse, frames(...tool(), stop(reason), metadata)),
  ).rejects.toThrow();
});

test("checks block identity, closure and input types before dispatch", async () => {
  for (const events of [
    [...tool(), ...tool("b")],
    [...tool(), ...tool("a", 1)],
    [...tool("a", 0, 32)],
    [...tool("a", 0, "{")],
    tool().slice(0, 2),
  ])
    await expect(
      turn(converse, frames(...events, stop(), metadata)),
    ).rejects.toThrow();
  const [a, b] = [tool("a", 0), tool("b", 1)];
  const result = await turn(
    converse,
    frames(a[0], b[0], b[1], a[1], b[2], a[2], stop(), metadata),
  );
  expect(result.calls.map((call) => call.id)).toEqual(["a", "b"]);
});

test("requires a model finish and trailing Converse usage", async () => {
  for (const events of [tool(), [...tool(), stop()]])
    await expect(turn(converse, frames(...events))).rejects.toThrow(
      /final event/,
    );
  await expect(
    turn(chat, new Response(sse(chatDelta("partial")) + "data: [DONE]\n\n")),
  ).rejects.toThrow();
  await expect(
    turn(
      messages,
      new Response(
        sse(
          {
            type: "content_block_start",
            index: 0,
            content_block: {
              type: "tool_use",
              id: "a",
              name: "locate",
              input: {},
            },
          },
          { type: "content_block_stop", index: 0 },
        ) + "data: [DONE]\n\n",
      ),
    ),
  ).rejects.toThrow();
  const usageOnly = {
    choices: [],
    usage: { prompt_tokens: 3, completion_tokens: 1 },
  };
  const result = await turn(
    chat,
    new Response(sse(chatDelta("OK", "stop"), usageOnly)),
  );
  expect(result.content).toBe("OK");
});

test("surfaces incomplete Responses even after text was delivered", async () => {
  const data = sse(
    { type: "response.output_text.delta", delta: "partial" },
    {
      type: "response.incomplete",
      response: {
        status: "incomplete",
        incomplete_details: { reason: "max_output_tokens" },
      },
    },
  );
  await expect(turn(responses, new Response(data))).rejects.toThrow(
    /token limit/,
  );
});

test.each([
  ["<reasoning>one</reasoning> <reasoning>two</reasoning>OK", "OK"],
  ["OK <reasoning>literal</reasoning>", "OK <reasoning>literal</reasoning>"],
  ["<", "<"],
  ["<rea", "<rea"],
  ["  indented", "  indented"],
])("keeps GPT-OSS public text for %s", async (input, expected) => {
  const full = Response.json({
    choices: [{ message: { content: input }, finish_reason: "stop" }],
  });
  const stream = new Response(
    sse(...[...input].map((c) => chatDelta(c)), chatDelta("", "stop")),
  );
  expect((await turn(chat, full, false)).content).toBe(expected);
  expect((await turn(chat, stream)).content).toBe(expected);
});

test("distinguishes private truncation from disconnect", async () => {
  const content = "<reasoning>private";
  await expect(
    turn(
      chat,
      Response.json({
        choices: [{ message: { content }, finish_reason: "length" }],
      }),
      false,
    ),
  ).rejects.toThrow(/token limit/);
  await expect(
    turn(chat, new Response(sse(chatDelta(content, "length")))),
  ).rejects.toThrow(/token limit/);
  await expect(
    turn(chat, new Response(sse(chatDelta(content)))),
  ).rejects.toThrow(/final event/);
});

test("joins CRLF data fields across UTF-8 reads and caps pending events", async () => {
  const bytes = fromUtf8(
    'data: {"choices":\r\ndata: [{"delta":{"content":"蓝"},"finish_reason":"stop"}]}\r\n\r\n',
  );
  const stream = new ReadableStream({
    start(c) {
      for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
      c.close();
    },
  });
  expect((await turn(chat, new Response(stream))).content).toBe("蓝");
  const cancel = jest.fn<() => void>();
  const huge = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(fromUtf8("data: " + "x".repeat(8 * 1024 * 1024)));
    },
    cancel,
  });
  await expect(turn(chat, new Response(huge))).rejects.toThrow(/too large/);
  expect(cancel).toHaveBeenCalled();
});

function replay(model: string, result: Awaited<ReturnType<typeof turn>>) {
  return requestBody(routeFor(config, model, false), {
    messages: [
      { role: "user", content: "start" },
      {
        role: "assistant",
        content: result.content,
        tool_calls: result.calls,
        bedrock_replay: result.replay,
      },
      { role: "tool", tool_call_id: "a", content: "result" },
    ],
  });
}

test("reconstructs signed Converse history without exposing reasoning", async () => {
  const reasoningContent = {
    reasoningText: { text: "hidden", signature: "signed" },
  };
  const expected = [{ reasoningContent }, { toolUse }];
  const full = Response.json({
    output: { message: { content: expected } },
    stopReason: "tool_use",
  });
  const stream = frames(
    frame("contentBlockDelta", {
      contentBlockIndex: 0,
      delta: { reasoningContent: { text: "hidden" } },
    }),
    frame("contentBlockDelta", {
      contentBlockIndex: 0,
      delta: { reasoningContent: { signature: "signed" } },
    }),
    frame("contentBlockStop", { contentBlockIndex: 0 }),
    ...tool("a", 1, '{"city":"Paris"}'),
    stop(),
    metadata,
  );
  for (const result of [
    await turn(converse, full, false),
    await turn(converse, stream),
  ]) {
    expect(result.content).toBe("");
    const next = replay(converse, result);
    expect(next.messages[1].content).toEqual(expected);
    expect(next.messages[2].content[0].toolResult.toolUseId).toBe("a");
  }
});

test.each([{}, { city: "Paris" }])(
  "retains initial Messages input %j and signed thinking",
  async (input) => {
    const blocks = [
      { type: "thinking", thinking: "hidden", signature: "signed" },
      { type: "redacted_thinking", data: "opaque" },
      { type: "tool_use", id: "a", name: "locate", input },
    ];
    const events = blocks.flatMap((content_block, index) => [
      { type: "content_block_start", index, content_block },
      { type: "content_block_stop", index },
    ]);
    const stream = new Response(
      sse(
        ...events,
        { type: "message_delta", delta: { stop_reason: "tool_use" } },
        { type: "message_stop" },
      ),
    );
    const full = Response.json({ content: blocks, stop_reason: "tool_use" });
    for (const result of [
      await turn(messages, full, false),
      await turn(messages, stream),
    ]) {
      expect(result.content).toBe("");
      expect(JSON.parse(result.calls[0].function.arguments)).toEqual(input);
      expect(replay(messages, result).messages[1].content).toEqual(blocks);
    }
  },
);

test("preserves ordered stateless Responses items, final arguments and distinct call IDs", async () => {
  const args = '{"city":"Paris"}';
  const reasoning = {
    type: "reasoning",
    id: "rs_1",
    encrypted_content: "opaque",
    summary: [],
  };
  const item = {
    type: "function_call",
    name: "locate",
    id: "item",
    call_id: "a",
    arguments: args,
  };
  const output = [reasoning, item];
  const response = { status: "completed", output };
  const start = {
    type: "response.output_item.added",
    output_index: 1,
    item: { ...item, arguments: "" },
  };
  const done = {
    type: "response.function_call_arguments.done",
    output_index: 1,
    arguments: args,
  };
  const end = { type: "response.completed", response };
  for (const result of [
    await turn(responses, Response.json(response), false),
    await turn(responses, new Response(sse(start, done, end))),
    await turn(responses, new Response(sse(start, end))),
  ]) {
    expect(result.calls[0].function.arguments).toBe(args);
    const next = replay(responses, result);
    expect(next.store).toBe(false);
    expect(next.input.slice(1)).toEqual([
      ...output,
      { type: "function_call_output", call_id: "a", output: "result" },
    ]);
  }
  await expect(
    turn(
      responses,
      new Response(sse(start, { ...done, arguments: "{}" }, end)),
    ),
  ).rejects.toThrow();
});

test.each(["", "   "])(
  "omits blank text and represents empty tool results for %j",
  (value) => {
    const body = requestBody(routeFor(config, converse, false), {
      messages: [
        {
          role: "assistant",
          content: value,
          tool_calls: [
            { id: "a", function: { name: "locate", arguments: "{}" } },
          ],
        },
        { role: "tool", tool_call_id: "a", content: value },
      ],
    });
    expect(body.messages[0].content).toEqual([
      { toolUse: { ...toolUse, input: {} } },
    ]);
    expect(body.messages[1].content[0].toolResult).toEqual({
      toolUseId: "a",
      content: [{ text: expect.stringMatching(/\S/) }],
    });
  },
);

test.each([
  messages,
  "invoke/us.anthropic.claude-haiku-4-5-20251001-v1:0",
  responses,
])("retains explicit sampling values for %s", (model) => {
  for (const option of [{ temperature: 0 }, { top_p: 0.75 }]) {
    const body = requestBody(routeFor(config, model, false), {
      messages: [],
      ...option,
      max_tokens: 16,
    });
    expect(body).toMatchObject(option);
    if (model === responses) expect(body.max_output_tokens).toBe(16);
  }
});

test("normalizes additive cache counts and retains inclusive Responses detail", async () => {
  const text = {
    output: { message: { content: [{ text: "ok" }] } },
    stopReason: "end_turn",
  };
  const expected = {
    prompt_tokens: 169,
    completion_tokens: 20,
    total_tokens: 189,
    prompt_tokens_details: { cached_tokens: 60, cache_write_tokens: 9 },
  };
  expect(
    completion(routeFor(config, converse, false), {
      ...text,
      usage: nativeUsage,
    }).usage,
  ).toEqual(expected);
  expect(
    completion(routeFor(config, messages, false), {
      content: [],
      stop_reason: "end_turn",
      usage: {
        input_tokens: 100,
        cache_read_input_tokens: 60,
        cache_creation_input_tokens: 9,
        output_tokens: 20,
      },
    }).usage,
  ).toEqual(expected);
  const response = {
    status: "completed",
    output: [],
    usage: {
      input_tokens: 169,
      output_tokens: 20,
      input_tokens_details: { cached_tokens: 60 },
      output_tokens_details: { reasoning_tokens: 8 },
    },
  };
  const inclusive = {
    prompt_tokens: 169,
    completion_tokens: 20,
    total_tokens: 189,
    prompt_tokens_details: { cached_tokens: 60 },
    completion_tokens_details: { reasoning_tokens: 8 },
  };
  expect(
    completion(routeFor(config, responses, false), response).usage,
  ).toEqual(inclusive);
  mock
    .mockResolvedValueOnce(frames(stop("end_turn"), metadata))
    .mockResolvedValueOnce(
      new Response(sse({ type: "response.completed", response })),
    );
  for (const [model, counts] of [
    [converse, expected],
    [responses, inclusive],
  ] as const) {
    const reply = await bedrockResponse(config, {
      model,
      messages: [],
      stream: true,
    });
    expect(
      JSON.parse((await reply.text()).split("\n")[0].slice(6)).usage,
    ).toEqual(counts);
  }
});

test("decodes signed and redacted reasoning fragments before a Messages tool", async () => {
  const signed = { type: "thinking", thinking: "hidden", signature: "s1" };
  const redacted = { type: "redacted_thinking", data: "opaque" };
  const stream = sse(
    {
      type: "content_block_start",
      index: 0,
      content_block: { type: "thinking", thinking: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: { type: "thinking_delta", thinking: "hidden" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: { type: "signature_delta", signature: "s1" },
    },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: redacted },
    { type: "content_block_stop", index: 1 },
    {
      type: "content_block_start",
      index: 2,
      content_block: { type: "tool_use", id: "a", name: "locate", input: {} },
    },
    {
      type: "content_block_delta",
      index: 2,
      delta: { type: "input_json_delta", partial_json: '{"city":"Paris"}' },
    },
    { type: "content_block_stop", index: 2 },
    { type: "message_delta", delta: { stop_reason: "tool_use" } },
    { type: "message_stop" },
  );
  const result = await turn(messages, new Response(stream));
  expect(result.replay).toEqual([
    signed,
    redacted,
    { type: "tool_use", id: "a", name: "locate", input: { city: "Paris" } },
  ]);
  expect(result.content).toBe("");
});

test("concatenates encoded redacted Converse segments as bytes", async () => {
  const parts = ["YQ==", "Yg=="].map((redactedContent) =>
    frame("contentBlockDelta", {
      contentBlockIndex: 0,
      delta: { reasoningContent: { redactedContent } },
    }),
  );
  const result = await turn(
    converse,
    frames(
      ...parts,
      frame("contentBlockStop", { contentBlockIndex: 0 }),
      ...tool("a", 1),
      stop(),
      metadata,
    ),
  );
  expect(result.replay?.[0]).toEqual({
    reasoningContent: { redactedContent: "YWI=" },
  });
});

test("preserves the exact segment of a known Nova profile ARN", () => {
  const id =
    "arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.amazon.nova-lite-v1:0";
  const route = routeFor(config, "invoke/" + id, true);
  expect(decodeURIComponent(route.url.pathname.split("/")[2])).toBe(id);
  expect(requestBody(route, { messages: [] }).schemaVersion).toBe(
    "messages-v1",
  );
});
