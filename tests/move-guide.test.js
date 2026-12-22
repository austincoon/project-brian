import test from "node:test";
import assert from "node:assert/strict";
import { applyMove, applyRoll, createGame, getLegalMoves } from "../src/game.js";
import { BOARD_HOLES, HOME_POSITIONS, START_POSITIONS, TRACK_ORDER } from "../src/board.js";
import { groupDestinations, previewMove, blockedReason } from "../src/move-guide.js";

function position() {
  return { ...createGame([{ uid: "a", name: "Ann" }, { uid: "b", name: "Brian" }]), phase: "roll", turnUid: "a" };
}

function choices(s) {
  return groupDestinations(getLegalMoves(s, "a"), "a:0");
}

test("both roll orders let a player choose either die and previews never change the saved position", () => {
  for (const dice of [[6, 1], [1, 6]]) {
    const s = applyRoll(position(), "a", dice);
    const before = structuredClone(s);
    const group = choices(s).get(START_POSITIONS.red);
    assert.deepEqual(group.map((move) => move.die), dice);
    for (const move of group) {
      const other = 7 - move.die;
      assert.ok(previewMove(s, move).detail.startsWith("Keep " + other));
      assert.deepEqual(applyMove(s, "a", move.pieceId, move.destination, move.die).remainingDice, [other]);
    }
    assert.deepEqual(s, before);
  }
});

test("doubles and single-die destinations require no picker", () => {
  for (const dice of [[6, 6], [1, 2]]) {
    const group = choices(applyRoll(position(), "a", dice)).get(START_POSITIONS.red);
    assert.equal(group.length, 1);
  }
});

test("Gambit exits group by destination and show captures without moving the opponent", () => {
  const s = position();
  Object.assign(s.pieces["a:0"], { positionId: "center", progress: 4 });
  Object.assign(s.pieces["b:0"], { positionId: "track:6", progress: 16 });
  const rolled = applyRoll(s, "a", [1, 6]);
  const exits = choices(rolled);
  assert.equal(exits.size, 4);
  for (const group of exits.values()) assert.equal(group.length, 2);
  for (const move of exits.get("track:6")) assert.match(previewMove(rolled, move).title, /Capture Brian/);
  assert.equal(rolled.pieces["b:0"].positionId, "track:6");
});

test("last Home entry previews a win, and blocked rolls explain exact distance", () => {
  const s = position();
  for (let i = 1; i < 5; i++) Object.assign(s.pieces["a:" + i], {
    positionId: HOME_POSITIONS.red[i], progress: 47 + i,
  });
  Object.assign(s.pieces["a:0"], { positionId: TRACK_ORDER[(TRACK_ORDER.indexOf(START_POSITIONS.red) + 45) % 48], progress: 45 });
  const rolled = applyRoll(s, "a", [2, 5]);
  const [move] = choices(rolled).get(HOME_POSITIONS.red[0]);
  assert.equal(previewMove(rolled, move).detail, "Wins the game");
  assert.match(blockedReason(s, "a", [3, 4]), /exact 2/);
  assert.match(blockedReason(position(), "a", [4, 5]), /Base/);
});

test("a blocked second die and bonus roll are both announced", () => {
  const s = position();
  Object.assign(s.pieces["a:0"], { positionId: HOME_POSITIONS.red[2], progress: 49 });
  const rolled = applyRoll(s, "a", [2, 2]);
  const [move] = choices(rolled).get(HOME_POSITIONS.red[4]);
  assert.match(previewMove(rolled, move).detail, /2 blocked · Doubles · Roll again/);
});

test("expanded 26-unit touch targets do not overlap", () => {
  for (const a of BOARD_HOLES) for (const b of BOARD_HOLES) {
    if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 52);
  }
});
