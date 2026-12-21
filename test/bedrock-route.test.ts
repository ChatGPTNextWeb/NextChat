/** @jest-environment node */
import { jest } from "@jest/globals";
import { BEDROCK_MODELS } from "../app/bedrock";

let POST: typeof import("../app/api/bedrock/route").POST;
const originalEnv = process.env;
const originalFetch = global.fetch;

beforeAll(async () => {
  process.env = { ...originalEnv, CODE: "fixture-code" };
  ({ POST } = await import("../app/api/bedrock/route"));
});

const upstream = jest.fn<typeof fetch>();
beforeEach(() => {
  process.env = {
    ...originalEnv,
    BEDROCK_AUTH: "key",
    AWS_BEARER_TOKEN_BEDROCK: "server-key",
    AWS_REGION: "us-east-1",
    OPENAI_API_KEY: "other-secret",
    CODE: "fixture-code",
  };
  global.fetch = upstream.mockReset().mockImplementation(async () =>
    Response.json({
      output: { message: { content: [{ text: "OK" }] } },
      stopReason: "end_turn",
    }),
  );
});
afterEach(() => {
  jest.restoreAllMocks();
  process.env = originalEnv;
  global.fetch = originalFetch;
});

function send(token = "", changes: Record<string, unknown> = {}) {
  return POST(
    new Request("http://localhost/api/bedrock", {
      method: "POST",
      headers: token ? { Authorization: "Bearer " + token } : {},
      body: JSON.stringify({
        model: BEDROCK_MODELS[0],
        messages: [{ role: "user", content: "test" }],
        ...changes,
      }),
    }),
  );
}

test("server credentials require the NextChat access code and logs contain no keys", async () => {
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  expect((await send()).status).toBe(401);
  expect((await send("nk-wrong")).status).toBe(401);
  expect(upstream).not.toHaveBeenCalled();
  expect((await send("nk-fixture-code")).status).toBe(200);
  const headers = new Headers(upstream.mock.calls[0][1]?.headers);
  expect(headers.get("authorization")).toBe("Bearer server-key");
  expect(JSON.stringify(log.mock.calls)).not.toMatch(
    /fixture-code|server-key|other-secret/,
  );
});

test("a rejected user key never falls back to the server role", async () => {
  process.env.BEDROCK_AUTH = "iam";
  upstream.mockResolvedValueOnce(
    new Response("private detail", { status: 403 }),
  );
  const response = await send("personal-key");
  expect(response.status).toBe(403);
  expect(await response.text()).not.toContain("private detail");
  expect(upstream).toHaveBeenCalledTimes(1);
  expect(
    new Headers(upstream.mock.calls[0][1]?.headers).get("authorization"),
  ).toBe("Bearer personal-key");
});

test("honors disabled user keys, malformed hosts, and model exclusions", async () => {
  process.env.HIDE_USER_API_KEY = "1";
  expect((await send("personal-key")).status).toBe(401);
  expect(
    (await send("nk-fixture-code", { region: "malicious.invalid" })).status,
  ).toBe(400);
  expect(
    (
      await send("nk-fixture-code", {
        model: "mantle/invoke/anthropic.example",
      })
    ).status,
  ).toBe(400);
  process.env.CUSTOM_MODELS = "-all";
  expect((await send("nk-fixture-code")).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
});

test("the ambient role and environment token alone do not enable a public proxy", async () => {
  delete process.env.BEDROCK_AUTH;
  expect((await send("nk-fixture-code")).status).toBe(401);
  expect(upstream).not.toHaveBeenCalled();
});

test("catalog responses use the same service/API prefix as chat", async () => {
  upstream.mockResolvedValueOnce(
    Response.json({ data: [{ id: "anthropic.claude-foo" }] }),
  );
  const result = await send("personal-key", {
    action: "models",
    service: "mantle",
    region: "us-west-2",
  });
  expect(await result.json()).toEqual({
    models: ["mantle/messages/anthropic.claude-foo"],
  });
  expect(upstream.mock.calls[0][0]).toBe(
    "https://bedrock-mantle.us-west-2.api.aws/v1/models",
  );
});

test("an interrupted stream with arguments never yields an executable tool", async () => {
  const { readBedrockTurn } = await import(
    "../app/client/platforms/bedrock-turn"
  );
  const call = {
    id: "a",
    index: 0,
    function: { name: "locate", arguments: "{}" },
  };
  const data =
    "data: " +
    JSON.stringify({ choices: [{ delta: { tool_calls: [call] } }] }) +
    "\n\n";
  await expect(
    readBedrockTurn(new Response(data), true, () => {}),
  ).rejects.toThrow("Interrupted");
  await expect(
    readBedrockTurn(new Response(data + "data: [DONE]\n\n"), true, () => {}),
  ).rejects.toThrow("Incomplete");
});

test("permits preflight and POST only from configured static sites or the same origin", async () => {
  const { OPTIONS } = await import("../app/api/bedrock/route");
  process.env.BEDROCK_ALLOWED_ORIGINS =
    "https://other.example, https://chat.example";
  for (const origin of [
    "https://chat.example",
    "http://localhost",
    "https://chat.example.invalid",
    "null",
  ]) {
    const allowed = ["https://chat.example", "http://localhost"].includes(
      origin,
    );
    const req = (method: string) =>
      new Request("http://localhost/api/bedrock", {
        method,
        headers: {
          Origin: origin,
          Authorization: "Bearer personal-key",
          "Content-Type": "application/json",
        },
        body:
          method === "POST"
            ? JSON.stringify({ model: BEDROCK_MODELS[0], messages: [] })
            : undefined,
      });
    const preflight = OPTIONS(req("OPTIONS"));
    expect(preflight.status).toBe(allowed ? 204 : 403);
    if (allowed)
      expect(preflight.headers.get("Access-Control-Allow-Headers")).toMatch(
        /Authorization/,
      );
    const response = await POST(req("POST"));
    expect(response.status).toBe(allowed ? 200 : 403);
    for (const r of [preflight, response])
      expect(r.headers.get("Access-Control-Allow-Origin")).toBe(
        allowed ? origin : null,
      );
  }
  expect(upstream).toHaveBeenCalledTimes(2);
});

test.each([
  "runtime/responses/openai.gpt-oss-20b-1:0",
  "runtime/invoke/arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/abcdefgh1234",
  "runtime/invoke/arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.openai.gpt-oss-20b-1:0",
])(
  "rejects incompatible manual selection %s before inference",
  async (model) => {
    expect((await send("nk-fixture-code", { model })).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  },
);

test.each([
  ["request-marker", "request-marker"],
  ["untrusted / text", null],
])("sanitizes AWS error IDs", async (id, expected) => {
  upstream.mockResolvedValueOnce(
    new Response("sensitive", {
      status: 429,
      headers: { "x-amzn-requestid": id!, "x-other": "sensitive" },
    }),
  );
  const response = await send("personal-key");
  expect(response.headers.get("x-amzn-requestid")).toBe(expected);
  const text = await response.text();
  expect(text).not.toMatch(/sensitive|untrusted/);
  if (expected) expect(text).toContain(expected);
});

const list = () =>
  send("personal-key", { action: "models", service: "runtime" }).then((r) =>
    r.json(),
  );
const foundation = () =>
  Response.json({
    modelSummaries: [
      { modelId: "base", inferenceTypesSupported: ["ON_DEMAND"] },
      {
        modelId: "anthropic.claude-haiku-4-5-20251001-v1:0",
        inferenceTypesSupported: ["INFERENCE_PROFILE"],
      },
    ],
  });
const page = (nextToken?: string) =>
  Response.json({
    inferenceProfileSummaries: [
      { inferenceProfileId: "us.openai.gpt-5.4", status: "ACTIVE" },
      { inferenceProfileId: "us.disabled", status: "INACTIVE" },
    ],
    nextToken,
  });

test.each([403, 500])(
  "keeps callable models and reports profile HTTP %i",
  async (status) => {
    upstream
      .mockResolvedValueOnce(foundation())
      .mockResolvedValueOnce(page("two"))
      .mockResolvedValueOnce(
        new Response(null, {
          status,
          headers: { "x-amzn-requestid": "request-42" },
        }),
      );
    const result = await list();
    expect(result.models).toEqual([
      "runtime/converse/base",
      "runtime/chat/us.openai.gpt-5.4",
      "runtime/responses/us.openai.gpt-5.4",
    ]);
    expect(result.warning).toContain(String(status));
    expect(result.warning).toContain("request-42");
    upstream.mockResolvedValueOnce(foundation()).mockResolvedValueOnce(page());
    expect((await list()).warning).toBeUndefined();
  },
);

test.each([true, false])(
  "bounds profile pagination with repeated tokens %s",
  async (repeat) => {
    let n = 0;
    upstream
      .mockResolvedValueOnce(foundation())
      .mockImplementation(async () => {
        if (++n > 20) throw Error("exceeded expected page count");
        return page(repeat ? "same" : String(n));
      });
    const result = await list();
    expect(result.warning).toContain("pagination");
    expect(n).toBe(repeat ? 2 : 20);
    expect(result.models).toContain("runtime/converse/base");
  },
);

test.each([
  { model: BEDROCK_MODELS[3], max_tokens: 8 },
  { model: BEDROCK_MODELS[3], stop: ["end"] },
  { model: BEDROCK_MODELS[4], temperature: 0, top_p: 0.7 },
])("rejects explicit options that cannot be represented", async (options) => {
  expect((await send("personal-key", options)).status).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
});
