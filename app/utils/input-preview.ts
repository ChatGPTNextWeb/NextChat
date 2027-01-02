import { useDebounce } from "use-debounce";
import { ChatMessage, createMessage } from "../store/chat";

export type RenderMessage = ChatMessage & { preview?: boolean };

export interface RenderMessagesOptions {
  context: ChatMessage[];
  sessionMessages: ChatMessage[];
  isLoading: boolean;
  inputPreview: string;
  sendPreviewBubble: boolean;
}

// Fixed ids keep React fragment keys stable across keystrokes so preview bubbles are
// never unmounted and remounted on every text update (nanoid default length is 21).
export const INPUT_PREVIEW_MESSAGE_ID = "__input_preview__";
const LOADING_PREVIEW_MESSAGE_ID = "__loading_preview__";
export const INPUT_PREVIEW_DEBOUNCE_MS = 200;

export function useDebouncedInputPreview(
  input: string,
  enabled: boolean,
): string {
  const debounceSource = enabled ? input : "";
  const [preview] = useDebounce(debounceSource, INPUT_PREVIEW_DEBOUNCE_MS);
  return preview;
}

export function buildRenderMessages(
  options: RenderMessagesOptions,
): RenderMessage[] {
  const context: RenderMessage[] = options.context;
  return context
    .concat(options.sessionMessages)
    .concat(
      options.isLoading
        ? [
            {
              ...createMessage({
                id: LOADING_PREVIEW_MESSAGE_ID,
                role: "assistant",
                content: "……",
              }),
              preview: true,
            },
          ]
        : [],
    )
    .concat(
      options.inputPreview.length > 0 && options.sendPreviewBubble
        ? [
            {
              ...createMessage({
                id: INPUT_PREVIEW_MESSAGE_ID,
                role: "user",
                content: options.inputPreview,
              }),
              preview: true,
            },
          ]
        : [],
    );
}
