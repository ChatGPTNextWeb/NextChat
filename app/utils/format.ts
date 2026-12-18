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
  const decoder = new TextDecoder("utf-8");
  let buf = new TextEncoder().encode(s);
  while (buf.length > maxBytes) {
    // Prefer cutting at the last space within the limit so words stay
    // whole. The space stays in one of the chunks either way: callers
    // rejoin the chunks with join(""), so dropping it would corrupt
    // the data (this is how Upstash sync reassembles its payload).
    const space = buf.lastIndexOf(32, maxBytes);
    let i: number;
    if (space >= 0) {
      i = space < maxBytes ? space + 1 : space;
    } else {
      // No space within the limit (e.g. a long base64 image in synced
      // data): cut at the byte limit instead of emitting an oversized
      // chunk, backing off so a multi-byte character is never split.
      i = maxBytes;
      while (i > 0 && (buf[i] & 0xc0) === 0x80) i--;
      if (i === 0) {
        // maxBytes is smaller than one character; take the whole
        // character so we still make progress.
        i = 1;
        while (i < buf.length && (buf[i] & 0xc0) === 0x80) i++;
      }
    }
    yield decoder.decode(buf.slice(0, i));
    buf = buf.slice(i);
  }
  if (buf.length) {
    yield decoder.decode(buf);
  }
}
