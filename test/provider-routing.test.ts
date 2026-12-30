/** @jest-environment node */

import { jest } from "@jest/globals";
import { NextRequest } from "next/server";

const providers = [
  ["azure", "azure"],
  ["google", "google"],
  ["anthropic", "anthropic"],
  ["baidu", "baidu"],
  ["bytedance", "bytedance"],
  ["alibaba", "alibaba"],
  ["moonshot", "moonshot"],
  ["stability", "stability"],
  ["iflytek", "iflytek"],
  ["deepseek", "deepseek"],
  ["xai", "xai"],
  ["chatglm", "glm"],
  ["siliconflow", "siliconflow"],
  ["openai", "openai"],
  ["302ai", "302ai"],
].map(([provider, moduleName]) => {
  const handler = jest.fn<(...args: unknown[]) => Promise<Response>>();
  jest.unstable_mockModule(`@/app/api/${moduleName}`, () => ({
    handle: handler,
  }));
  return { provider, handler };
});

describe("provider routing", () => {
  let route: typeof import("../app/api/[provider]/[...path]/route");
  const fetchMock = jest.fn<typeof fetch>();

  beforeAll(async () => {
    route = await import("../app/api/[provider]/[...path]/route");
  });

  beforeEach(() => {
    jest.spyOn(global, "fetch").mockImplementation(fetchMock);
    jest.spyOn(console, "log").mockImplementation(() => {});
    for (const { handler } of providers) {
      handler.mockReset();
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fetchMock.mockReset();
  });

  describe.each(["GET", "POST"] as const)("%s", (method) => {
    function request(provider: string) {
      return new NextRequest(
        `https://nextchat.example.test/api/${provider}/schema.json`,
        {
          method,
          headers: { "x-base-url": "https://schemas.example.test" },
        },
      );
    }

    test.each(["unsupported", "proxy", "OpenAI"])(
      "rejects the unknown provider %s without outbound requests",
      async (provider) => {
        const response = await route[method](request(provider), {
          params: { provider, path: ["schema.json"] },
        });

        expect(response.status).toBe(404);
        await expect(response.json()).resolves.toEqual({
          error: true,
          msg: "Unknown provider",
        });
        expect(fetchMock).not.toHaveBeenCalled();
        for (const { handler } of providers) {
          expect(handler).not.toHaveBeenCalled();
        }
      },
    );

    test.each(providers)(
      "preserves the dedicated handler for $provider",
      async ({ provider, handler }) => {
        const req = request(provider);
        const context = { params: { provider, path: ["schema.json"] } };
        const expectedResponse = new Response("provider response", {
          status: 202,
        });
        handler.mockResolvedValue(expectedResponse);

        const response = await route[method](req, context);

        expect(response).toBe(expectedResponse);
        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenCalledWith(req, context);
        for (const entry of providers) {
          if (entry.handler !== handler) {
            expect(entry.handler).not.toHaveBeenCalled();
          }
        }
        expect(fetchMock).not.toHaveBeenCalled();
      },
    );
  });
});
