import { jest } from "@jest/globals";
import { DEFAULT_SYSTEM_TEMPLATE } from "../app/constant";
import {
  applyStoredTimeNotes,
  concatPromptMessages,
  createMessage,
  renderInjectedSystemPrompt,
  shouldInjectSystemPrompt,
} from "../app/store/chat";
import type { ModelConfig } from "../app/store/config";

describe("injected system prompt", () => {
  const modelConfig = {
    model: "gpt-4o-mini",
  } as ModelConfig;

  test("does not include a clock, so two renders a few seconds apart match", () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date("2024-01-01T00:00:00Z"));
      const first = renderInjectedSystemPrompt(modelConfig);
      jest.setSystemTime(new Date("2024-01-01T00:00:05Z"));
      const second = renderInjectedSystemPrompt(modelConfig);

      expect(second).toBe(first);
      expect(first).not.toMatch(/Current time/);
      expect(first).toContain("gpt-4o-mini");
      expect(DEFAULT_SYSTEM_TEMPLATE).not.toContain("{{time}}");
    } finally {
      jest.useRealTimers();
    }
  });

  test("is only injected for gpt and chatgpt models when the setting is on", () => {
    expect(shouldInjectSystemPrompt("gpt-4o-mini", true)).toBe(true);
    expect(shouldInjectSystemPrompt("chatgpt-4o-latest", true)).toBe(true);
    expect(shouldInjectSystemPrompt("gpt-5", true)).toBe(true);
    expect(shouldInjectSystemPrompt("gpt-4o-mini", false)).toBe(false);
    expect(shouldInjectSystemPrompt("claude-3-5-sonnet", true)).toBe(false);
    expect(shouldInjectSystemPrompt("o1", true)).toBe(false);
  });
});

describe("prompt message order", () => {
  const system = createMessage({ role: "system", content: "system" });
  const mask = createMessage({ role: "user", content: "mask context" });
  const memory = createMessage({ role: "system", content: "memory summary" });
  const user = createMessage({ role: "user", content: "hello" });

  test("keeps mask context ahead of the memory summary", () => {
    const messages = concatPromptMessages([system], [mask], [memory], [user]);
    expect(messages.map((message) => message.content)).toEqual([
      "system",
      "mask context",
      "memory summary",
      "hello",
    ]);
  });

  test("a refreshed memory summary does not change the mask prefix", () => {
    const before = concatPromptMessages([system], [mask], [memory], [user]);
    const refreshed = concatPromptMessages(
      [system],
      [mask],
      [createMessage({ role: "system", content: "new summary" })],
      [user],
    );
    expect(refreshed.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(refreshed[2].content).toBe("new summary");
  });
});

describe("stored time notes", () => {
  test("replays the same clock on a user message so the next turn's prefix matches", () => {
    const system = createMessage({ role: "system", content: "stable system" });
    const mask = createMessage({ role: "user", content: "mask context" });
    const memory = createMessage({
      role: "system",
      content: "memory summary",
    });
    const user = createMessage({
      role: "user",
      content: "hello",
      timeNote: "Wed Dec 02 2026 04:28:01 GMT+0000",
    });
    const turn1 = applyStoredTimeNotes(
      concatPromptMessages([system], [mask], [memory], [user]),
    );

    const assistant = createMessage({ role: "assistant", content: "hi" });
    const user2 = createMessage({
      role: "user",
      content: "next question",
      timeNote: "Wed Dec 02 2026 04:29:01 GMT+0000",
    });
    const turn2 = applyStoredTimeNotes(
      concatPromptMessages(
        [system],
        [mask],
        [memory],
        [user, assistant, user2],
      ),
    );

    expect(turn2.slice(0, turn1.length)).toEqual(turn1);
    expect(turn1.at(-1)?.content).toBe(
      "hello\n\nCurrent time: Wed Dec 02 2026 04:28:01 GMT+0000",
    );
    expect(turn2.at(-1)).toMatchObject({
      role: "user",
      content:
        "next question\n\nCurrent time: Wed Dec 02 2026 04:29:01 GMT+0000",
    });
    // The stored text is what the chat shows. The clock is only on the request.
    expect(user.content).toBe("hello");
  });

  test("adds the clock as its own text part on an image message and skips tool results", () => {
    const image = createMessage({
      role: "user",
      timeNote: "T1",
      content: [{ type: "text", text: "see" }],
    });
    const tool = createMessage({
      role: "user",
      content: "tool result",
      isMcpResponse: true,
      timeNote: "T1",
    });
    const [sentImage, sentTool] = applyStoredTimeNotes([image, tool]);

    expect(sentImage.content).toEqual([
      { type: "text", text: "see\n\nCurrent time: T1" },
    ]);
    expect(image.content).toEqual([{ type: "text", text: "see" }]);
    expect(sentTool).toBe(tool);
  });
});
