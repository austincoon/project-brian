import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { applyMove, applyOpeningRoll, applyRoll, createGame, getLegalMoves, startGame } from "../src/game.js";
import { loadLocalGame } from "../src/session.js";
import { activeSeat, watchSnapshots } from "../src/room.js";
import { HOME_POSITIONS } from "../src/board.js";

function approach() {
  const players = ["a", "b"].map((uid) => ({ uid, name: uid }));
  let s = startGame(createGame(players), "a");
  s = applyOpeningRoll(s, "a", [5, 5]);
  s = applyOpeningRoll(s, "b", [2, 2]);
  s = applyRoll(s, "a", [1, 1]);
  s = applyMove(s, "a", "a:0", "track:2", 1);
  return applyMove(s, "a", "a:0", "track:3", 1);
}

test("a Gambit entry blocks only that marble until a later roll, including after resume", () => {
  for (const die of [1, 6]) {
    const s = applyMove(applyRoll(approach(), "a", [4, die]), "a", "a:0", "center", 4);
    const restored = loadLocalGame({ getItem: () => JSON.stringify(s) });
    assert.deepEqual(restored, s);
    const moves = getLegalMoves(restored, "a");
    assert.equal(moves.length, 4);
    assert.ok(moves.every((m) => m.kind === "leave-base"));
    assert.throws(() => applyMove(s, "a", "a:0", "track:6", die));
    const next = applyMove(s, "a", "a:1", "track:2", die);
    const later = applyRoll(applyRoll(next, "b", [3, 4]), "a", [die, 3]);
    assert.equal(getLegalMoves(later, "a").filter((m) => m.kind === "exit-gambit").length, 4);
  }
});

test("no other move ends the roll, including for a legacy save and a doubles bonus", () => {
  const s = approach();
  const color = s.players[0].color;
  for (let i = 1; i <= 4; i++)
    Object.assign(s.pieces["a:" + i], {
      positionId: HOME_POSITIONS[color][i],
      progress: 47 + i,
    });
  const next = applyMove(applyRoll(s, "a", [4, 6]), "a", "a:0", "center", 4);
  assert.equal(next.turnUid, "b");
  const legacy = { ...next, phase: "move", turnUid: "a", dice: [4, 6], remainingDice: [6] };
  assert.deepEqual(loadLocalGame({ getItem: () => JSON.stringify(legacy) }), next);
  Object.assign(s.pieces["a:0"], { positionId: "track:6", progress: 4 });
  const bonus = applyMove(applyRoll(s, "a", [1, 1]), "a", "a:0", "center", 1);
  assert.equal(bonus.phase, "roll");
  assert.equal(bonus.turnUid, "a");
  assert.ok(getLegalMoves(applyRoll(bonus, "a", [1, 2]), "a").some((m) => m.kind === "exit-gambit"));
});

test("only an active member can resume", () => {
  const room = { status: "playing", players: { a: {} }, game: approach() };
  assert.ok(activeSeat(room, "a"));
  assert.ok(!activeSeat(room, "guest"));
  assert.ok(!activeSeat(null, "a"));
  for (const phase of ["finished", "ended"]) {
    room.game.phase = phase;
    assert.ok(!activeSeat(room, "a"));
  }
});

class Stream extends EventTarget {
  close() {
    this.closed = true;
  }
  send(type) {
    this.dispatchEvent(new Event(type));
  }
}

test("overlapping notifications coalesce and closed rooms cannot deliver late reads", async (t) => {
  const stream = new Stream();
  const pending = [],
    received = [];
  const stop = watchSnapshots({
    open: () => stream,
    read: () => new Promise((resolve) => pending.push(resolve)),
    receive: (room) => received.push(room),
    offline: assert.fail,
  });
  t.after(stop);
  await tick();
  stream.send("put");
  stream.send("patch");
  stream.send("patch");
  assert.equal(pending.length, 1);
  pending.shift()("old");
  await tick();
  assert.equal(pending.length, 1);
  pending.shift()("current");
  await tick();
  stream.send("put");
  stop();
  pending.shift()("late");
  await tick();
  assert.deepEqual(received, ["current"]);
  assert.ok(stream.closed);
});

test("a lost connection reopens, ignores the old read and delivers a fresh snapshot", async (t) => {
  const streams = [],
    events = [];
  let finish;
  const opened = Promise.withResolvers();
  const stop = watchSnapshots({
    open() {
      streams.push(new Stream());
      if (streams.length === 2) opened.resolve();
      return streams.at(-1);
    },
    retryMs: 1,
    read: () =>
      streams.length === 1
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : "fresh",
    offline: () => events.push("offline"),
    receive: (value) => events.push(value),
  });
  t.after(stop);
  await tick();
  streams[0].send("put");
  streams[0].send("error");
  await opened.promise;
  await tick();
  streams[1].send("put");
  finish("old");
  await tick();
  assert.deepEqual(events, ["offline", "fresh"]);
  assert.ok(streams[0].closed);
});
