import React, { useEffect } from "react";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "@jest/globals";
import {
  INPUT_PREVIEW_DEBOUNCE_MS,
  INPUT_PREVIEW_MESSAGE_ID,
  buildRenderMessages,
  useDebouncedInputPreview,
} from "../app/utils/input-preview";
import { ChatMessage, createMessage } from "../app/store/chat";

function makeContextMessages(count = 40): ChatMessage[] {
  return Array.from({ length: count }, (_, i) =>
    createMessage({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `message body ${i}`,
    }),
  );
}

const MemoPreviewBox = React.memo(function MemoPreviewBox({
  text,
  onRender,
}: {
  text: string;
  onRender: () => void;
}) {
  useEffect(() => {
    onRender();
  }, [text, onRender]);
  return <textarea data-testid="preview-value" readOnly value={text} />;
});

function PreviewHarness({
  input,
  sendPreviewBubble,
  contextCount = 40,
  onPreviewRender,
}: {
  input: string;
  sendPreviewBubble: boolean;
  contextCount?: number;
  onPreviewRender: () => void;
}) {
  const previewText = useDebouncedInputPreview(input, sendPreviewBubble);
  const renderMessages = buildRenderMessages({
    context: makeContextMessages(contextCount),
    sessionMessages: [],
    isLoading: false,
    inputPreview: previewText,
    sendPreviewBubble,
  });

  return (
    <>
      <textarea data-testid="immediate-input" readOnly value={input} />
      <div data-testid="preview-list">
        {renderMessages.map((message, index) =>
          message.preview && message.role === "user" ? (
            <div key={message.id} data-testid="preview-row">
              <MemoPreviewBox
                text={String(message.content)}
                onRender={onPreviewRender}
              />
            </div>
          ) : (
            <span key={message.id}>{index}</span>
          ),
        )}
      </div>
    </>
  );
}

describe("input preview performance helpers", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
  });

  test("buildRenderMessages uses a stable preview key and respects bubble switches", () => {
    const context = makeContextMessages(3);
    const sessionMessages = [createMessage({ content: "history" })];
    const first = buildRenderMessages({
      context,
      sessionMessages,
      isLoading: false,
      inputPreview: "short",
      sendPreviewBubble: true,
    });
    const second = buildRenderMessages({
      context,
      sessionMessages,
      isLoading: false,
      inputPreview: "long ".repeat(2000),
      sendPreviewBubble: true,
    });

    const firstPreview = first.at(-1)!;
    const secondPreview = second.at(-1)!;
    expect(firstPreview.id).toBe(INPUT_PREVIEW_MESSAGE_ID);
    expect(secondPreview.id).toBe(INPUT_PREVIEW_MESSAGE_ID);
    expect(firstPreview.preview).toBe(true);
    expect(secondPreview.content).toBe("long ".repeat(2000));

    expect(sessionMessages).toHaveLength(1);
    expect(sessionMessages[0].content).toBe("history");

    const withoutText = buildRenderMessages({
      context,
      sessionMessages,
      isLoading: false,
      inputPreview: "",
      sendPreviewBubble: true,
    });
    const disabledFlag = buildRenderMessages({
      context,
      sessionMessages,
      isLoading: false,
      inputPreview: "ignored input",
      sendPreviewBubble: false,
    });
    expect(withoutText).toHaveLength(context.length + sessionMessages.length);
    expect(disabledFlag).toHaveLength(context.length + sessionMessages.length);

    const loadingWithInput = buildRenderMessages({
      context,
      sessionMessages,
      isLoading: true,
      inputPreview: "draft",
      sendPreviewBubble: true,
    });
    expect(loadingWithInput).toHaveLength(
      context.length + sessionMessages.length + 2,
    );
    expect(loadingWithInput.at(-2)).toMatchObject({
      role: "assistant",
      content: "……",
      preview: true,
    });
  });

  test("keeps input synchronous and avoids preview remounts or re-parses during long bursts", () => {
    let previewRenderCount = 0;
    const onRender = jest.fn(() => {
      previewRenderCount += 1;
    });
    const baseText = "这是一段很长的字幕文本用于输入测试\n".repeat(300);
    const sharedProps = { sendPreviewBubble: true, onPreviewRender: onRender };

    const view = render(<PreviewHarness input={baseText} {...sharedProps} />);
    const immediateInput = view.getByTestId(
      "immediate-input",
    ) as HTMLTextAreaElement;
    expect(immediateInput.value).toBe(baseText);
    const initialPreviewBox = view.getByTestId(
      "preview-value",
    ) as HTMLTextAreaElement;
    expect(initialPreviewBox.value).toBe(baseText);

    let typed = baseText;
    for (let i = 0; i < 25; i++) {
      typed += `字${i}`;
      act(() => {
        jest.advanceTimersByTime(50);
      });
      view.rerender(<PreviewHarness input={typed} {...sharedProps} />);

      expect(immediateInput.value).toBe(typed);
      const currentPreviewBox = view.getByTestId(
        "preview-value",
      ) as HTMLTextAreaElement;
      expect(currentPreviewBox).toBe(initialPreviewBox);
    }

    expect(previewRenderCount).toBe(1);
    expect(jest.getTimerCount()).toBeGreaterThan(0);

    act(() => {
      jest.advanceTimersByTime(INPUT_PREVIEW_DEBOUNCE_MS);
    });

    expect(previewRenderCount).toBe(2);
    expect(view.getByTestId("preview-value")).toBe(initialPreviewBox);
    expect(initialPreviewBox.value).toBe(typed);
  });

  test("keeps preview off when bubble is disabled while raw input stays current", () => {
    const onRender = jest.fn();
    const view = render(
      <PreviewHarness
        input=""
        sendPreviewBubble={false}
        contextCount={5}
        onPreviewRender={onRender}
      />,
    );
    view.rerender(
      <PreviewHarness
        input="lots of newly typed text"
        sendPreviewBubble={false}
        contextCount={5}
        onPreviewRender={onRender}
      />,
    );
    act(() => {
      jest.advanceTimersByTime(1000);
    });

    expect(view.queryByTestId("preview-value")).toBeNull();
    expect(onRender).not.toHaveBeenCalled();
    expect(
      (view.getByTestId("immediate-input") as HTMLTextAreaElement).value,
    ).toBe("lots of newly typed text");
  });

  test("useDebouncedInputPreview converges to latest text after typing pauses when enabled", () => {
    const { result, rerender } = renderHook(
      ({ text, enabled }: { text: string; enabled: boolean }) =>
        useDebouncedInputPreview(text, enabled),
      { initialProps: { text: "initial-text", enabled: true } },
    );
    expect(result.current).toBe("initial-text");

    rerender({ text: "edited-1", enabled: true });
    act(() => {
      jest.advanceTimersByTime(50);
    });
    rerender({ text: "edited-final", enabled: true });
    expect(result.current).toBe("initial-text");

    act(() => {
      jest.advanceTimersByTime(INPUT_PREVIEW_DEBOUNCE_MS);
    });
    expect(result.current).toBe("edited-final");

    rerender({ text: "ignored-after-turn-off", enabled: false });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current).toBe("");
  });
});
