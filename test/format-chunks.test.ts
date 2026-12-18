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

  test("splits on spaces so no word is cut in half", () => {
    // maxBytes small enough to force a split at the space boundary
    const result = [...chunks("hello world", 5)];
    expect(result).toEqual(["hello", " ", "world"]);
  });

  test("concatenating the pieces reproduces the original exactly", () => {
    const input = "the quick brown fox jumps over the lazy dog";
    const result = [...chunks(input, 8)];
    // every produced chunk is non-empty
    expect(result.every((c) => c.length > 0)).toBe(true);
    // Upstash sync reassembles its payload with join(""), so the
    // round trip has to be lossless, spaces included
    expect(result.join("")).toBe(input);
  });

  test("round-trips a JSON payload without losing spaces", () => {
    const input = JSON.stringify({
      msg: "hello world this is a synced chat message",
    });
    const result = [...chunks(input, 20)];
    expect(result.join("")).toBe(input);
  });

  test("round-trips leading and repeated spaces", () => {
    for (const input of [" hello world again", "a  b  c  d  e"]) {
      expect([...chunks(input, 5)].join("")).toBe(input);
    }
  });

  test("never emits a chunk larger than maxBytes for a long space-free run", () => {
    // synced data can contain long base64 images with no spaces at
    // all; one oversized chunk would exceed the Upstash request limit
    const input = "data:image/png;base64," + "Ab3+/=".repeat(200);
    const result = [...chunks(input, 100)];
    const encoder = new TextEncoder();
    expect(
      result.every((c) => encoder.encode(c).length <= 100),
    ).toBe(true);
    expect(result.join("")).toBe(input);
  });

  test("never splits in the middle of a multi-byte character", () => {
    // each emoji is 4 UTF-8 bytes; a naive byte cut would corrupt them
    const input = "😀😁😂🤣😃😄😅😆";
    const result = [...chunks(input, 6)];
    // a corrupted cut would surface as the replacement character
    expect(result.join("")).not.toContain("�");
    expect(result.join("")).toBe(input);
  });

  test("produces no chunks for an empty string", () => {
    expect([...chunks("")]).toEqual([]);
  });
});
