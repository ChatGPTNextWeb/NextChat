import {
  type AnthropicChatRequest,
  isClaude5Model,
  omitClaude5SamplingParams,
} from "../app/client/platforms/anthropic";

function request(model: string): AnthropicChatRequest {
  return {
    model,
    messages: [{ role: "user", content: "hello" }],
    max_tokens: 64,
    temperature: 0.7,
    top_p: 0.9,
    top_k: 5,
  };
}

describe("Anthropic sampling parameters", () => {
  test.each([
    "claude-sonnet-5-5",
    "claude-opus-5-5",
    "claude-fable-5-2",
    "CLAUDE-HAIKU-5",
  ])("omits unsupported fields for %s", (model) => {
    expect(isClaude5Model(model)).toBe(true);

    const result = omitClaude5SamplingParams(request(model));

    expect(result).not.toHaveProperty("temperature");
    expect(result).not.toHaveProperty("top_p");
    expect(result).not.toHaveProperty("top_k");
    expect(result.model).toBe(model);
    expect(result.max_tokens).toBe(64);
  });

  test.each(["claude-3-5-sonnet-20241022", "claude-sonnet-4-5", "gpt-5"])(
    "keeps existing fields for %s",
    (model) => {
      expect(isClaude5Model(model)).toBe(false);

      expect(omitClaude5SamplingParams(request(model))).toEqual(
        request(model),
      );
    },
  );
});
