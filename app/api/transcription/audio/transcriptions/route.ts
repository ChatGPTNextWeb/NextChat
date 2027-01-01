import {
  getTranscriptionConfig,
  hasServerAccess,
} from "../../../../config/server";

const MAX_FILE_SIZE = 25 * 1024 * 1024;

function failure(status: number) {
  return Response.json({ error: "Transcription failed" }, { status });
}

export async function POST(req: Request) {
  // NextChat's general /api CORS policy also permits cross-origin requests.
  const site = req.headers.get("sec-fetch-site");
  const origin = req.headers.get("origin");
  if (
    site ? site !== "same-origin" : origin && origin !== new URL(req.url).origin
  ) {
    return failure(403);
  }
  if (!hasServerAccess(req.headers.get("authorization"))) return failure(401);
  const config = getTranscriptionConfig();
  if (!config) return failure(503);

  // Allow for multipart framing but reject oversized uploads before parsing.
  if (Number(req.headers.get("content-length")) > MAX_FILE_SIZE + 65536) {
    return failure(413);
  }
  const file = await req
    .formData()
    .then((form) => form.get("file"))
    .catch(() => null);
  if (!file || typeof file === "string" || !file.size) return failure(400);
  if (file.size > MAX_FILE_SIZE) return failure(413);

  const body = new FormData();
  body.set("file", file);
  body.set("model", config.model);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  try {
    const response = await fetch(config.url, {
      method: "POST",
      body,
      headers: config.apiKey
        ? { Authorization: `Bearer ${config.apiKey}` }
        : {},
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) return failure(502);
    const result = await response.json();
    if (result?.error || typeof result?.text !== "string") return failure(502);
    return Response.json({ text: result.text });
  } catch {
    return failure(controller.signal.aborted ? 504 : 502);
  } finally {
    clearTimeout(timeout);
  }
}

export const runtime = "edge";
