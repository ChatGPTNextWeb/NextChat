/** @jest-environment node */

test("exposes the runtime input template through the config endpoint", async () => {
  const original = process.env.DEFAULT_INPUT_TEMPLATE;
  try {
    process.env.DEFAULT_INPUT_TEMPLATE = "Summarize: {{input}}";
    const { POST } = await import("../app/api/config/route");
    const response = await POST();
    expect(await response.json()).toMatchObject({
      defaultInputTemplate: "Summarize: {{input}}",
    });
  } finally {
    if (original === undefined) delete process.env.DEFAULT_INPUT_TEMPLATE;
    else process.env.DEFAULT_INPUT_TEMPLATE = original;
  }
});
