import { checkAccess } from "../auth";
import { ServiceProvider } from "../../constant";
import { bedrockModel } from "../../bedrock";
import { isModelNotavailableInServer } from "../../utils/model";
import { BedrockError, bedrockModels } from "./client";
import { origin, routeFor, type BedrockConfig } from "./target";
import { bedrockResponse } from "./transport";
import { modelOptions } from "./catalog";
import { InvalidRequest } from "./request";
import { InvalidReply } from "./reply";

export const runtime = "nodejs";

function error(status: number, message: string) {
  return Response.json({ error: { message } }, { status });
}

function authentication(userKey: string): BedrockConfig["auth"] | undefined {
  // An explicit user key always selects key authentication. Never retry it
  // with the server's IAM identity, even if AWS rejects the key.
  if (userKey) return { type: "key", key: userKey };
  if (process.env.BEDROCK_AUTH === "iam") return { type: "iam" };
  const key = process.env.AWS_BEARER_TOKEN_BEDROCK?.trim();
  if (process.env.BEDROCK_AUTH === "key" && key) return { type: "key", key };
}

function allowedOrigin(req: Request) {
  const value = req.headers.get("origin");
  if (!value) return true;
  if (value === "null") return false;
  const url = new URL(req.url);
  const host = req.headers.get("host") ?? url.host;
  const protocol =
    req.headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1);
  return (
    value === protocol + "://" + host ||
    process.env.BEDROCK_ALLOWED_ORIGINS?.split(",").some(
      (origin) => origin.trim() === value,
    )
  );
}

function cors(req: Request, response: Response) {
  response.headers.set("Vary", "Origin");
  const value = req.headers.get("origin");
  if (value) response.headers.set("Access-Control-Allow-Origin", value);
  return response;
}

export function OPTIONS(req: Request) {
  if (!allowedOrigin(req)) return error(403, "Untrusted Bedrock client origin");
  return cors(
    req,
    new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
      },
    }),
  );
}

export async function POST(req: Request) {
  if (!allowedOrigin(req)) return error(403, "Untrusted Bedrock client origin");
  return cors(req, await handle(req));
}

async function handle(req: Request) {
  const access = checkAccess(req);
  if (access.error) return error(401, access.msg);
  const auth = authentication(access.apiKey);
  if (!auth)
    return error(
      401,
      "Enter a Bedrock key or configure BEDROCK_AUTH on the server",
    );

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object")
    return error(400, "Invalid Bedrock request");
  const region =
    body.region ||
    process.env.AWS_REGION ||
    process.env.AWS_DEFAULT_REGION ||
    "us-east-1";
  const list = body.action === "models";
  let config: BedrockConfig;
  let model = "";
  try {
    if (list) {
      if (body.service !== "runtime" && body.service !== "mantle")
        return error(400, "Unknown Bedrock service");
      config = { service: body.service, region, auth };
      origin(config);
    } else {
      if (typeof body.model !== "string" || !Array.isArray(body.messages))
        return error(400, "Missing model or messages");
      const target = bedrockModel(body.model);
      config = { service: target.service, region, auth };
      model = target.id;
      routeFor(config, model, body.stream === true);
    }
  } catch (cause) {
    return error(
      400,
      cause instanceof Error ? cause.message : "Invalid Bedrock settings",
    );
  }
  const allowed = (name: string) =>
    !access.serverConfig.customModels ||
    !isModelNotavailableInServer(access.serverConfig.customModels, name, [
      ServiceProvider.Bedrock,
      name,
    ]);
  try {
    if (list) {
      const { ids, warning } = await bedrockModels(config, req.signal);
      const models = modelOptions(config.service, ids)
        .map((option) => config.service + "/" + option.id)
        .filter(allowed);
      return Response.json(
        { models, warning },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!allowed(body.model))
      return error(403, "Model is disabled on this server");
    return await bedrockResponse(
      config,
      {
        model,
        messages: body.messages,
        stream: body.stream === true,
        max_tokens: body.max_tokens,
        tools: body.tools,
        tool_choice: body.tool_choice,
        temperature: body.temperature,
        top_p: body.top_p,
        stop: body.stop,
      },
      req.signal,
    );
  } catch (cause) {
    if (cause instanceof InvalidRequest) return error(400, cause.message);
    if (cause instanceof InvalidReply) return error(502, cause.message);
    if (cause instanceof BedrockError) {
      const response = error(cause.status, cause.message);
      if (cause.requestId)
        response.headers.set("x-amzn-requestid", cause.requestId);
      return response;
    }
    if (req.signal.aborted) return new Response(null, { status: 499 });
    return error(
      502,
      "Bedrock request failed. Check the AWS credentials, model, API and region.",
    );
  }
}
