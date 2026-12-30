import { mergeAppState } from "../app/utils/sync";
import { StoreKey } from "../app/constant";

const session = (
  messages: { id: string; date: string }[],
  lastUpdate: number,
) => ({ id: "s1", messages, lastUpdate }) as any;

describe("mergeAppState chat sessions", () => {
  test("bumps lastUpdate when newer remote messages are merged", () => {
    const old = new Date("2026-01-01T10:00:00Z").toLocaleString();
    const newer = new Date("2026-02-01T10:00:00Z").toLocaleString();
    const local: any = {
      [StoreKey.Chat]: {
        sessions: [
          session([{ id: "m1", date: old }], new Date(old).getTime()),
        ],
      },
    };
    const remote: any = {
      [StoreKey.Chat]: {
        sessions: [
          session(
            [
              { id: "m1", date: old },
              { id: "m2", date: newer },
            ],
            new Date(newer).getTime(),
          ),
        ],
      },
    };

    mergeAppState(local, remote);

    const merged = local[StoreKey.Chat].sessions[0];
    expect(merged.messages).toHaveLength(2);
    expect(merged.lastUpdate).toBe(new Date(newer).getTime());
  });
});
