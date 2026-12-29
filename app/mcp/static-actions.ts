// Static web and Tauri exports have no process that can host Server Actions.
// Keep execution unavailable even if a client bypasses the disabled controls.
export const isMcpEnabled = () => false;
export const getAvailableClientsCount = async () => 0;
export const getClientsStatus = async () => ({});
export const getClientTools = async () => null;
export const getAllTools = async () => [];
export const getMcpConfigFromFile = async () => ({ mcpServers: {} });

async function unavailable(): Promise<never> {
  throw new Error("MCP requires a NextChat server");
}

export {
  unavailable as initializeMcpSystem,
  unavailable as executeMcpAction,
  unavailable as addMcpServer,
  unavailable as pauseMcpServer,
  unavailable as resumeMcpServer,
  unavailable as removeMcpServer,
  unavailable as restartAllClients,
  unavailable as updateMcpConfig,
};
