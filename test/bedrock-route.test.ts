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
  global.fetch = upstream
    .mockReset()
    .mockImplementation(async () =>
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
