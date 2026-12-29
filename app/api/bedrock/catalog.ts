import type { BedrockConfig } from "./target";

/** Offer valid protocol prefixes with the account's exact ID, including profile prefixes. */
export function modelOptions(service: BedrockConfig["service"], ids: string[]) {
  return ids.flatMap((id) => {
    const runtime = service === "runtime";
    const claude = id.includes("anthropic.claude");
    const nova = id.includes("amazon.nova-");
    const apis: string[] = [];
    if (runtime && !id.includes("openai.")) apis.push("converse");
    if (runtime && (claude || nova)) apis.push("invoke");
    if (claude) apis.push("messages");
    if (!claude && (!runtime || id.includes("openai."))) {
      if (!runtime || id.includes("gpt-oss") || /openai\.gpt-[56]/.test(id))
        apis.push("chat");
      if (!runtime || !id.includes("gpt-oss")) apis.push("responses");
    }
    return apis.map((api) => ({ id: api + "/" + id, label: api + "/" + id }));
  });
}
