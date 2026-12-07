import { jest } from "@jest/globals";

const origFetch = global.fetch;
global.fetch = jest.fn((url: any) => {
  const s = String(url ?? "");
  const data = s.includes("prompts") ? { en: [], tw: [], cn: [] } : [];
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
    headers: new Headers(),
  } as unknown as Response);
});

const { mergeAppState, mergeWithUpdate } = await import("../app/utils/sync");
const { StoreKey } = await import("../app/constant");

afterAll(() => {
  global.fetch = origFetch;
});

describe("mergeWithUpdate", () => {
  test("prefers remote values when remoteState.lastUpdateTime is newer", () => {
    type State = { lastUpdateTime?: number; model: string; nested: { a: string; localOnly?: boolean; remoteOnly?: boolean } };
    const localState: State = {
      lastUpdateTime: 100,
      model: "old-local-model",
      nested: { a: "old-a", localOnly: true },
    };
    const remoteState: State = {
      lastUpdateTime: 200,
      model: "new-remote-model",
      nested: { a: "new-a", remoteOnly: true },
    };

    const merged = mergeWithUpdate(localState, remoteState);

    expect(merged.model).toBe("new-remote-model");
    expect(merged.lastUpdateTime).toBe(200);
    expect(merged.nested).toEqual({
      a: "new-a",
      localOnly: true,
      remoteOnly: true,
    });
  });

  test("prefers local values when localState.lastUpdateTime is newer or equal", () => {
    type State = { lastUpdateTime?: number; model: string; nested: { a: string; localOnly?: boolean; remoteOnly?: boolean } };
    const localState: State = {
      lastUpdateTime: 300,
      model: "new-local-model",
      nested: { a: "new-a", localOnly: true },
    };
    const remoteState: State = {
      lastUpdateTime: 200,
      model: "old-remote-model",
      nested: { a: "old-a", remoteOnly: true },
    };

    const merged = mergeWithUpdate(localState, remoteState);

    expect(merged.model).toBe("new-local-model");
    expect(merged.lastUpdateTime).toBe(300);
    expect(merged.nested).toEqual({
      a: "new-a",
      localOnly: true,
      remoteOnly: true,
    });
  });
});

describe("mergeAppState", () => {
  test("persists merged Config and Access state onto returned localState", () => {
    const localState: any = {
      [StoreKey.Chat]: { sessions: [] },
      [StoreKey.Prompt]: { prompts: {} },
      [StoreKey.Mask]: { masks: {} },
      [StoreKey.Config]: {
        lastUpdateTime: 100,
        modelConfig: { model: "gpt-3.5-turbo" },
      },
      [StoreKey.Access]: {
        lastUpdateTime: 100,
        accessCode: "old-code",
      },
    };
    const remoteState: any = {
      [StoreKey.Chat]: { sessions: [] },
      [StoreKey.Prompt]: { prompts: {} },
      [StoreKey.Mask]: { masks: {} },
      [StoreKey.Config]: {
        lastUpdateTime: 200,
        modelConfig: { model: "gpt-4o" },
      },
      [StoreKey.Access]: {
        lastUpdateTime: 200,
        accessCode: "new-code",
      },
    };

    const merged = mergeAppState(localState, remoteState);

    expect(merged[StoreKey.Config].modelConfig.model).toBe("gpt-4o");
    expect(merged[StoreKey.Config].lastUpdateTime).toBe(200);
    expect(merged[StoreKey.Access].accessCode).toBe("new-code");
    expect(merged[StoreKey.Access].lastUpdateTime).toBe(200);
  });
});
