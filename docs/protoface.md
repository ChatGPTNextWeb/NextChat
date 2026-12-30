# Protoface

Choose **Protoface** under **Settings > Custom Endpoint > Model Provider**, then enter your Protoface API key. The default API endpoint is `https://llm.protoface.com/v1`.

The model picker includes DeepSeek V4.1 Flash, Kimi K3.1 Pro, GLM 5.3 and GLM 5.3 Flash. NextChat can also load the current model list from `/models`. Select the model under **Settings > Model** or in a chat's model configuration.

For a server deployment, set `PROTOFACE_API_KEY`. Set `PROTOFACE_URL` only if you need a different API base URL. The key stays in the server configuration; users can access the configured provider through the existing access-code controls.

See the [Protoface API guide](https://docs.protoface.com/guides/llm-inference) for account setup and current model details.
