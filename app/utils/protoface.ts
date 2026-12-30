export function protofaceEndpoint(baseUrl: string, path: string): string {
  let base = baseUrl.replace(/\/+$/, "");
  let suffix = path.replace(/^\/+/, "");

  if (!base.startsWith("http") && !base.startsWith("/")) {
    base = "https://" + base;
  }
  if (base.endsWith("/v1") && suffix.startsWith("v1/")) {
    suffix = suffix.slice(3);
  }

  return `${base}/${suffix}`;
}
