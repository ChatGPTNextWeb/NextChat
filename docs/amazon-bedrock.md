# Amazon Bedrock in NextChat

Select a Bedrock model in **Settings → Model**. For a personal key, enable **Custom Endpoint**, select **Bedrock** as the provider, enter the AWS Region and paste a Bedrock API key. **Refresh models** adds the account's Runtime or Mantle options to the model picker. If listing is restricted, choose a built-in model or enter a manual one.

## Run a trusted server

Use Node 24 and the pinned Yarn release. The Node handler at `POST /api/bedrock` authenticates requests, controls access to the server identity, and communicates with AWS. It accepts personal Bedrock API keys unless `HIDE_USER_API_KEY` is set.

To provide a shared identity, set an access password with `CODE` and choose one server mode before starting NextChat. Users with access to the server identity can consume its AWS permissions and budget.

| Server setting | Credential source |
| --- | --- |
| `BEDROCK_AUTH=key` | `AWS_BEARER_TOKEN_BEDROCK` in the server environment |
| `BEDROCK_AUTH=iam` | AWS credential chain on the server, including profiles, roles, environment variables and session tokens |
| Unset | Personal Bedrock API key only |

Leave the personal key empty for a shared identity. Set `AWS_REGION` or `AWS_DEFAULT_REGION` for the default AWS Region. A region in the form overrides it. The default is `us-east-1`.

A supplied personal key selects key authentication. NextChat never retries it as the server role. As with other personal keys, NextChat accepts a personal credential in place of an access code, and a personal key does not authorize access to shared server credentials. The key lives in local settings on this device. Sync and backups exclude the Bedrock key and paired server address.

## Desktop and static sites

Point **NextChat server** at a trusted deployment of this version, such as `https://nextchat.example.com`. Use the origin only. HTTP is accepted on loopback for local development. The server receives the request, its messages and any personal key. Use a private deployment and only send data you may share with that server and AWS. Never paste AWS access keys into the client.

A static site or desktop bundle cannot host Next.js Server Actions or sign with the server's AWS identity. Static builds disable the local MCP Server Actions. NextChat plugins still use the chat client's tool loop. The regular server build retains its existing MCP access checks.

## Model selection

The examples below use `us-east-1`. Choose a model your account can invoke in the selected region. The first two components select the service and API. NextChat removes them before sending the model ID to AWS. Keep the remaining ID intact, including any inference profile prefix or version suffix.

| Service | API | Model setting |
| --- | --- | --- |
| Runtime | InvokeModel / InvokeModelWithResponseStream | `runtime/invoke/us.anthropic.claude-haiku-4-5-20251001-v1:0` |
| Runtime | Converse / ConverseStream | `runtime/converse/us.amazon.nova-lite-v1:0` |
| Runtime | Chat Completions | `runtime/chat/openai.gpt-oss-20b-1:0` |
| Runtime | Responses | `runtime/responses/us.openai.gpt-5.4` |
| Runtime | Messages | `runtime/messages/us.anthropic.claude-haiku-4-5-20251001-v1:0` |
| Mantle | Chat Completions | `mantle/chat/openai.gpt-oss-20b` |
| Mantle | Responses | `mantle/responses/openai.gpt-oss-20b` |
| Mantle | Messages | `mantle/messages/anthropic.claude-haiku-4-5` |

For image input on Chat Completions or Responses, try `us.openai.gpt-5.4` on Runtime or `openai.gpt-5.4` on Mantle. Keep the API prefix in the model field. Mantle automatically uses `/openai/v1` for hosted GPT-5 and GPT-6 models. GPT-OSS uses `/v1` on Mantle and accepts text only.

InvokeModel supports Claude and Amazon Nova request bodies. Use Converse for other compatible model families. Streaming uses AWS event streams for InvokeModel and Converse and server-sent events for the other APIs. Model support for tools and image input varies. The adapter sends inline PNG, JPEG, GIF or WebP images without fetching external URLs. Audio and bidirectional speech are outside this integration.

The server builds the regional AWS hostname, rejects redirects and signs requests with the `bedrock` or `bedrock-mantle` service name in IAM mode. API key mode uses a bearer token except for Messages, which uses `x-api-key`. Responses requests set `store` to `false`.

To select a manual ID in **Custom Models**, use a name like `runtime/converse/us.amazon.nova-lite-v1:0@bedrock`. The optional `CUSTOM_MODELS` server policy also applies to this route. For example, `-all,+runtime/converse/us.amazon.nova-lite-v1:0@bedrock` permits just this model. Keep the same name when setting `DEFAULT_MODEL`. The included GPT-OSS options are text-only.

## Verify the integration

```sh
yarn test:ci --runInBand test/bedrock.test.ts test/bedrock-client.test.ts test/bedrock-route.test.ts test/static-actions.test.ts
yarn build
yarn export
```

For an optional billable test, run from a clean test shell with no NextChat access-code policy. Set `AWS_BEARER_TOKEN_BEDROCK` for a key test or leave it unset and configure your AWS profile for IAM.

```sh
BEDROCK_TEST_SURFACE=runtime-converse BEDROCK_TEST_STREAM=1 \
  BEDROCK_TEST_MODEL=us.amazon.nova-lite-v1:0 \
  node --import tsx scripts/bedrock-smoke.ts
```

The script calls the Node handler directly in `us-east-1`. Use `runtime` or `mantle` followed by a hyphen and the API prefix. Use the raw model ID. Set `BEDROCK_TEST_STREAM=0` to verify regular output. Optional `BEDROCK_TEST_MODE` values include `image`, `tool` and `list`. The script sends only synthetic input and does not execute proposed tools.
