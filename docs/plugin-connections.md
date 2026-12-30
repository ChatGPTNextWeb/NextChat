# Plugin connections

Plugin API calls and schema imports from a URL run directly in the client.
NextChat does not provide a general server-side proxy for plugin URLs.

For web deployments, plugin servers and remote schema hosts must allow requests
from your NextChat site's origin through CORS. If a schema host does not support
CORS, paste the JSON or YAML schema into the plugin editor instead.

Configure credentials for each plugin in its authentication settings. Plugins do
not inherit the NextChat server's OpenAI API key. The built-in DALL-E plugin can
also use the OpenAI API key configured in the client. Built-in model endpoints
continue to support server-configured API keys.
