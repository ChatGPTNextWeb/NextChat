/** @jest-environment node */

import { jest } from "@jest/globals";
import { NextRequest } from "next/server";
import { STORAGE_KEY, internalAllowedWebDavEndpoints } from "../app/constant";

jest.unstable_mockModule("@/app/config/server", () => ({
  getServerSideConfig: () => ({
    allowedWebDavEndpoints: [
      "not a URL",
      "https://dav.example.test/dav/",
      "https://custom.example.test:8443/dav/",
      "http://legacy.example.test:8080/dav/",
    ],
  }),
}));

describe("WebDAV endpoint validation", () => {
  let route: typeof import("../app/api/webdav/[...path]/route");
  const fetchMock = jest.fn<typeof fetch>();

  beforeAll(async () => {
    route = await import("../app/api/webdav/[...path]/route");
  });

  beforeEach(() => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    jest.spyOn(global, "fetch").mockImplementation(fetchMock);
    jest.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fetchMock.mockReset();
  });

  function request(endpoint?: string, method = "GET") {
    const url = new URL("https://nextchat.example.test/api/webdav/backup");
    if (endpoint !== undefined) {
      url.searchParams.set("endpoint", endpoint);
    }
    return new NextRequest(url, { method });
  }

  const params = { path: [STORAGE_KEY, "backup.json"] };

  test.each(internalAllowedWebDavEndpoints)(
    "accepts the built-in endpoint %s",
    async (endpoint) => {
      const response = await route.GET(request(endpoint), { params });

      expect(response.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  test.each([
    "https://dav.example.test/dav/",
    "https://dav.example.test:443/dav/",
    "https://dav.example.test/dav/nested/",
    "https://custom.example.test:8443/dav/",
    "http://legacy.example.test:8080/dav/",
  ])("accepts the configured endpoint %s", async (endpoint) => {
    const response = await route.GET(request(endpoint), { params });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test.each([
    undefined,
    "",
    "not a URL",
    "http://dav.example.test/dav/",
    "https://dav.example.test:8443/dav/",
    "gopher://dav.example.test/dav/",
    "file://dav.example.test/dav/",
    "https://other.example.test/dav/",
    "https://dav.example.test/other/",
    "https://custom.example.test/dav/",
    "http://custom.example.test:8443/dav/",
    "https://legacy.example.test:8080/dav/",
  ])("rejects an unapproved endpoint %s before fetching", async (endpoint) => {
    const response = await route.GET(request(endpoint), { params });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: true,
      msg: "Invalid endpoint",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("also validates endpoints for PUT requests", async () => {
    const response = await route.PUT(
      request("https://dav.example.test:8443/dav/", "PUT"),
      { params },
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("preserves OPTIONS handling without an endpoint", async () => {
    const response = await route.OPTIONS(request(undefined, "OPTIONS"), {
      params,
    });

    expect(response.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
