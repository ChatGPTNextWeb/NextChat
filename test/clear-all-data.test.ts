import { jest } from "@jest/globals";
import { readFileSync } from "fs";
import { useChatStore } from "../app/store/chat";

describe("clearAllData", () => {
  const stubCaches = (value: unknown) =>
    Object.defineProperty(globalThis, "caches", { value, configurable: true });

  beforeEach(() => {
    // jsdom reports location.reload() as not implemented
    jest.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem("key", "value");
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(globalThis, "caches");
  });

  test("deletes the cache the service worker stores uploads in", async () => {
    const worker = readFileSync("public/serviceWorker.js", "utf8");
    const name = worker.match(/CHATGPT_NEXT_WEB_FILE_CACHE = "(.+)"/)?.[1];
    expect(name).toBeTruthy();
    const deleteCache = jest.fn(async (_name: string) => true);
    stubCaches({ delete: deleteCache });

    await useChatStore.getState().clearAllData();

    expect(deleteCache).toHaveBeenCalledWith(name);
    expect(localStorage.length).toBe(0);
  });

  test("still clears storage when Cache Storage is unavailable", async () => {
    expect("caches" in globalThis).toBe(false);

    await useChatStore.getState().clearAllData();

    expect(localStorage.length).toBe(0);
  });

  test("still clears storage when deleting the cache fails", async () => {
    stubCaches({ delete: () => Promise.reject(new Error("denied")) });

    await useChatStore.getState().clearAllData();

    expect(localStorage.length).toBe(0);
  });
});
