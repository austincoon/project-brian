// One read at a time. Notifications received during a read require one more snapshot.
export function watchSnapshots({ open, read, receive, offline, retryMs = 1000 }) {
  let closed = false;
  let generation = 0;
  let source, timer, deadline;
  let delay = retryMs;

  function reset() {
    generation++;
    clearTimeout(timer);
    clearTimeout(deadline);
    source?.close();
    source = null;
  }

  async function connect() {
    reset();
    const id = generation;
    const current = () => !closed && id === generation;
    let reading = false;
    let dirty = false;
    function lost() {
      if (!current()) return;
      reset();
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 15000);
      offline();
    }
    function limit() {
      clearTimeout(deadline);
      deadline = setTimeout(lost, 20000);
    }
    async function refresh() {
      if (!current()) return;
      dirty = true;
      if (reading) return;
      reading = true;
      try {
        while (dirty && current()) {
          dirty = false;
          limit();
          const snapshot = await read();
          if (!current()) return;
          clearTimeout(deadline);
          delay = retryMs;
          // A newer notification already superseded this response.
          if (!dirty) receive(snapshot);
        }
      } catch {
        lost();
      } finally {
        reading = false;
      }
    }

    limit();
    try {
      const stream = await open();
      if (!current()) return stream.close();
      source = stream;
      // Firebase sends a put on initial connection, including after reconnect.
      for (const type of ["put", "patch"]) source.addEventListener(type, refresh);
      for (const type of ["cancel", "auth_revoked", "error"]) source.addEventListener(type, lost);
    } catch {
      lost();
    }
  }
  function disconnected() {
    reset();
    offline();
  }
  globalThis.addEventListener?.("offline", disconnected);
  globalThis.addEventListener?.("online", connect);
  connect();
  return () => {
    closed = true;
    reset();
    globalThis.removeEventListener?.("offline", disconnected);
    globalThis.removeEventListener?.("online", connect);
  };
}

export function activeSeat(room, uid) {
  return Boolean(
    room?.players?.[uid] &&
    room.status === "playing" &&
    ["opening-roll", "roll", "move"].includes(room.game?.phase),
  );
}

// Each tab owns a separate connection. Register cleanup before announcing it.
export function trackPresence(api, db, code, uid, update) {
  const room = api.ref(db, "presence/" + code);
  let connection,
    stopped = false;
  const stopMembers = api.onValue(
    room,
    (snapshot) => {
      if (!stopped) update(new Set(Object.keys(snapshot.val() ?? {})));
    },
    () => {
      if (!stopped) update(null);
    },
  );
  const stopConnection = api.onValue(api.ref(db, ".info/connected"), async (snapshot) => {
    if (stopped) return;
    if (!snapshot.val()) {
      connection = null;
      update(null);
      return;
    }
    const entry = api.push(api.child(room, uid));
    connection = entry;
    try {
      await api.onDisconnect(entry).remove();
      if (connection === entry && !stopped) await api.set(entry, true);
    } catch {
      if (!stopped && connection === entry) update(null);
    }
  });
  return () => {
    stopped = true;
    stopConnection();
    stopMembers();
    if (connection) api.remove(connection).catch(() => {});
  };
}
