// cut the store's deep import chain (client/api → ESM-only deps):
// mergeAppState operates purely on its arguments, so stub the stores.
jest.mock("../app/store", () => ({
  useChatStore: { getState: () => ({}), setState: () => {} },
  useAccessStore: { getState: () => ({}), setState: () => {} },
  useAppConfig: { getState: () => ({}), setState: () => {} },
  useMaskStore: { getState: () => ({}), setState: () => {} },
  usePromptStore: { getState: () => ({}), setState: () => {} },
}));
jest.mock("../app/store/chat", () => ({ useChatStore: { getState: () => ({}), setState: () => {} } }));
jest.mock("../app/store/mask", () => ({ useMaskStore: { getState: () => ({}), setState: () => {} } }));
jest.mock("../app/store/prompt", () => ({ usePromptStore: { getState: () => ({}), setState: () => {} } }));
jest.mock("../app/store/access", () => ({ useAccessStore: { getState: () => ({}), setState: () => {} } }));
jest.mock("../app/store/config", () => ({ useAppConfig: { getState: () => ({}), setState: () => {} } }));
jest.mock("nanoid", () => ({ nanoid: () => "test-id" }));
jest.mock("lodash-es/mapKeys", () => ({ default: (o: unknown, f: unknown) => o }));

import { mergeAppState } from "../app/utils/sync";
import { StoreKey } from "../app/constant";
import type { ChatSession } from "../app/store/chat";

function makeSession(
  id: string,
  lastUpdate: number,
  messages: { id: string; date: string; role: string; content: string }[],
): ChatSession {
  return {
    id,
    topic: "topic",
    memoryPrompt: "",
    messages: messages as ChatSession["messages"],
    stat: {},
    lastUpdate,
    lastSummarizeIndex: 0,
    mask: { id: "mock", name: "mock", avatar: "mock", context: [], syncGlobalConfig: true },
  } as unknown as ChatSession;
}

describe("sync chat merge", () => {
  test("merging new remote messages updates the session's lastUpdate", () => {
    const t0 = Date.parse("2026-01-01T10:00:00Z");
    const t1 = Date.parse("2026-01-01T11:00:00Z");
    const localState = {
      [StoreKey.Chat]: {
        sessions: [
          makeSession("a", t0, [
            { id: "m1", date: new Date(t0).toLocaleString(), role: "user", content: "hi" },
          ]),
        ],
      },
    };
    const remoteState = {
      [StoreKey.Chat]: {
        sessions: [
          makeSession("a", t1, [
            { id: "m1", date: new Date(t0).toLocaleString(), role: "user", content: "hi" },
            { id: "m2", date: new Date(t1).toLocaleString(), role: "assistant", content: "hello" },
          ]),
        ],
      },
    };

    mergeAppState(localState as never, remoteState as never);

    const merged = (localState as any)[StoreKey.Chat].sessions[0] as ChatSession;
    expect(merged.messages).toHaveLength(2);
    expect(merged.lastUpdate).toBeGreaterThanOrEqual(t1);
  });

  test("an unparseable merged date does not poison lastUpdate into NaN", () => {
    const t0 = Date.parse("2026-01-01T10:00:00Z");
    const t1 = Date.parse("2026-01-01T11:00:00Z");
    const localState = {
      [StoreKey.Chat]: {
        sessions: [
          makeSession("a", t0, [
            { id: "m1", date: new Date(t0).toLocaleString(), role: "user", content: "hi" },
          ]),
        ],
      },
    };
    const remoteState = {
      [StoreKey.Chat]: {
        sessions: [
          makeSession("a", t1, [
            { id: "m1", date: new Date(t0).toLocaleString(), role: "user", content: "hi" },
            { id: "m2", date: "not-a-date", role: "assistant", content: "hello" },
          ]),
        ],
      },
    };

    mergeAppState(localState as never, remoteState as never);

    const merged = (localState as any)[StoreKey.Chat].sessions[0] as ChatSession;
    expect(Number.isFinite(merged.lastUpdate)).toBe(true);
    expect(merged.lastUpdate).toBe(t0);
  });

  test("a merged message older than the session keeps lastUpdate from dropping", () => {
    const t0 = Date.parse("2026-01-01T10:00:00Z");
    const earlier = Date.parse("2026-01-01T09:00:00Z");
    const localState = {
      [StoreKey.Chat]: {
        sessions: [
          makeSession("a", t0, [
            { id: "m1", date: new Date(t0).toLocaleString(), role: "user", content: "hi" },
          ]),
        ],
      },
    };
    const remoteState = {
      [StoreKey.Chat]: {
        sessions: [
          makeSession("a", earlier, [
            { id: "m1", date: new Date(t0).toLocaleString(), role: "user", content: "hi" },
            { id: "m2", date: new Date(earlier).toLocaleString(), role: "assistant", content: "hello" },
          ]),
        ],
      },
    };

    mergeAppState(localState as never, remoteState as never);

    const merged = (localState as any)[StoreKey.Chat].sessions[0] as ChatSession;
    expect(merged.lastUpdate).toBe(t0);
  });

  test("merging with no new messages keeps the session's lastUpdate", () => {
    const t0 = Date.parse("2026-01-01T10:00:00Z");
    const localState = {
      [StoreKey.Chat]: {
        sessions: [
          makeSession("a", t0, [
            { id: "m1", date: new Date(t0).toLocaleString(), role: "user", content: "hi" },
          ]),
        ],
      },
    };
    const remoteState = {
      [StoreKey.Chat]: {
        sessions: [
          makeSession("a", t0, [
            { id: "m1", date: new Date(t0).toLocaleString(), role: "user", content: "hi" },
          ]),
        ],
      },
    };

    mergeAppState(localState as never, remoteState as never);

    const merged = (localState as any)[StoreKey.Chat].sessions[0] as ChatSession;
    expect(merged.lastUpdate).toBe(t0);
  });
});
