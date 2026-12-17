// A service/API prefix is part of NextChat's model selection, never the AWS ID.
export const BEDROCK_MODELS = [
  "runtime/converse/us.amazon.nova-lite-v1:0",
  "runtime/invoke/us.anthropic.claude-haiku-4-5-20251001-v1:0",
  "runtime/chat/openai.gpt-oss-20b-1:0",
  "runtime/responses/us.openai.gpt-5.4",
  "runtime/messages/us.anthropic.claude-haiku-4-5-20251001-v1:0",
  "mantle/chat/openai.gpt-oss-20b",
  "mantle/responses/openai.gpt-oss-20b",
  "mantle/messages/anthropic.claude-haiku-4-5",
] as const;

export const BEDROCK_PROVIDER = {
  id: "bedrock",
  providerName: "Bedrock",
  providerType: "bedrock",
  sorted: 16,
} as const;

export function bedrockModel(model: string) {
  const match =
    /^(runtime|mantle)\/((?:invoke|converse|chat|responses|messages)\/.+)$/.exec(
      model,
    );
  if (!match) throw new Error("Select a Bedrock service, API and model");
  const service =
    match[1] === "runtime" ? ("runtime" as const) : ("mantle" as const);
  return { service, id: match[2] };
}
