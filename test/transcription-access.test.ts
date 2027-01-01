let useAccessStore: typeof import("../app/store/access").useAccessStore;

beforeAll(async () => {
  await import("../app/client/api");
  ({ useAccessStore } = await import("../app/store/access"));
});

describe("transcription access config", () => {
  test("starts disabled without a transcription credential in the access store", () => {
    expect(useAccessStore.getState().transcriptionEnabled).toBe(false);
    expect(useAccessStore.getState()).not.toHaveProperty("transcriptionApiKey");
  });
});
