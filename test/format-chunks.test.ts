import { TextDecoder, TextEncoder } from "util";
import { chunks } from "../app/utils/format";

// jsdom does not expose TextEncoder/TextDecoder as globals, but the
// `chunks` generator relies on them. Provide the Node implementations
// only when they are missing so this stays additive and side-effect free.
if (typeof global.TextEncoder === "undefined") {
  global.TextEncoder = TextEncoder as typeof global.TextEncoder;
}
if (typeof global.TextDecoder === "undefined") {
  global.TextDecoder = TextDecoder as typeof global.TextDecoder;
}

describe("chunks", () => {
  test("yields a space-free string in one piece when it fits the limit", () => {
    const result = [...chunks("helloworld", 1000)];
    expect(result).toEqual(["helloworld"]);
  });

  test("keeps a complete message in one chunk when it fits", () => {
    expect([...chunks("hello world", 11)]).toEqual(["hello world"]);
  });

  test("preserves spaces when Upstash rejoins chunks without a separator", () => {
    const input = '  {"message":"hello   world "}  ';
    const result = [...chunks(input, 5)];
    expect(result.join("")).toBe(input);
    expect(result.every((part) => part.length > 0 && part.length <= 5)).toBe(
      true,
    );
  });

  test("bounds space-free UTF-8 chunks without splitting characters", () => {
    const input = "你好😀😁😂🤣😃😄😅😆";
    const result = [...chunks(input, 6)];
    const encoder = new TextEncoder();
    for (const part of result) {
      expect(encoder.encode(part).length).toBeLessThanOrEqual(6);
    }
    expect(result.join("")).toBe(input);
  });

  test("preserves a byte order mark at a chunk boundary", () => {
    const input = "abcd\uFEFFtext";
    expect([...chunks(input, 4)].join("")).toBe(input);
  });

  test.each([0, -1, 1.5])("rejects an invalid size of %s", (limit) => {
    expect(() => [...chunks("data", limit)]).toThrow(RangeError);
  });

  test("rejects a limit too small for the next character", () => {
    expect(() => [...chunks("😀", 3)]).toThrow(RangeError);
  });

  test("produces no chunks for an empty string", () => {
    expect([...chunks("")]).toEqual([]);
  });
});
