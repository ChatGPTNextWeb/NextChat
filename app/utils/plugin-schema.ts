export async function fetchPluginSchema(url: string): Promise<string> {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Failed to load plugin schema");
  }

  return response.text();
}
