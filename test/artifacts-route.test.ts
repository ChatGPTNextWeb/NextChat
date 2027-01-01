/** @jest-environment node */

import { jest } from "@jest/globals";
import { NextRequest } from "next/server";

const config = {
  cloudflareAccountId: "test-account",
  cloudflareKVNamespaceId: "test-namespace",
  cloudflareKVApiKey: "test-token",
  cloudflareKVTTL: "0",
};

jest.unstable_mockModule("@/app/config/server", () => ({
  getServerSideConfig: () => config,
}));

describe("artifacts route id validation", () => {
  let route: typeof import("../app/api/artifacts/route");
  const fetchMock = jest.fn<typeof fetch>();

  beforeAll(async () => {
    route = await import("../app/api/artifacts/route");
  });

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("artifact body", { status: 200 }));
    jest.spyOn(global, "fetch").mockImplementation(fetchMock);
    jest.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function request(id?: string) {
    const url = new URL("https://nextchat.example.test/api/artifacts");
    if (id !== undefined) {
      url.searchParams.set("id", id);
    }
    return new NextRequest(url, { method: "GET" });
  }

  const validId = "0123456789abcdef0123456789abcdef";

  test.each([
    ["path traversal", "../../../../../../../user/tokens/verify"],
    ["encoded traversal", "%2e%2e%2f%2e%2e%2f%2e%2e%2fuser%2ftokens%2fverify"],
    ["short id", "abc123"],
    ["non-hex id", "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"],
    ["id with slash", "0123456789abcdef/../../user/tokens/verify"],
  ])("rejects %s without calling Cloudflare", async (_label, id) => {
    const response = await route.GET(request(id), {} as any);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: true,
      msg: "Invalid artifact id",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("rejects a missing id without calling Cloudflare", async () => {
    const response = await route.GET(request(), {} as any);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: true,
      msg: "Invalid artifact id",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("fetches the artifact for a valid md5 id", async () => {
    const response = await route.GET(request(validId), {} as any);

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("artifact body");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${config.cloudflareAccountId}/storage/kv/namespaces/${config.cloudflareKVNamespaceId}/values/${validId}`,
    );
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${config.cloudflareKVApiKey}`,
    );
  });
});
