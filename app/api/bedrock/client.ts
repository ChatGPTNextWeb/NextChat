import { defaultProvider } from "@aws-sdk/credential-provider-node";
import { SignatureV4 } from "@smithy/signature-v4";
import { HttpRequest } from "@smithy/core/protocols";
import { Sha256 } from "@smithy/core/checksum";
import { origin, routeFor } from "./target";
import type { BedrockConfig, Route } from "./target";
import { completion } from "./reply";
import { requestBody } from "./request";
import type { Wire } from "./request";
import { streamChunks } from "./stream";

const credentials = defaultProvider();

export class BedrockError extends Error {
  readonly requestId?: string;
  constructor(
    readonly status: number,
    operation: string,
    headers: Headers,
  ) {
    const id = headers.get("x-amzn-requestid");
    const requestId = id && /^[\w-]{1,128}$/.test(id) ? id : undefined;
    super(
      "Bedrock " +
        operation +
        " failed (HTTP " +
        status +
        ")" +
        (requestId ? " Request ID " + requestId : ""),
    );
    this.requestId = requestId;
  }
}

async function send(
  config: BedrockConfig,
  url: URL,
  signal?: AbortSignal,
  chat?: { route: Route; body: string; stream: boolean },
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const method = chat ? "POST" : "GET";
  const api = chat?.route.api;
  if (chat?.stream) {
    headers.Accept =
      api === "invoke" || api === "converse"
        ? "application/vnd.amazon.eventstream"
        : "text/event-stream";
  }
  if (api === "messages") headers["anthropic-version"] = "2023-06-01";

  if (config.auth.type === "key") {
    const key = config.auth.key?.trim();
    if (!key) throw new Error("A Bedrock API key is required");
    if (api === "messages") headers["x-api-key"] = key;
    else headers.Authorization = "Bearer " + key;
  } else if (config.auth.type === "iam") {
    const signer = new SignatureV4({
      credentials,
      region: config.region,
      service: config.service === "runtime" ? "bedrock" : "bedrock-mantle",
      sha256: Sha256,
    });
    const signed = await signer.sign(
      new HttpRequest({
        method,
        protocol: url.protocol,
        hostname: url.hostname,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: { ...headers, host: url.host },
        body: chat?.body,
      }),
    );
    Object.assign(headers, signed.headers);
  } else {
    throw new Error("Select Bedrock API key or IAM authentication");
  }

  // Only generated regional URLs reach this function. Never follow a redirect with signed credentials.
  return fetch(url.href, {
    method,
    headers,
    body: chat?.body,
    signal,
    redirect: "error",
    cache: "no-store",
  });
}

export async function bedrockModels(
  config: BedrockConfig,
  signal?: AbortSignal,
): Promise<{ ids: string[]; warning?: string }> {
  const host = origin(config);
  const read = async (url: string): Promise<Wire> => {
    const response = await send(config, new URL(url), signal);
    if (!response.ok) {
      await response.body?.cancel();
      throw new BedrockError(
        response.status,
        "model discovery",
        response.headers,
      );
    }
    return (await response.json()) as Wire;
  };
  const ids = new Set<string>();
  let warning: string | undefined;
  function add(id: string) {
    if (
      typeof id !== "string" ||
      !id ||
      id.length > 2048 ||
      (ids.size >= 5000 && !ids.has(id))
    ) {
      warning = "Incomplete catalog. Invalid or excessive model IDs.";
      return;
    }
    ids.add(id);
  }
  if (config.service === "mantle") {
    const payload = await read(host + "/v1/models");
    for (const row of payload.data ?? []) add(row.id);
  } else {
    const base = "https://bedrock." + config.region + ".amazonaws.com";
    const payload = await read(
      base + "/foundation-models?byOutputModality=TEXT",
    );
    for (const row of payload.modelSummaries ?? []) {
      if (
        row.inferenceTypesSupported &&
        !row.inferenceTypesSupported.includes("ON_DEMAND")
      )
        continue;
      if (
        row.modelLifecycle?.status === "LEGACY" ||
        (row.inputModalities && !row.inputModalities.includes("TEXT"))
      )
        continue;
      add(row.modelId);
    }
    const query = new URLSearchParams({
      maxResults: "1000",
      type: "SYSTEM_DEFINED",
    });
    const seen = new Set<string>();
    try {
      while (true) {
        const profiles = await read(base + "/inference-profiles?" + query);
        if (!Array.isArray(profiles.inferenceProfileSummaries))
          throw new Error();
        for (const row of profiles.inferenceProfileSummaries)
          if (!row.status || row.status === "ACTIVE")
            add(row.inferenceProfileId);
        const token = profiles.nextToken;
        if (!token) break;
        if (
          typeof token !== "string" ||
          token.length > 4096 ||
          seen.has(token) ||
          seen.size >= 19
        ) {
          warning = "Incomplete catalog. Profile pagination limit reached.";
          break;
        }
        seen.add(token);
        query.set("nextToken", token);
      }
    } catch (cause) {
      if (signal?.aborted) throw cause;
      const detail =
        cause instanceof BedrockError
          ? cause.message
          : cause instanceof Error && cause.name === "TimeoutError"
          ? "Timeout"
          : "Network or response error";
      warning =
        "Incomplete catalog. Could not list inference profiles. " + detail;
    }
  }
  return { ids: [...ids].sort(), warning };
}

async function start(config: BedrockConfig, input: Wire, signal?: AbortSignal) {
  const stream = input.stream === true;
  const route = routeFor(config, input.model, stream);
  const body = JSON.stringify(requestBody(route, input));
  const response = await send(config, route.url, signal, {
    route,
    body,
    stream,
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new BedrockError(response.status, route.api, response.headers);
  }
  return { response, route };
}

export async function bedrockChat(
  config: BedrockConfig,
  input: Wire,
  signal?: AbortSignal,
): Promise<Wire> {
  const { response, route } = await start(
    config,
    { ...input, stream: false },
    signal,
  );
  return completion(route, (await response.json()) as Wire);
}

export async function* bedrockStream(
  config: BedrockConfig,
  input: Wire,
  signal?: AbortSignal,
): AsyncGenerator<Wire> {
  const { response, route } = await start(
    config,
    { ...input, stream: true },
    signal,
  );
  if (!response.body) throw new Error("Empty Bedrock response");
  yield* streamChunks(route, response.body.getReader());
}
