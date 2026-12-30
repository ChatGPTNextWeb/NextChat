import { protofaceEndpoint } from "../app/utils/protoface";
import { DEFAULT_MODELS, ServiceProvider } from "../app/constant";
import { isVisionModel } from "../app/utils";

describe("Protoface", () => {
  test.each([
    [
      "https://llm.protoface.com/v1",
      "v1/chat/completions",
      "https://llm.protoface.com/v1/chat/completions",
    ],
    [
      "https://llm.protoface.com/v1/",
      "/v1/models",
      "https://llm.protoface.com/v1/models",
    ],
    [
      "https://llm.protoface.com",
      "v1/models",
      "https://llm.protoface.com/v1/models",
    ],
    [
      "llm.protoface.com/v1",
      "v1/models",
      "https://llm.protoface.com/v1/models",
    ],
    ["/api/protoface", "v1/models", "/api/protoface/v1/models"],
  ])("joins %s and %s", (base, path, expected) => {
    expect(protofaceEndpoint(base, path)).toBe(expected);
  });

  test("keeps exact model IDs associated with Protoface", () => {
    const models = DEFAULT_MODELS.filter(
      (model) => model.provider.providerName === ServiceProvider.Protoface,
    );
    expect(models.map((model) => model.name)).toEqual([
      "deepseek/deepseek-v4.1-flash-1214",
      "moonshotai/kimi-k3.1-pro",
      "z-ai/glm-5.3",
      "z-ai/glm-5.3-flash",
    ]);
  });

  test("recognizes image-capable catalog models without enabling GLM 5.3 vision", () => {
    expect(isVisionModel("deepseek/deepseek-v4.1-flash-1214")).toBe(true);
    expect(isVisionModel("moonshotai/kimi-k3.1-pro")).toBe(true);
    expect(isVisionModel("z-ai/glm-5.3-flash")).toBe(true);
    expect(isVisionModel("z-ai/glm-5.3")).toBe(false);
  });
});
