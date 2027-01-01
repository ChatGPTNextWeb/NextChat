/** @jest-environment node */

import { jest } from "@jest/globals";

import { ACCESS_CODE_PREFIX } from "../app/constant";

const address = "http://localhost/api/transcription/audio/transcriptions";
const code = `Bearer ${ACCESS_CODE_PREFIX}fixture`;
const upstream = jest.fn<typeof fetch>();
const originalFetch = global.fetch;

async function setup(env: Record<string, string> = {}) {
  jest.resetModules();
  jest.replaceProperty(process, "env", {
    NODE_ENV: "test",
    CODE: "first, fixture",
    TRANSCRIPTION_BASE_URL: "http://localhost:8000",
    TRANSCRIPTION_MODEL: "sensevoice",
    TRANSCRIPTION_API_KEY: "",
    ...env,
  });
  global.fetch = upstream;
  return import("../app/api/transcription/audio/transcriptions/route");
}

function request(headers: Record<string, string> = {}, body?: BodyInit) {
  const form = new FormData();
  form.set(
    "file",
    new Blob(["audio"], { type: "audio/webm" }),
    "recording.webm",
  );
  form.set("model", "client-choice");
  form.set("prompt", "not forwarded");
  return new Request(address, {
    method: "POST",
    headers: { authorization: code, ...headers },
    body: body ?? form,
  });
}

afterEach(() => {
  jest.restoreAllMocks();
  global.fetch = originalFetch;
  upstream.mockReset();
});

test("uses only server settings, forwards the file and returns only text", async () => {
  const { POST } = await setup({
    TRANSCRIPTION_BASE_URL: "http://localhost:8000/custom/v1/",
    TRANSCRIPTION_API_KEY: "fixture-upstream",
  });
  upstream.mockResolvedValue(Response.json({ text: "你好", debug: "private" }));
  const result = await POST(
    request({
      "x-base-url": "https://ignored.invalid",
      cookie: "ignored",
      origin: "http://localhost",
    }),
  );
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ text: "你好" });
  const [url, init] = upstream.mock.calls[0];
  expect(url).toBe("http://localhost:8000/custom/v1/audio/transcriptions");
  expect(init).toMatchObject({ method: "POST", redirect: "error" });
  expect(init?.headers).toEqual({ Authorization: "Bearer fixture-upstream" });
  const form = init?.body as FormData;
  expect(Array.from(form.keys())).toEqual(["file", "model"]);
  expect(form.get("model")).toBe("sensevoice");
  const file = form.get("file") as File;
  expect(file.name).toBe("recording.webm");
  expect(file.type).toBe("audio/webm");
  expect(await file.text()).toBe("audio");
});

test("allows a keyless local server and an empty transcript", async () => {
  const { POST } = await setup({ CODE: "" });
  upstream.mockResolvedValue(Response.json({ text: "" }));
  const result = await POST(request({ authorization: "" }));
  expect(await result.json()).toEqual({ text: "" });
  expect(upstream.mock.calls[0][0]).toBe(
    "http://localhost:8000/v1/audio/transcriptions",
  );
  expect(upstream.mock.calls[0][1]?.headers).toEqual({});
});

test("requires the site code even for callers with a chat key", async () => {
  const { POST } = await setup();
  for (const authorization of ["", code + "-wrong", "Bearer chat-fixture"]) {
    expect((await POST(request({ authorization }))).status).toBe(401);
  }
  expect(
    (await POST(request({ origin: "https://unrelated.invalid" }))).status,
  ).toBe(403);
  expect((await POST(request({ "sec-fetch-site": "same-site" }))).status).toBe(
    403,
  );
  expect(upstream).not.toHaveBeenCalled();
});

test.each([
  "",
  "http://",
  "file:///tmp",
  "https://u:p@example.com",
  "https://example.com/?key=1",
])("disables unconfigured or invalid server URLs (%s)", async (base) => {
  const { POST } = await setup({ TRANSCRIPTION_BASE_URL: base });
  expect((await POST(request())).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});

test("requires an administrator-selected model", async () => {
  const { POST } = await setup({ TRANSCRIPTION_MODEL: " " });
  expect((await POST(request())).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});

test("rejects malformed, empty and oversized uploads before contacting the server", async () => {
  const { POST } = await setup();
  const form = new FormData();
  for (const bad of ["audio", new Blob()]) {
    form.set("file", bad);
    expect((await POST(request({}, form))).status).toBe(400);
  }
  expect((await POST(request({}, "not multipart"))).status).toBe(400);
  expect((await POST(request({ "content-length": "30000000" }))).status).toBe(
    413,
  );
  expect(upstream).not.toHaveBeenCalled();
});

test("does not expose remote errors, redirects or malformed responses", async () => {
  const { POST } = await setup();
  upstream
    .mockRejectedValueOnce(new Error("private"))
    .mockResolvedValueOnce(Response.redirect("https://example.com/private"))
    .mockResolvedValueOnce(new Response("private", { status: 401 }))
    .mockResolvedValueOnce(new Response("invalid"))
    .mockResolvedValueOnce(Response.json({ error: "private", text: "" }))
    .mockResolvedValueOnce(Response.json({ text: 1 }));
  for (let i = 0; i < 6; i++) {
    const result = await POST(request());
    expect(result.status).toBe(502);
    expect(await result.json()).toEqual({ error: "Transcription failed" });
  }
});

test("shares only availability with the browser", async () => {
  await setup({ TRANSCRIPTION_API_KEY: "fixture-upstream" });
  const { GET } = await import("../app/api/config/route");
  const data = await (await GET()).json();
  expect(data.transcriptionEnabled).toBe(true);
  expect(JSON.stringify(data)).not.toMatch(/fixture|localhost:8000|sensevoice/);
});

test("leaves web transcription off by default", async () => {
  await setup({ TRANSCRIPTION_BASE_URL: "" });
  const { GET } = await import("../app/api/config/route");
  expect((await (await GET()).json()).transcriptionEnabled).toBe(false);
});
