import { SearchService, usePromptStore } from "../app/store/prompt";

describe("prompt search", () => {
  test("finds a user prompt added after the search service is ready", () => {
    SearchService.init([], []);

    const id = usePromptStore.getState().add({
      id: "",
      title: "Zebra translation helper",
      content: "Translate the following text",
      createdAt: Date.now(),
    });

    const results = SearchService.search("Zebra translation");
    expect(results.map((prompt) => prompt.id)).toContain(id);
    expect(
      usePromptStore
        .getState()
        .search("Zebra translation")
        .map((prompt) => prompt.id),
    ).toContain(id);
  });
});
