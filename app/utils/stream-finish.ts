/**
 * OpenAI-compatible streams set `finish_reason: "length"` on the last chunk
 * (often with an empty delta). Anthropic sets `stop_reason: "max_tokens"`
 * on the message_delta event, or on the message for a non-stream response.
 * Either one means the reply hit the token cap and should not look finished.
 */
export function isTruncatedFinishChunk(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== "object") return false;
  const chunk = parsed as {
    choices?: Array<{ finish_reason?: string | null }>;
    delta?: { stop_reason?: string | null };
    stop_reason?: string | null;
  };
  if (chunk.choices?.[0]?.finish_reason === "length") return true;
  if (chunk.delta?.stop_reason === "max_tokens") return true;
  if (chunk.stop_reason === "max_tokens") return true;
  return false;
}

export function observeStreamChunk(
  state: { truncated: boolean },
  text: string,
) {
  try {
    if (isTruncatedFinishChunk(JSON.parse(text))) state.truncated = true;
  } catch {
    // parseSSE reports malformed chunks.
  }
}

/** An empty body is an error unless the model stopped because it ran out of tokens. */
export function shouldReportEmptyResponse(text: string, truncated: boolean) {
  return text.length === 0 && !truncated;
}
