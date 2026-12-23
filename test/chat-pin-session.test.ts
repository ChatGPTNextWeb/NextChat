import { sortSessionsByPinned, useChatStore } from "../app/store/chat";

describe("sortSessionsByPinned", () => {
  test("pinned first, relative order preserved", () => {
    const sessions = [
      { id: "a" },
      { id: "b", pinned: true },
      { id: "c" },
      { id: "d", pinned: true },
    ];
    expect(sortSessionsByPinned(sessions).map((s) => s.id)).toEqual([
      "b",
      "d",
      "a",
      "c",
    ]);
  });
});

describe("togglePinSession", () => {
  test("pinning moves session to top and keeps current selection", () => {
    const store = useChatStore.getState();
    store.clearSessions();
    store.newSession();
    store.newSession();
    // sessions: [s2, s1, s0], current = 0
    const ids = useChatStore.getState().sessions.map((s) => s.id);
    useChatStore.getState().selectSession(1);
    useChatStore.getState().togglePinSession(2);

    const state = useChatStore.getState();
    expect(state.sessions[0].id).toBe(ids[2]);
    expect(state.sessions[0].pinned).toBe(true);
    // previously selected session stays selected
    expect(state.sessions[state.currentSessionIndex].id).toBe(ids[1]);

    // unpinning returns it to the unpinned group
    useChatStore.getState().togglePinSession(0);
    const after = useChatStore.getState();
    expect(after.sessions[0].pinned).toBeFalsy();
    expect(after.sessions.map((s) => s.id)).toContain(ids[2]);
  });

  test("new session is inserted after pinned sessions", () => {
    const store = useChatStore.getState();
    store.clearSessions();
    store.newSession();
    useChatStore.getState().togglePinSession(1);
    const pinnedId = useChatStore.getState().sessions[0].id;

    useChatStore.getState().newSession();
    const state = useChatStore.getState();
    expect(state.sessions[0].id).toBe(pinnedId);
    expect(state.currentSessionIndex).toBe(1);
    expect(state.sessions[1].pinned).toBeFalsy();
  });
});
