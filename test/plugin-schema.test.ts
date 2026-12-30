/** @jest-environment node */

import { jest } from "@jest/globals";
import { fetchPluginSchema } from "../app/utils/plugin-schema";

describe("plugin schema loading", () => {
  const url = "https://schemas.example.test/openapi.yaml";
  const fetchMock = jest.fn<typeof fetch>();

  beforeEach(() => {
    jest.spyOn(global, "fetch").mockImplementation(fetchMock);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fetchMock.mockReset();
  });

  test.each(['{"openapi":"3.0.0"}', "openapi: 3.0.0\n"])(
    "loads schema content directly from the supplied URL",
    async (content) => {
      fetchMock.mockResolvedValue(new Response(content));

      await expect(fetchPluginSchema(url)).resolves.toBe(content);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(url);
    },
  );

  test("reports a browser fetch failure without retrying through a proxy", async () => {
    const error = new TypeError("Failed to fetch");
    fetchMock.mockRejectedValue(error);

    await expect(fetchPluginSchema(url)).rejects.toBe(error);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(url);
  });

  test("rejects HTTP errors instead of importing the error body", async () => {
    fetchMock.mockResolvedValue(new Response("Not found", { status: 404 }));

    await expect(fetchPluginSchema(url)).rejects.toThrow(
      "Failed to load plugin schema",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
