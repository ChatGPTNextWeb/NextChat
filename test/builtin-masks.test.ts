/** @jest-environment node */
import { jest } from "@jest/globals";

beforeEach(() => {
  jest.resetModules();
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test.each([
  ["HTTP error", new Response("{}", { status: 503 })],
  ["invalid JSON", new Response("{")],
])("retries a failed catalog load after %s", async (_, failure) => {
  const { loadBuiltinMasks, useBuiltinMaskStatus, BUILTIN_MASKS } =
    await import("../app/masks");
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(failure)
    .mockResolvedValueOnce(Response.json({ en: [{ name: "Example" }] }));

  await loadBuiltinMasks();
  expect(useBuiltinMaskStatus.getState()).toBe("error");
  expect(BUILTIN_MASKS).toHaveLength(0);

  await Promise.all([loadBuiltinMasks(), loadBuiltinMasks()]);
  expect(useBuiltinMaskStatus.getState()).toBe("ready");
  expect(BUILTIN_MASKS).toMatchObject([{ name: "Example", builtin: true }]);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("accepts an empty catalog without retrying", async () => {
  const { loadBuiltinMasks, useBuiltinMaskStatus, BUILTIN_MASKS } =
    await import("../app/masks");
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(Response.json({ cn: [], tw: [], en: [] }));

  await loadBuiltinMasks();
  await loadBuiltinMasks();

  expect(useBuiltinMaskStatus.getState()).toBe("ready");
  expect(BUILTIN_MASKS).toHaveLength(0);
  expect(fetch).toHaveBeenCalledTimes(1);
});
