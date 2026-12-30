export function prettyObject(msg: any) {
  const obj = msg;
  if (typeof msg !== "string") {
    msg = JSON.stringify(msg, null, "  ");
  }
  if (msg === "{}") {
    return obj.toString();
  }
  if (msg.startsWith("```json")) {
    return msg;
  }
  return ["```json", msg, "```"].join("\n");
}

export function* chunks(s: string, maxBytes = 1000 * 1000) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new RangeError("Chunk size must be a positive integer");
  }

  // Upstash rejoins the pieces with no separator. Keep every byte, including
  // spaces and a U+FEFF that happens to start a chunk.
  const bytes = new TextEncoder().encode(s);
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  let start = 0;
  while (start < bytes.length) {
    let end = Math.min(start + maxBytes, bytes.length);
    // Back up over UTF-8 continuation bytes to the next character's start.
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) {
      end--;
    }
    if (end === start) {
      throw new RangeError("Chunk size is too small for a UTF-8 character");
    }
    yield decoder.decode(bytes.subarray(start, end));
    start = end;
  }
}
