import { auth } from "@/app/api/auth";
import { getServerSideConfig } from "@/app/config/server";
import {
  ApiPath,
  ModelProvider,
  PROTOFACE_BASE_URL,
  ServiceProvider,
} from "@/app/constant";
import { isModelNotavailableInServer } from "@/app/utils/model";
import { protofaceEndpoint } from "@/app/utils/protoface";
import { NextRequest, NextResponse } from "next/server";

export async function handle(
  req: NextRequest,
  _context: { params: { path: string[] } },
) {
  if (req.method === "OPTIONS") {
    return NextResponse.json({ body: "OK" });
  }

  const authResult = auth(req, ModelProvider.Protoface);
  if (authResult.error) {
    return NextResponse.json(authResult, { status: 401 });
  }

  const config = getServerSideConfig();
  const path = req.nextUrl.pathname.slice(ApiPath.Protoface.length);
  if (!/^\/v1\/(models|chat\/completions)$/.test(path)) {
    return NextResponse.json(
      { error: "Unsupported Protoface endpoint" },
      { status: 404 },
    );
  }
  const body = req.body ? await req.text() : undefined;
  if (body && config.customModels) {
    let payload: { model?: string };
    try {
      payload = JSON.parse(body);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request" },
        { status: 400 },
      );
    }
    if (
      !payload ||
      typeof payload !== "object" ||
      typeof payload.model !== "string"
    ) {
      return NextResponse.json(
        { error: "Invalid chat request" },
        { status: 400 },
      );
    }
    if (
      isModelNotavailableInServer(
        config.customModels,
        payload.model ?? "",
        ServiceProvider.Protoface,
      )
    ) {
      return NextResponse.json(
        { error: "Model is disabled by the administrator" },
        { status: 403 },
      );
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10 * 60 * 1000);
  try {
    const response = await fetch(
      protofaceEndpoint(config.protofaceUrl || PROTOFACE_BASE_URL, path) +
        req.nextUrl.search,
      {
        method: req.method,
        body,
        headers: {
          "Content-Type": "application/json",
          Authorization: req.headers.get("Authorization") ?? "",
        },
        redirect: "manual",
        signal: controller.signal,
      },
    );
    const headers = new Headers(response.headers);
    headers.delete("www-authenticate");
    headers.set("X-Accel-Buffering", "no");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch {
    return NextResponse.json(
      { error: "Protoface request failed" },
      { status: 502 },
    );
  } finally {
    clearTimeout(timeout);
  }
}
