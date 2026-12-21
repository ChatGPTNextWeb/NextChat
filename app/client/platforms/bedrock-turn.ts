import type { ChatMessageTool } from "../../store/chat";
import { bedrockEvents } from "../../bedrock-sse";
import { validateToolCalls } from "../../bedrock";

type ToolCall = ChatMessageTool & {
  function: { name: string; arguments: string };
};

export interface BedrockTurn {
  content: string;
  calls: ToolCall[];
  // Opaque continuation data stays within this plugin loop, outside chat history.
  replay?: unknown[];
}

async function* bytes(reader: ReadableStreamDefaultReader<Uint8Array>) {
  while (true) {
    const part = await reader.read();
    if (part.done) return;
    yield part.value;
  }
}

export async function readBedrockTurn(
  response: Response,
  stream: boolean,
  onText: (text: string) => void,
): Promise<BedrockTurn> {
  let content = "";
  let finish = "";
  let replay: unknown[] | undefined;
  const calls = new Map<number, ToolCall>();

  function receive(event: any) {
    if (event.error)
      throw new Error(event.error.message ?? "Bedrock stream error");
    const choice = event.choices?.[0];
    if (!choice) return;
    if (finish) throw new Error("Unexpected data after Bedrock finish");
    const delta = choice.delta ?? choice.message;
    if (choice.finish_reason) finish = choice.finish_reason;
    if (delta?.bedrock_replay) replay = delta.bedrock_replay;
    if (delta?.content) {
      content += delta.content;
      onText(delta.content);
    }
    for (const [position, part] of (delta?.tool_calls ?? []).entries()) {
      const index = part.index ?? position;
      const call = calls.get(index) ?? {
        id: "",
        type: "function",
        function: { name: "", arguments: "" },
      };
      if (part.id) {
        if (call.id) throw new Error("Duplicate Bedrock tool index");
        call.id = part.id;
      }
      call.function.name += part.function?.name ?? "";
      if (part.function && "arguments" in part.function) {
        if (typeof part.function.arguments !== "string")
          throw new Error("Invalid tool arguments");
        call.function.arguments += part.function.arguments;
      }
      calls.set(index, call);
    }
  }

  if (!stream) {
    receive(await response.json());
  } else {
    if (!response.body) throw new Error("Missing Bedrock stream");
    const reader = response.body.getReader();
    let done = false;
    try {
      for await (const event of bedrockEvents(bytes(reader))) {
        if (event.trim() === "[DONE]") {
          done = true;
          break;
        }
        if (event) receive(JSON.parse(event));
      }
      if (!done) throw new Error("Interrupted Bedrock stream");
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }

  if (finish === "length")
    throw new Error("Bedrock output token limit reached");
  if (finish === "content_filter")
    throw new Error("Bedrock blocked the response");
  const tools = [...calls.keys()]
    .sort((a, b) => a - b)
    .map((index) => calls.get(index)!);
  if (finish !== (tools.length ? "tool_calls" : "stop"))
    throw new Error(
      tools.length
        ? "Incomplete Bedrock tool call"
        : "Incomplete Bedrock response",
    );
  validateToolCalls(tools);
  if (!content && !tools.length) throw new Error("Empty Bedrock response");
  return { content, calls: tools, replay };
}
