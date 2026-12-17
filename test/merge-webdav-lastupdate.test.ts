import { describe, expect, test } from "@jest/globals";
import { mergeSessions } from "../app/utils/merge-sessions";

// Minimal shape of a chat session needed by mergeSessions. `date` is an ISO
// string and `lastUpdate` is a millisecond timestamp (Date.now()).
function session(id: string, lastUpdate: number, messages: any[]) {
  return { id, lastUpdate, messages };
}
function message(id: string, date: string) {
  return { id, date } as any;
}

describe("WebDAV chat merge advances session.lastUpdate", () => {
  test("advances lastUpdate to the newest merged message time", () => {
    const local = {
      sessions: [
        session("s1", Date.parse("2026-01-01T00:00:00Z"), [
          message("m1", "2026-01-01T00:00:00Z"),
        ]),
      ],
    };
    const remote = {
      sessions: [
        session("s1", Date.parse("2026-01-01T00:00:00Z"), [
          message("m1", "2026-01-01T00:00:00Z"),
          message("m2", "2026-01-02T12:00:00Z"),
        ]),
      ],
    };

    mergeSessions(local, remote);

    expect(local.sessions[0].lastUpdate).toBe(
      Date.parse("2026-01-02T12:00:00Z"),
    );
  });

  test("never moves lastUpdate backwards for older duplicate messages", () => {
    const newer = Date.parse("2026-02-01T00:00:00Z");
    const local = {
      sessions: [
        session("s1", newer, [
          message("m1", "2026-02-01T00:00:00Z"),
        ]),
      ],
    };
    const remote = {
      sessions: [
        session("s1", Date.parse("2026-01-01T00:00:00Z"), [
          message("old", "2026-01-01T00:00:00Z"),
        ]),
      ],
    };

    mergeSessions(local, remote);

    expect(local.sessions[0].lastUpdate).toBe(newer);
  });

  test("deduplicates messages by id and reflects the newest present message", () => {
    const local = {
      sessions: [
        session("s1", 0, [message("m1", "2026-03-01T00:00:00Z")]),
      ],
    };
    // "m1" is a duplicate with a later date; on merge the existing message is
    // kept, so lastUpdate must stay at the locally stored message time.
    const remote = {
      sessions: [
        session("s1", 0, [
          message("m1", "2026-04-01T00:00:00Z"),
          message("m2", "2026-03-02T00:00:00Z"),
        ]),
      ],
    };

    mergeSessions(local, remote);

    const s = local.sessions[0];
    expect(s.messages.filter((m) => m.id === "m1")).toHaveLength(1);
    expect(s.messages).toHaveLength(2);
    expect(s.lastUpdate).toBe(Date.parse("2026-03-02T00:00:00Z"));
  });
});
