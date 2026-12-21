import * as actions from "../app/mcp/static-actions";

test("a static Bedrock client cannot run MCP Server Actions", async () => {
  expect(actions.isMcpEnabled()).toBe(false);
  expect(await actions.getAllTools()).toEqual([]);
  expect(await actions.getAvailableClientsCount()).toBe(0);
  await expect(actions.executeMcpAction()).rejects.toThrow("server");
  await expect(actions.addMcpServer()).rejects.toThrow("server");
});
