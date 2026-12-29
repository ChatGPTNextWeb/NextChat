import type { Route } from "./target";
import type { Wire } from "./request";
import { validateToolCalls } from "../../bedrock";

// Only fixed, non-sensitive protocol errors may cross the proxy boundary.
export class InvalidReply extends Error {}

export function finishReason(reason: string | undefined, tools: boolean) {
  switch (reason) {
    case "tool_calls":
    case "tool_use":
      if (tools) return "tool_calls";
      break;
    case "end_turn":
    case "stop_sequence":
    case "stop":
      if (!tools) return "stop";
      break;
    case "max_tokens":
    case "max_output_tokens":
    case "model_context_window_exceeded":
    case "length":
      return "length";
    case "guardrail_intervened":
    case "refusal":
    case "content_filter":
    case "content_filtered":
      return "content_filter";
  }
  throw new InvalidReply("Missing or invalid Bedrock finish reason");
}

export function usage(data: Wire = {}) {
  const input = data.prompt_tokens_details ?? data.input_tokens_details ?? {};
  const output =
    data.completion_tokens_details ?? data.output_tokens_details ?? {};
  const read = data.cacheReadInputTokens ?? data.cache_read_input_tokens ?? 0;
  const write =
    data.cacheWriteInputTokens ?? data.cache_creation_input_tokens ?? 0;
  const answer =
    data.outputTokens ?? data.output_tokens ?? data.completion_tokens ?? 0;
  const raw = data.inputTokens ?? data.input_tokens ?? data.prompt_tokens ?? 0;
  // Converse and Messages have separate counters. OpenAI input includes cache hits.
  const prompt =
    data.totalTokens != null ? data.totalTokens - answer : raw + read + write;
  return {
    prompt_tokens: prompt,
    completion_tokens: answer,
    total_tokens: prompt + answer,
    ...(read || write || Object.keys(input).length
      ? {
          prompt_tokens_details: {
            ...input,
            ...(read && { cached_tokens: read }),
            ...(write && { cache_write_tokens: write }),
          },
        }
      : {}),
    ...(Object.keys(output).length
      ? { completion_tokens_details: output }
      : {}),
  };
}

export function toolCall(id: string, name: string, args: string) {
  return { id, type: "function", function: { name, arguments: args } };
}

export function responsesStop(data: Wire, tools: boolean): string {
  if (data.status === "completed") return tools ? "tool_calls" : "stop";
  if (data.status === "incomplete")
    return data.incomplete_details?.reason === "content_filter"
      ? "content_filter"
      : "length";
  throw new InvalidReply("Bedrock Responses did not complete");
}

// Retain only a possible delimiter, never an entire private reasoning block.
export class AnswerFilter {
  private state: "prefix" | "hidden" | "answer";
  private pending = "";
  private stripped = false;
  constructor(route: Route) {
    this.state =
      route.runtime &&
      route.api === "chat" &&
      route.model.startsWith("openai.gpt-oss-")
        ? "prefix"
        : "answer";
  }

  push(text: string): string {
    if (this.state === "answer") return text;
    const open = "<reasoning>";
    const close = "</reasoning>";
    let value = this.pending + text;
    this.pending = "";
    while (true) {
      if (this.state === "hidden") {
        const end = value.indexOf(close);
        if (end < 0) {
          this.pending = value.slice(1 - close.length);
          return "";
        }
        value = value.slice(end + close.length);
        this.stripped = true;
        this.state = "prefix";
      }
      const start = value.trimStart();
      if (open.startsWith(start) && start !== open) {
        this.pending = this.stripped ? start : value;
        return "";
      }
      if (!start.startsWith(open)) {
        this.state = "answer";
        return this.stripped ? start : value;
      }
      value = start.slice(open.length);
      this.state = "hidden";
    }
  }

  finish(reason: string) {
    if (
      this.state === "hidden" &&
      reason !== "length" &&
      reason !== "content_filter"
    )
      throw new InvalidReply("Incomplete Bedrock reasoning block");
    return this.state === "prefix" ? this.pending : "";
  }
}

export function completion(route: Route, data: Wire): Wire {
  if (data.error) throw new InvalidReply("Bedrock returned an error");
  if (route.api === "chat") {
    const choice = data.choices?.[0];
    const msg = choice?.message;
    if (!msg) throw new InvalidReply("Missing Bedrock message");
    const reason = finishReason(choice.finish_reason, !!msg.tool_calls?.length);
    choice.finish_reason = reason;
    if (reason === "tool_calls") validateToolCalls(msg.tool_calls);
    else delete msg.tool_calls;
    if (typeof msg.content === "string") {
      const filter = new AnswerFilter(route);
      msg.content = filter.push(msg.content) + filter.finish(reason);
    }
    return data;
  }

  let blocks: Wire[];
  const responses = route.api === "responses";
  const converse = route.api === "converse" || route.nova;
  if (responses) blocks = data.output;
  else if (converse) blocks = data.output.message.content;
  else blocks = data.content;

  const calls = [];
  let content = "";
  for (const block of blocks) {
    if (block.type === "message") {
      for (const part of block.content)
        content += part.text ?? part.refusal ?? "";
    } else if (block.type === "function_call") {
      calls.push(toolCall(block.call_id, block.name, block.arguments));
    } else if (block.type === "tool_use") {
      calls.push(toolCall(block.id, block.name, JSON.stringify(block.input)));
    } else if (block.toolUse) {
      const call = block.toolUse;
      calls.push(
        toolCall(call.toolUseId, call.name, JSON.stringify(call.input)),
      );
    } else if (block.text) content += block.text;
  }
  const tools = calls.length > 0;
  const stop = responses
    ? responsesStop(data, tools)
    : converse
    ? data.stopReason
    : data.stop_reason;
  const finish = finishReason(stop, tools);
  if (finish === "tool_calls") validateToolCalls(calls);
  const replay =
    tools &&
    blocks.some(
      (b) =>
        b.reasoningContent ||
        ["thinking", "redacted_thinking", "reasoning"].includes(b.type),
    );
  const message = {
    role: "assistant",
    content,
    ...(finish === "tool_calls" && {
      tool_calls: calls,
      ...(replay && { bedrock_replay: blocks }),
    }),
  };
  return {
    id: data.id ?? "bedrock",
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: route.model,
    usage: usage(data.usage),
    choices: [{ index: 0, message, finish_reason: finish }],
  };
}
