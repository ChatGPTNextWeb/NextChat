import { auth } from "@/app/api/auth";
import { ModelProvider, ServiceProvider } from "@/app/constant";
import { getServerSideConfig } from "@/app/config/server";
import { prettyObject } from "@/app/utils/format";
import { NextRequest, NextResponse } from "next/server";
import { requestChat } from "../common";
import { requestImage } from "../common";

const serverConfig = getServerSideConfig();

async function handle(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  console.log("[SebAI Route] params ", params);

  if (req.method === "OPTIONS") {
    return NextResponse.json({ body: "OK" }, { status: 200 });
  }

  const subpath = (await params).path.join("/");

  const authResult = auth(req, ModelProvider.SebAI);
  if (authResult.error) {
    return NextResponse.json(authResult, { status: 401 });
  }

  const bearToken = req.headers.get("Authorization") ?? "";
  const apiKey = bearToken.replace("Bearer ", "").trim();

  const isChat = subpath === "chat/completions";
  const isList = subpath === "models";

  if (!isChat && !isList) {
    return NextResponse.json(
      { error: true, msg: `Not implemented: ${subpath}` },
      { status: 501 },
    );
  }

  const serverConfig = getServerSideConfig();
  const baseUrl = serverConfig.isSebAI
    ? serverConfig.sebaiUrl
    : "https://sebaioffical.lovable.app/api/sebaiapi";

  const fullUrl = `${baseUrl}/${subpath}`;

  const fetchOptions: RequestInit = {
    headers: {
      "Content-Type": "application/json",
      // Seb AI authenticates with the X-API-Key header. The Authorization
      // header is also sent, but Seb AI reads X-API-Key and ignores it.
      "X-API-Key": apiKey,
      Authorization: `Bearer ${apiKey}`,
    },
    method: req.method,
    body: req.body,
    // to fix #2485: https://github.com/ChatGPTNextWeb/NextChat/issues/2485
    // @ts-ignore
    duplex: "half",
  };

  if (isChat) {
    return requestChat(req, fullUrl, fetchOptions);
  }

  return requestImage(req, fullUrl, fetchOptions);
}

export const GET = handle;
export const POST = handle;

export const runtime = "edge";
