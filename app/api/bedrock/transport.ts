import { bedrockChat, bedrockStream } from "./client";
import type { BedrockConfig } from "./target";
import type { Wire } from "./request";
import { InvalidReply } from "./reply";

/** Return the same JSON or SSE shape consumed by a Chat Completions client. */
export async function bedrockResponse(
  config: BedrockConfig,
  input: Wire,
  signal?: AbortSignal,
): Promise<Response> {
  if (!input.stream) {
    return Response.json(await bedrockChat(config, input, signal), {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });

  const encoder = new TextEncoder();
  const stream = bedrockStream(config, input, controller.signal);
  const release = () => signal?.removeEventListener("abort", abort);
  const encode = (item: Wire) =>
    encoder.encode("data: " + JSON.stringify(item) + "\n\n");

  // Open the upstream before sending a successful status to the client.
  const first = await stream.next().catch((error) => {
    release();
    throw error;
  });
  return new Response(
    new ReadableStream<Uint8Array>({
      start(output) {
        if (!first.done) output.enqueue(encode(first.value));
      },
      async pull(output) {
        try {
          const next = await stream.next();
          if (!next.done) {
            output.enqueue(encode(next.value));
            return;
          }
          output.enqueue(encoder.encode("data: [DONE]\n\n"));
          output.close();
          release();
        } catch (error) {
          release();
          output.enqueue(
            encode({
              error: {
                message:
                  error instanceof InvalidReply
                    ? error.message
                    : "Interrupted Bedrock stream",
              },
            }),
          );
          output.close();
        }
      },
      async cancel() {
        abort();
        release();
        await stream.return(undefined);
      },
    }),
    {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    },
  );
}
