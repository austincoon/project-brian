import { test } from "node:test";
import assert from "node:assert/strict";
import { BOARD_HOLES, PLAYER_MARKS, PLAYER_ORDER, renderBoard } from "../src/board.js";
import { createGame } from "../src/game.js";

class Element {
  constructor(tag) {
    this.tag = tag;
    this.attrs = {};
    this.children = [];
  }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  setAttribute(name, value) { this.attrs[name] = value; }
  addEventListener() {}
  get classList() { return { add: (name) => { this.attrs.class += " " + name; } }; }
  all() { return [this, ...this.children.flatMap((item) => item.all())]; }
}

function fixture(options) {
  const original = globalThis.document;
  try {
    globalThis.document = { createElementNS: (_, tag) => new Element(tag) };
    const container = new Element("div");
    renderBoard(container, options);
    return container.all();
  } finally {
    if (original) globalThis.document = original;
    else delete globalThis.document;
  }
}

const game = createGame(PLAYER_ORDER.map((name) => ({ uid: name, name })));
const marbles = Object.values(game.pieces);

test("all 89 holes and marble hit areas survive the finish, with four distinct seat symbols", () => {
  const nodes = fixture({ marbles });
  const holes = nodes.filter((n) => n.attrs["data-hole-id"]);
  assert.deepEqual(holes.map((n) => n.attrs["data-hole-id"]), BOARD_HOLES.map((hole) => hole.id));
  assert.equal(nodes.filter((n) => n.attrs.class === "marble-hit-area" && n.attrs.r === 26).length, 20);
  const marks = nodes.filter((n) => n.attrs.class === "seat-emblem").map((n) => n.textContent);
  assert.deepEqual(marks, PLAYER_ORDER.map((color) => PLAYER_MARKS[color]));
  assert.equal(new Set(marks).size, 4);
});

test("preview, play and recap boards have independent SVG definitions", () => {
  const ids = ["preview-", "", "review-"].flatMap((idPrefix) =>
    fixture({ idPrefix, marbles }).map((n) => n.attrs.id).filter(Boolean));
  assert.equal(ids.length, new Set(ids).size);
  for (const prefix of ["preview-", "", "review-"]) {
    for (const color of PLAYER_ORDER) assert.ok(ids.includes(prefix + "finish-" + color));
  }
});

test("a static recap numbers both landings and traces the intervening holes without animation", () => {
  const review = [
    { fromPositionId: "base:red:0", destinationId: "track:2" },
    { fromPositionId: "track:2", destinationId: "track:4", path: ["track:3","track:4"] },
  ];
  const nodes = fixture({ review, reducedMotion: true });
  const layer = nodes.find((n) => n.attrs.class === "review-routes");
  assert.deepEqual(layer.all().filter((n) => n.tag === "text").map((n) => n.textContent), [1, 2]);
  assert.equal(layer.all().filter((n) => n.tag === "polyline").at(-1).attrs.points.split(" ").length, 3);
  assert.ok(!nodes.some((n) => n.tag === "animateTransform"));
});

test("selection, capture and open landing use distinct non-color cues", () => {
  const nodes = fixture({
    marbles, selectedMarbleId: "red:0", captureTargetIds: ["blue:0"],
    legalDestinationIds: ["track:5", "track:6"], captureDestinations: ["track:5"],
    destinationDice: { "track:5": [3], "track:6": [4] },
  });
  assert.equal(nodes.filter((n) => n.attrs.class === "selection-corners").length, 2);
  assert.equal(nodes.filter((n) => n.attrs.class === "landing-diamond").length, 1);
  assert.equal(nodes.find((n) => n.attrs.class === "capture-mark").textContent, "×");
});
