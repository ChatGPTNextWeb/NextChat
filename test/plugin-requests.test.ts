import { jest } from "@jest/globals";
import type { AxiosAdapter } from "axios";
import { OpenAPIClientAxios } from "openapi-client-axios";
import type { Plugin } from "../app/store/plugin";

// Normalize the CommonJS default export for Jest's native ESM loader.
jest.unstable_mockModule("openapi-client-axios", () => ({
  default: OpenAPIClientAxios,
}));

describe("plugin requests", () => {
  const serverURL = "https://plugins.example.test/v1";
  let FunctionToolService: typeof import("../app/store/plugin").FunctionToolService;

  beforeAll(async () => {
    ({ FunctionToolService } = await import("../app/store/plugin"));
  });

  afterEach(() => {
    FunctionToolService.tools = {};
  });

  function plugin(overrides: Partial<Plugin> = {}): Plugin {
    return {
      id: "test-plugin",
      title: "Test plugin",
      version: "1.0.0",
      builtin: false,
      createdAt: 0,
      content: JSON.stringify({
        openapi: "3.0.0",
        info: { title: "Test plugin", version: "1.0.0" },
        servers: [{ url: serverURL }],
        paths: {
          "/status": {
            get: {
              operationId: "getStatus",
              responses: { "200": { description: "OK" } },
            },
          },
        },
      }),
      ...overrides,
    };
  }

  function createTool(overrides: Partial<Plugin> = {}) {
    const definition = plugin(overrides);
    FunctionToolService.add(definition);
    return FunctionToolService.get(definition.id);
  }

  test("sends operations directly to the schema's server", async () => {
    const tool = createTool();
    const adapter = jest.fn<AxiosAdapter>(async (config) => ({
      data: "OK",
      status: 200,
      statusText: "OK",
      headers: {},
      config,
    }));
    tool.api.axiosConfigDefaults.adapter = adapter;

    await tool.funcs.getStatus({});

    expect(adapter).toHaveBeenCalledTimes(1);
    const config = adapter.mock.calls[0][0];
    expect(config.baseURL).toBe(serverURL);
    expect(config.url).toBe("/status");
    expect(config.headers.has("X-Base-URL")).toBe(false);
    expect(config.headers.has("Authorization")).toBe(false);
  });

  test("preserves the plugin's own bearer credentials", () => {
    const tool = createTool({
      authType: "bearer",
      authToken: "plugin-test-token",
    });

    expect(tool.api.axiosConfigDefaults.baseURL).toBe(serverURL);
    expect(tool.api.axiosConfigDefaults.headers).toEqual({
      Authorization: "Bearer plugin-test-token",
    });
  });

  test("preserves custom plugin authentication headers", () => {
    const tool = createTool({
      authType: "custom",
      authHeader: "X-Plugin-Token",
      authToken: "plugin-test-token",
    });

    expect(tool.api.axiosConfigDefaults.baseURL).toBe(serverURL);
    expect(tool.api.axiosConfigDefaults.headers).toEqual({
      "X-Plugin-Token": "plugin-test-token",
    });
  });
});
