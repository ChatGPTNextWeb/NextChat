// SSE events may span multiple data lines, byte reads and UTF-8 sequences.
export async function* bedrockEvents(source: AsyncIterable<Uint8Array>) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const limit = 8 * 1024 * 1024;
  let pending = "";
  let fields: string[] = [];
  let size = 0;
  for await (const bytes of source) {
    const lines = (pending + decoder.decode(bytes, { stream: true })).split(
      "\n",
    );
    pending = lines.pop() ?? "";
    for (let line of lines) {
      if (line.endsWith("\r")) line = line.slice(0, -1);
      size += line.length + 1;
      if (size > limit) throw new Error("Bedrock SSE event too large");
      if (!line) {
        if (fields.length) yield fields.join("\n");
        fields = [];
        size = 0;
      } else if (line === "data" || line.startsWith("data:")) {
        fields.push(line.slice(5).replace(/^ /, ""));
      }
    }
    if (pending.length + size > limit)
      throw new Error("Bedrock SSE event too large");
  }
  if (pending || fields.length || decoder.decode())
    throw new Error("Interrupted Bedrock stream");
}
