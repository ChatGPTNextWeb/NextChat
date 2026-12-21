/** Opt-in, billable synthetic test of the same Next.js handler as the app. */
import { POST } from "../app/api/bedrock/route";
import type { Wire } from "../app/api/bedrock/request";
import { readBedrockTurn } from "../app/client/platforms/bedrock-turn";

async function readCompletion(response: Response, stream: boolean) {
  if (!response.ok)
    throw new Error("Bedrock proxy failed (HTTP " + response.status + ")");
  return readBedrockTurn(response, stream, () => {});
}

async function run() {
  const [service, api] = (process.env.BEDROCK_TEST_SURFACE ?? "").split("-");
  const mode = process.env.BEDROCK_TEST_MODE ?? "text";
  const model = process.env.BEDROCK_TEST_MODEL;
  const stream = process.env.BEDROCK_TEST_STREAM === "1";
  const key = process.env.AWS_BEARER_TOKEN_BEDROCK;
  process.env.BEDROCK_AUTH = key ? "key" : "iam";
  if (
    !model ||
    !["runtime", "mantle"].includes(service) ||
    !["chat", "responses", "messages", "converse", "invoke"].includes(api)
  ) {
    throw new Error("Select a service, API and model");
  }
  const send = (body: Wire) =>
    POST(
      new Request("http://localhost/api/bedrock", {
        method: "POST",
        signal: AbortSignal.timeout(45000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, region: "us-east-1" }),
      }),
    );
  if (mode === "list") {
    const response = await send({ action: "models", service });
    if (
      !response.ok ||
      !(await response.json()).models.includes(
        service + "/" + api + "/" + model,
      )
    )
      throw new Error("Model missing from catalog");
    return;
  }
  const roundTrip = mode === "roundtrip";
  const input: Wire = {
    model: service + "/" + api + "/" + model,
    max_tokens: roundTrip
      ? 1024
      : mode === "tool" && ["chat", "responses"].includes(api)
      ? 512
      : 128,
    messages: [{ role: "user", content: "Reply only OK." }],
  };
  if (mode === "tool" || roundTrip) {
    input.messages[0].content = roundTrip
      ? 'Call locate once with {"city":"Paris"}. Reply with the exact marker it returns.'
      : 'Call the locate tool once with {"city":"Paris"}. Do not answer in words.';
    input.tools = [
      {
        type: "function",
        function: {
          name: "locate",
          description: "Locate a city",
          parameters: {
            type: "object",
            properties: { city: { type: "string" } },
            required: ["city"],
          },
        },
      },
    ];
  } else if (mode === "image") {
    const png =
      "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAQUlEQVR4nO3OQQ0AMBAEofNvupWx8yBBAHf3YvYDISEhoZj9QEhISChmPxASEhKK2Q+EhISEYvYDISEhoZj9oB368AX3eWaj93YAAAAASUVORK5CYII=";
    input.messages[0].content = [
      { type: "text", text: "Reply in one word with the main color shown." },
      { type: "image_url", image_url: { url: "data:image/png;base64," + png } },
    ];
  }
  const result = await readCompletion(await send({ ...input, stream }), stream);
  if (mode === "tool" || roundTrip) {
    const call = result.calls[0];
    if (
      result.calls.length !== 1 ||
      call.function.name !== "locate" ||
      JSON.parse(call.function.arguments).city !== "Paris"
    )
      throw new Error("Unexpected tool call");
    if (roundTrip) {
      const marker = "LABEL-5KV82";
      input.messages.push(
        {
          role: "assistant",
          content: result.content,
          tool_calls: result.calls,
          bedrock_replay: result.replay,
        },
        { role: "tool", tool_call_id: call.id, content: marker },
      );
      const answer = await readCompletion(
        await send({ ...input, stream }),
        stream,
      );
      if (answer.calls.length || !answer.content.includes(marker))
        throw new Error("Missing tool result");
    }
  } else {
    const answer = result.content.toLowerCase();
    if (stream && !answer) throw new Error("Missing streamed text");
    if (
      !answer.includes(mode === "image" ? "blue" : "ok") ||
      answer.includes("<reasoning>")
    )
      throw new Error("Unexpected answer");
  }
}

run()
  .then(() => console.log("Bedrock check passed"))
  .catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Bedrock request failed",
    );
    process.exitCode = 1;
  });
