import { sliceMessageWindow } from "../app/utils/message-window";

describe("sliceMessageWindow", () => {
  it("keeps context, history and previews in order across page boundaries", () => {
    const groups = [["context"], [], ["first", "last"], ["loading", "draft"]];
    const all = groups.flat();
    for (let start = 0; start <= all.length + 1; start++) {
      for (let count = 0; count <= all.length + 1; count++) {
        expect(sliceMessageWindow(groups, start, count)).toEqual(
          all.slice(start, start + count),
        );
      }
    }
  });

  it("does not read off-screen history to display the last page", () => {
    const history = Array.from({ length: 10_000 }, (_, i) => i);
    Object.defineProperty(history, 0, {
      get() {
        throw new Error("read an off-screen message");
      },
    });
    expect(sliceMessageWindow([history, [10_000]], 9_985, 45)).toEqual([
      ...history.slice(9_985),
      10_000,
    ]);
  });
});
