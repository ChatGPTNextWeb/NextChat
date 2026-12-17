import type { ChatMessageTool } from "../../store/chat";

type ToolCall = ChatMessageTool & {
  function: { name: string; arguments: string };
};

export interface BedrockTurn {
  content: string;
  calls: ToolCall[];
}

/** Collect a complete turn before dispatching any plugin. Truncated JSON or
 * an interrupted SSE response cannot cause a partially read call to run. */
export async function readBedrockTurn(
  response: Response,
  stream: boolean,
  onText: (text: string) => void,
): Promise<BedrockTurn> {
  let content = "";
  let finish = "";
  const calls = new Map<number, ToolCall>();

  function receive(choice: any) {
    const delta = choice?.delta ?? choice?.message;
    if (choice?.finish_reason) finish = choice.finish_reason;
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
      if (part.id) call.id = part.id;
      call.function.name += part.function?.name ?? "";
      call.function.arguments += part.function?.arguments ?? "";
      calls.set(index, call);
    }
  }

  if (!stream) {
    receive((await response.json()).choices?.[0]);
  } else {
    if (!response.body) throw new Error("Missing Bedrock stream");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    let done = false;
    try {
      while (!done) {
        const part = await reader.read();
        if (part.done) throw new Error("Interrupted Bedrock stream");
        const lines = (
          pending + decoder.decode(part.value, { stream: true })
        ).split("\n");
        pending = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const value = line.slice(5).trim();
          if (value === "[DONE]") {
            done = true;
            break;
          }
          if (value) receive(JSON.parse(value).choices?.[0]);
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  const tools = [...calls.values()];
  if (tools.length && finish !== "tool_calls")
    throw new Error("Incomplete Bedrock tool call");
  for (const call of tools) {
    if (!call.id || !call.function.name)
      throw new Error("Missing Bedrock tool identity");
    const args = JSON.parse(call.function.arguments || "{}");
    if (!args || typeof args !== "object" || Array.isArray(args))
      throw new Error("Invalid tool arguments");
  }
  if (!content && !tools.length) throw new Error("Empty Bedrock response");
  return { content, calls: tools };
}
