import {
  isTruncatedFinishChunk,
  observeStreamChunk,
  shouldReportEmptyResponse,
} from "../app/utils/stream-finish";

describe("isTruncatedFinishChunk", () => {
  test("reads an OpenAI length finish, including an empty final delta", () => {
    expect(
      isTruncatedFinishChunk({
        choices: [{ index: 0, delta: {}, finish_reason: "length" }],
      }),
    ).toBe(true);
    expect(
      isTruncatedFinishChunk({
        choices: [{ delta: { content: "partial" }, finish_reason: "length" }],
      }),
    ).toBe(true);
  });

  test("reads an Anthropic max_tokens stop from the stream and the message", () => {
    expect(
      isTruncatedFinishChunk({
        type: "message_delta",
        delta: { stop_reason: "max_tokens", stop_sequence: null },
      }),
    ).toBe(true);
    expect(
      isTruncatedFinishChunk({
        type: "message",
        stop_reason: "max_tokens",
        content: [{ type: "text", text: "" }],
      }),
    ).toBe(true);
  });

  test("leaves a normal stop, a refusal, and a tool call unmarked", () => {
    expect(
      isTruncatedFinishChunk({
        choices: [{ delta: {}, finish_reason: "stop" }],
      }),
    ).toBe(false);
    expect(
      isTruncatedFinishChunk({
        choices: [{ delta: {}, finish_reason: "tool_calls" }],
      }),
    ).toBe(false);
    expect(
      isTruncatedFinishChunk({
        type: "message_delta",
        delta: { stop_reason: "end_turn" },
      }),
    ).toBe(false);
    expect(
      isTruncatedFinishChunk({
        type: "message_delta",
        delta: { stop_reason: "refusal" },
      }),
    ).toBe(false);
    expect(isTruncatedFinishChunk(null)).toBe(false);
    expect(isTruncatedFinishChunk("length")).toBe(false);
  });
});

describe("observeStreamChunk", () => {
  test("remembers a truncated chunk and ignores a later normal chunk's text", () => {
    const state = { truncated: false };
    observeStreamChunk(
      state,
      JSON.stringify({
        choices: [{ delta: {}, finish_reason: "length" }],
      }),
    );
    expect(state.truncated).toBe(true);
    observeStreamChunk(state, "not json");
    expect(state.truncated).toBe(true);
  });

  test("does not flag a content chunk that stopped normally", () => {
    const state = { truncated: false };
    observeStreamChunk(
      state,
      JSON.stringify({
        choices: [{ delta: { content: "done" }, finish_reason: "stop" }],
      }),
    );
    expect(state.truncated).toBe(false);
  });
});

describe("shouldReportEmptyResponse", () => {
  test("treats an empty token-limit stop as cut off rather than a server error", () => {
    expect(shouldReportEmptyResponse("", true)).toBe(false);
    expect(shouldReportEmptyResponse("", false)).toBe(true);
    expect(shouldReportEmptyResponse("partial", true)).toBe(false);
  });
});
