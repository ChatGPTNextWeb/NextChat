import { EventStreamCodec, getChunkedStream } from "@smithy/core/event-streams";
import { fromUtf8, toUtf8 } from "@smithy/core/serde";
import {
  AnswerFilter,
  completion,
  finishReason,
  InvalidReply,
  usage,
} from "./reply";
import { bedrockEvents } from "../../bedrock-sse";
import { validateToolCalls } from "../../bedrock";
import type { Wire } from "./request";
import type { Route } from "./target";

async function* bytes(reader: ReadableStreamDefaultReader<Uint8Array>) {
  while (true) {
    const result = await reader.read();
    if (result.done) return;
    yield result.value;
  }
}

async function* events(
  route: Route,
  source: AsyncIterable<Uint8Array>,
): AsyncGenerator<Wire> {
  if (route.api === "invoke" || route.api === "converse") {
    const codec = new EventStreamCodec(toUtf8, fromUtf8);
    for await (const frame of getChunkedStream(source)) {
      const { headers, body } = codec.decode(frame);
      if (headers[":message-type"]?.value !== "event") {
        throw new Error(
          "Bedrock stream error: " +
            String(headers[":exception-type"]?.value ?? "unknown"),
        );
      }
      const payload = JSON.parse(toUtf8(body));
      if (route.api === "converse") {
        yield { type: headers[":event-type"].value, ...payload };
      } else {
        const native = JSON.parse(
          Buffer.from(payload.bytes, "base64").toString("utf8"),
        );
        if (route.nova) {
          const type = Object.keys(native)[0];
          yield { type, ...native[type] };
        } else yield native;
      }
    }
    return;
  }

  for await (const value of bedrockEvents(source)) {
    if (value.trim() === "[DONE]") return;
    if (value) yield JSON.parse(value);
  }
}

function malformed(): never {
  throw new InvalidReply("Invalid Bedrock stream block or tool arguments");
}

function mergeArguments(fragment: string, final: string) {
  if (typeof final !== "string" || (fragment && !final.startsWith(fragment)))
    malformed();
  return final;
}

// Rebuild native blocks in their original order. Only text is streamed early.
// Signed reasoning and tool calls are attached to the completed turn together.
class Blocks {
  private blocks = new Map<number, Wire>();
  private closed = new Set<number>();
  private args = new Map<number, string>();
  constructor(private converse: boolean) {}

  private start(index: number, block: Wire) {
    if (!block || this.blocks.has(index) || this.closed.has(index)) malformed();
    this.blocks.set(index, block);
  }

  native(event: Wire) {
    const index = event.contentBlockIndex ?? event.index ?? 0;
    const { type, delta } = event;
    if (type === "contentBlockStart" || type === "content_block_start") {
      this.start(index, event.start ?? event.content_block);
      return event.content_block?.type === "text"
        ? event.content_block.text
        : "";
    }
    if (type === "contentBlockStop" || type === "content_block_stop") {
      this.closed.add(index);
      return "";
    }
    if (type !== "contentBlockDelta" && type !== "content_block_delta")
      return "";
    if (this.closed.has(index) || !delta) malformed();
    const block =
      this.blocks.get(index) ?? (this.converse ? {} : { type: "text" });
    this.blocks.set(index, block);
    if (
      delta.toolUse ||
      delta.type === "input_json_delta" ||
      "partial_json" in delta
    ) {
      const fragment = delta.toolUse ? delta.toolUse.input : delta.partial_json;
      if (
        typeof fragment !== "string" ||
        !(block.toolUse || block.type === "tool_use")
      )
        malformed();
      this.args.set(index, (this.args.get(index) ?? "") + fragment);
    } else if (delta.reasoningContent) {
      const part = delta.reasoningContent;
      const reasoning = (block.reasoningContent ??= {});
      if (part.redactedContent != null) {
        reasoning.redactedContent = Buffer.concat([
          Uint8Array.from(
            Buffer.from(reasoning.redactedContent ?? "", "base64"),
          ),
          Uint8Array.from(Buffer.from(part.redactedContent, "base64")),
        ]).toString("base64");
      } else {
        const text = (reasoning.reasoningText ??= { text: "" });
        text.text += part.text ?? "";
        if (part.signature)
          text.signature = (text.signature ?? "") + part.signature;
      }
    } else if (
      delta.type === "thinking_delta" ||
      delta.type === "signature_delta"
    ) {
      const field = delta.type === "thinking_delta" ? "thinking" : "signature";
      block[field] = (block[field] ?? "") + delta[field];
    } else if (typeof delta.text === "string") {
      block.text = (block.text ?? "") + delta.text;
      return delta.text;
    }
    return "";
  }

  responses(event: Wire) {
    const index = event.output_index ?? 0;
    const block = this.blocks.get(index);
    switch (event.type) {
      case "response.output_item.added":
        this.start(index, event.item);
        break;
      case "response.function_call_arguments.delta":
        if (block?.type !== "function_call" || typeof event.delta !== "string")
          malformed();
        block.arguments = (block.arguments ?? "") + event.delta;
        break;
      case "response.function_call_arguments.done":
        if (block?.type !== "function_call") malformed();
        block.arguments = mergeArguments(block.arguments, event.arguments);
        break;
      case "response.output_item.done":
        this.finalItem(index, event.item);
        break;
      case "response.output_text.delta":
      case "response.refusal.delta":
        return event.delta;
      case "response.completed":
      case "response.incomplete":
        for (const [i, item] of (event.response.output ?? []).entries())
          this.finalItem(i, item);
        break;
    }
    return "";
  }

  private finalItem(index: number, item: Wire) {
    const block = this.blocks.get(index);
    if (block?.type === "function_call") {
      if (
        item.type !== block.type ||
        item.call_id !== block.call_id ||
        item.name !== block.name
      )
        malformed();
      mergeArguments(block.arguments, item.arguments);
    }
    this.blocks.set(index, item);
  }

  result() {
    return [...this.blocks.entries()]
      .sort(([a], [b]) => a - b)
      .map(([index, block]) => {
        const tool = block.toolUse ?? (block.type === "tool_use" && block);
        if (tool) {
          if (!this.closed.has(index)) malformed();
          const fragment = this.args.get(index);
          if (fragment) tool.input = JSON.parse(fragment);
          else if (tool.input === undefined) tool.input = {};
        }
        return block;
      });
  }
}

export async function* streamChunks(
  route: Route,
  reader: ReadableStreamDefaultReader<Uint8Array>,
): AsyncGenerator<Wire> {
  const counts: Wire = {};
  const filter = new AnswerFilter(route);
  const converse = route.api === "converse" || route.nova;
  const blocks = new Blocks(converse);
  const chunk = (delta: Wire, finish: string | null = null) => ({
    object: "chat.completion.chunk",
    id: "bedrock",
    created: Math.floor(Date.now() / 1000),
    model: route.model,
    choices: [{ index: 0, delta, finish_reason: finish }],
    ...(finish && Object.keys(counts).length ? { usage: usage(counts) } : {}),
  });
  let stop: string | undefined;
  let ended = false;
  let metadata = false;
  let response: Wire | undefined;
  let visible = false;
  const chatCalls = new Map<
    number,
    {
      id: string;
      index: number;
      type: string;
      function: { name: string; arguments: string };
    }
  >();
  try {
    for await (const event of events(route, bytes(reader))) {
      const { type } = event;
      if (event.error || type === "response.failed" || type === "error")
        throw new InvalidReply("Bedrock returned a stream error");
      Object.assign(
        counts,
        event.usage,
        event.message?.usage,
        event.response?.usage,
      );
      if (route.api === "chat") {
        const choice = event.choices?.[0];
        if (!choice) continue; // Mantle can end with a usage-only event.
        if (ended) malformed();
        if (choice.finish_reason) {
          stop = choice.finish_reason;
          ended = true;
        }
        const delta = choice.delta ?? {};
        if (delta.content) {
          const content = filter.push(delta.content);
          if (content) yield chunk({ content });
        }
        for (const part of delta.tool_calls ?? []) {
          const index = part.index ?? 0;
          const call = chatCalls.get(index) ?? {
            id: "",
            index,
            type: "function",
            function: { name: "", arguments: "" },
          };
          if (part.id) {
            if (call.id && call.id !== part.id) malformed();
            call.id = part.id;
          }
          call.function.name += part.function?.name ?? "";
          if (part.function && "arguments" in part.function) {
            if (typeof part.function.arguments !== "string") malformed();
            call.function.arguments += part.function.arguments;
          }
          chatCalls.set(index, call);
        }
        continue;
      }
      if (type === "metadata" && ended) {
        metadata = !!event.usage;
        continue;
      }
      if (ended) malformed();
      const content =
        route.api === "responses"
          ? blocks.responses(event)
          : blocks.native(event);
      if (content) {
        visible = true;
        yield chunk({ content });
      }
      if (route.api === "responses") {
        if (type === "response.completed" || type === "response.incomplete") {
          if (type !== "response." + event.response?.status) malformed();
          response = event.response;
          ended = true;
        }
      } else if (converse) {
        if (type === "messageStop") {
          stop = event.stopReason;
          ended = true;
        }
      } else {
        if (type === "message_delta") stop = event.delta?.stop_reason ?? stop;
        if (type === "message_stop") ended = true;
      }
    }
    if (!ended || (route.api === "converse" && !metadata))
      throw new InvalidReply("Bedrock stream ended before its final event");
    if (route.api === "chat") {
      const finish = finishReason(stop, chatCalls.size > 0);
      const tail = filter.finish(finish);
      if (tail) yield chunk({ content: tail });
      if (finish === "tool_calls") {
        const calls = [...chatCalls.values()].sort((a, b) => a.index - b.index);
        validateToolCalls(calls);
        yield chunk({ tool_calls: calls });
      }
      yield chunk({}, finish);
      return;
    }
    const content = blocks.result();
    const data = response
      ? { ...response, output: content }
      : converse
      ? { output: { message: { content } }, stopReason: stop }
      : { content, stop_reason: stop };
    const { message, finish_reason } = completion(route, data).choices[0];
    if (!visible && message.content) yield chunk({ content: message.content });
    if (message.tool_calls)
      yield chunk({
        tool_calls: message.tool_calls.map((call: Wire, index: number) => ({
          ...call,
          index,
        })),
        bedrock_replay: message.bedrock_replay,
      });
    yield chunk({}, finish_reason);
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
