import { jest } from "@jest/globals";
import { waitFor } from "@testing-library/dom";

describe("runtime default input template", () => {
  const template = "{{input}}. Reply in Chinese.";

  test.each([undefined, "My own {{input}}"])(
    "initializes the template without replacing a user setting (%s)",
    async (savedTemplate) => {
      jest.resetModules();
      await import("../app/client/api");
      const { DEFAULT_CONFIG, useAppConfig } = await import(
        "../app/store/config"
      );
      const { useAccessStore } = await import("../app/store/access");
      const { indexedDBStorage } = await import(
        "../app/utils/indexedDB-storage"
      );
      if (savedTemplate) {
        useAppConfig.getState().update((config) => {
          config.modelConfig.template = savedTemplate;
        });
      }
      const savedConfig = JSON.stringify({
        state: useAppConfig.getState(),
        version: useAppConfig.persist.getOptions().version,
      });

      jest.mocked(fetch).mockResolvedValueOnce({
        json: async () => ({ defaultInputTemplate: template }),
      } as Response);
      useAccessStore.getState().fetch();

      await waitFor(() => {
        expect(DEFAULT_CONFIG.modelConfig.template).toBe(template);
      });
      expect(useAppConfig.getState().modelConfig.template).toBe(
        savedTemplate ?? template,
      );

      // IndexedDB may return the saved settings after the config request.
      jest
        .spyOn(indexedDBStorage, "getItem")
        .mockResolvedValueOnce(savedConfig);
      await useAppConfig.persist.rehydrate();
      expect(useAppConfig.getState().modelConfig.template).toBe(
        savedTemplate ?? template,
      );

      useAppConfig.getState().reset();
      expect(useAppConfig.getState().modelConfig.template).toBe(template);
    },
  );
});
