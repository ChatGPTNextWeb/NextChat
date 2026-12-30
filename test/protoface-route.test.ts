/** @jest-environment node */
import { jest } from "@jest/globals";
import { NextRequest } from "next/server";
import { handle } from "../app/api/protoface";
import { getServerSideConfig } from "../app/config/server";

const model = "deepseek/deepseek-v4.1-flash-1214";
const originalEnv = { ...process.env };

describe("Protoface server route", () => {
  beforeEach(() => {
    process.env.PROTOFACE_API_KEY = "protoface-system-key";
    process.env.OPENAI_API_KEY = "other-system-key";
    process.env.PROTOFACE_URL = "https://llm.protoface.com/v1";
    delete process.env.CUSTOM_MODELS;
    delete process.env.HIDE_USER_API_KEY;
    global.fetch = jest.fn<typeof fetch>().mockResolvedValue(
      new Response("data: [DONE]\n\n", {
        headers: {
          "content-type": "text/event-stream",
          "www-authenticate": "Bearer",
        },
      }),
    );
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  function request(authorization?: string) {
    return new NextRequest(
      "https://nextchat.test/api/protoface/v1/chat/completions",
      {
        method: "POST",
        headers: authorization ? { Authorization: authorization } : {},
        body: JSON.stringify({
          model,
          stream: true,
          messages: [{ role: "user", content: "Hi" }],
        }),
      },
    );
  }

  test("does not log the Protoface server credential", () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(getServerSideConfig().protofaceApiKey).toBe(
        "protoface-system-key",
      );
      expect(JSON.stringify(log.mock.calls)).not.toContain(
        "protoface-system-key",
      );
    } finally {
      log.mockRestore();
    }
  });

  test("injects the Protoface server key and preserves the SSE response", async () => {
    const response = await handle(request(), {
      params: { path: ["v1", "chat", "completions"] },
    });
    expect(global.fetch).toHaveBeenCalledWith(
      "https://llm.protoface.com/v1/chat/completions",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer protoface-system-key",
        }),
      }),
    );
    expect(response.headers.get("www-authenticate")).toBeNull();
    expect(response.headers.get("X-Accel-Buffering")).toBe("no");
    expect(await response.text()).toBe("data: [DONE]\n\n");
  });

  test("keeps a user's Protoface key instead of substituting another provider key", async () => {
    await handle(request("Bearer protoface-user-key"), {
      params: { path: [] },
    });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer protoface-user-key",
        }),
      }),
    );
  });

  test("enforces disabled-model settings before making an API request", async () => {
    process.env.CUSTOM_MODELS = "-all";
    const response = await handle(request(), { params: { path: [] } });
    expect(response.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test.each([null, true, 42, "text", [], {}, { model: 42 }])(
    "rejects an invalid filtered chat payload (%j)",
    async (payload) => {
      process.env.CUSTOM_MODELS = "-all";
      const req = new NextRequest(
        "https://nextchat.test/api/protoface/v1/chat/completions",
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
      const response = await handle(req, { params: { path: [] } });
      expect(response.status).toBe(400);
      expect(global.fetch).not.toHaveBeenCalled();
    },
  );

  test("preserves API errors and status codes", async () => {
    global.fetch = jest
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("rate limited", { status: 429 }));
    const response = await handle(request(), { params: { path: [] } });
    expect(response.status).toBe(429);
    expect(await response.text()).toBe("rate limited");
  });

  test("restricts the proxy to supported chat and model endpoints", async () => {
    const response = await handle(
      new NextRequest("https://nextchat.test/api/protoface/v1/audio/speech"),
      { params: { path: [] } },
    );
    expect(response.status).toBe(404);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
