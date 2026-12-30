/** @jest-environment node */

import { jest } from "@jest/globals";
import { fetch } from "../app/utils/stream";

const url = "https://example.com/chat";
const response = { request_id: 1, status: 200, status_text: "OK", headers: {} };

type Listener = (event: {
  payload: { request_id: number; chunk?: number[]; status?: number };
}) => void;

function bridge() {
  const unlisten = jest.fn();
  const listen = jest.fn(
    async (_event: string, _listener: Listener) => unlisten,
  );
  const invoke = jest.fn(async () => response);
  Object.assign(window, { __TAURI__: { event: { listen }, invoke } });
  return { listen, unlisten, invoke };
}

beforeAll(() => {
  Object.defineProperty(globalThis, "window", {
    value: {},
    configurable: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userAgent: "test" },
  });
});

test("listens before dispatch and keeps matching chunks sent before headers", async () => {
  const { listen, unlisten, invoke } = bridge();
  let emit: Listener | undefined;
  listen.mockImplementation(async (_, listener) => {
    await Promise.resolve();
    emit = listener;
    return unlisten;
  });
  invoke.mockImplementation(async () => {
    if (!emit) throw new Error("dispatch before listener registration");
    emit({ payload: { request_id: 2, chunk: [88] } });
    emit({ payload: { request_id: 2, status: 0 } });
    emit({ payload: { request_id: 1, chunk: [79] } });
    emit({ payload: { request_id: 1, chunk: [75] } });
    emit({ payload: { request_id: 1, status: 0 } });
    return response;
  });

  const res = await fetch(url);
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("OK");
  expect(unlisten).toHaveBeenCalledTimes(1);
});

test("releases the listener when stream_fetch rejects", async () => {
  const { invoke, unlisten } = bridge();
  invoke.mockRejectedValue(new Error("invalid URL"));
  const signal = new AbortController().signal;
  const remove = jest.spyOn(signal, "removeEventListener");

  expect((await fetch(url, { signal })).status).toBe(599);
  expect(unlisten).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
});

test("does not dispatch a request aborted while registering", async () => {
  const { listen, unlisten, invoke } = bridge();
  let registered!: () => void;
  listen.mockImplementation(
    () =>
      new Promise((resolve) => {
        registered = () => resolve(unlisten);
      }),
  );
  const controller = new AbortController();
  const pending = fetch(url, { signal: controller.signal });
  controller.abort();

  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  registered();
  await Promise.resolve();
  expect(invoke).not.toHaveBeenCalled();
  expect(unlisten).toHaveBeenCalledTimes(1);
});

test("abort after headers closes the body and detaches once", async () => {
  const { unlisten } = bridge();
  const controller = new AbortController();
  const res = await fetch(url, { signal: controller.signal });
  controller.abort();

  expect(await res.text()).toBe("");
  expect(unlisten).toHaveBeenCalledTimes(1);
});

test("an already aborted signal skips registration and dispatch", async () => {
  const { listen, invoke } = bridge();
  const controller = new AbortController();
  controller.abort();

  await expect(fetch(url, { signal: controller.signal })).rejects.toMatchObject(
    {
      name: "AbortError",
    },
  );
  expect(listen).not.toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
});
