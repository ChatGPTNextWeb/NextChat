// The minimal shape mergeSessions needs from a chat session. Keeping this
// structural (instead of importing ChatSession) makes the merge logic usable
// and testable without initializing the zustand stores that sync.ts wires up.
type MergeableMessage = { id: string; date: string };
type MergeableSession = {
  id: string;
  lastUpdate: number;
  messages: MergeableMessage[];
};

/**
 * Merge remote chat sessions into the local ones.
 *
 * Messages are deduplicated by id and sorted chronologically. A session's
 * `lastUpdate` is advanced to the newest merged message so that the session
 * list (sorted by `lastUpdate`) reflects remote activity. It is only ever
 * moved forward — older duplicate messages never pull it backwards.
 */
export function mergeSessions<T extends { sessions: MergeableSession[] }>(
  localState: T,
  remoteState: T,
): T {
  const localSessions: Record<string, MergeableSession> = {};
  localState.sessions.forEach((s) => (localSessions[s.id] = s));

  remoteState.sessions.forEach((remoteSession) => {
    // skip empty chats
    if (remoteSession.messages.length === 0) return;

    const localSession = localSessions[remoteSession.id];
    if (!localSession) {
      // if remote session is new, just merge it
      localState.sessions.push(remoteSession);
    } else {
      // if both have the same session id, merge the messages
      const localMessageIds = new Set(localSession.messages.map((v) => v.id));
      remoteSession.messages.forEach((m) => {
        if (!localMessageIds.has(m.id)) {
          localSession.messages.push(m);
        }
      });

      // sort local messages with date field in asc order
      localSession.messages.sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
      );

      // WebDAV can merge newer messages into an existing session without
      // touching session.lastUpdate. Keep it at the newest message time so the
      // session list (sorted by lastUpdate) reflects the merged activity.
      const newestMessageTime = localSession.messages.reduce(
        (max, message) => Math.max(max, new Date(message.date).getTime()),
        0,
      );
      if (newestMessageTime > localSession.lastUpdate) {
        localSession.lastUpdate = newestMessageTime;
      }
    }
  });

  // sort local sessions with date field in desc order
  localState.sessions.sort(
    (a, b) =>
      new Date(b.lastUpdate).getTime() - new Date(a.lastUpdate).getTime(),
  );

  return localState;
}
