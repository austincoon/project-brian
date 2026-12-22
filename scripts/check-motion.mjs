// Run from the project root with Node 24 and jsdom on NODE_PATH (see README).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { applyRoll, createGame } from "../src/game.js";
import { LOCAL_GAME_KEY } from "../src/session.js";

const { JSDOM } = createRequire(import.meta.url)("jsdom");
const dom = new JSDOM(readFileSync("index.html", "utf8"), { url: "http://localhost/" });
for (const key of ["window", "document", "history", "location", "FormData", "localStorage"]) {
  globalThis[key] = dom.window[key];
}
window.scrollTo = () => {};
let animations = 0;
window.SVGElement.prototype.beginElement = () => { animations++; };
window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
window.HTMLDialogElement.prototype.close = function () {
  this.open = false;
  this.dispatchEvent(new window.Event("close"));
};
const preference = { matches: true };
globalThis.matchMedia = (query) => query.includes("prefers-reduced-motion") ? preference : { matches: false };
globalThis.attempts = 0;
registerHooks({
  load(url, context, next) {
    if (url.endsWith("/src/dice-scene.js")) {
      return {
        shortCircuit: true, format: "module",
        source: 'export function throwDice() { globalThis.attempts++; throw Error("WebGL unavailable"); }',
      };
    }
    if (url.startsWith("https:")) throw Error("Offline test");
    return next(url, context);
  },
});
const state = createGame([{uid: "a", name: "Alex"}, {uid: "b", name: "Brian"}]);
state.phase = "roll";
state.turnUid = "a";
localStorage.setItem(LOCAL_GAME_KEY, JSON.stringify(applyRoll(state, "a", [1, 6])));
const get = (query) => document.querySelector(query);
async function ready(query) {
  for (let tries = 0; tries < 150; tries++) {
    const button = get(query);
    if (button && !button.disabled && !button.hidden) return button;
    await delay(20);
  }
  throw Error("Unavailable control " + query);
}
await import("../src/app.js");
get("#resume-button").click();
(await ready('#move-choices [data-die="1"]')).click();
(await ready('#move-choices [data-die="6"]')).click();
await ready("#roll-button");
assert.equal(globalThis.attempts, 0);
assert.equal(document.querySelectorAll(".static-dice .die-button").length, 2);
assert.equal(get("animateTransform"), null);
assert.equal(animations, 0);
const saved = localStorage.getItem(LOCAL_GAME_KEY);
get("#replay-move-button").click();
assert.equal(get("#move-review").open, true);
assert.equal(document.querySelectorAll("#review-results li").length, 2);
assert.equal(document.querySelectorAll(".review-routes text").length, 2);
get("#move-review").close();
assert.equal(localStorage.getItem(LOCAL_GAME_KEY), saved);
assert.equal(get("#roll-button").disabled, false);
console.log("Reduced motion used static dice and a two-step recap, with unchanged game state.");

preference.matches = false;
get("#replay-move-button").click();
await ready("#roll-button");
assert.equal(animations, 2);
assert.equal(get("#move-review").open, false);
assert.equal(localStorage.getItem(LOCAL_GAME_KEY), saved);
console.log("Normal replay started both SVG moves and returned control without changing the game.");

// Keep both players at Base or on the track, never relying on a particular random roll.
for (let index = 0; index < 4; index++) {
  (await ready("#roll-button")).click();
  for (let count = 0; count < 5; count++) {
    const button = await ready('#roll-button:not([hidden]):enabled, .marble-choice:enabled, .move-choice:enabled');
    if (button.id === "roll-button") break;
    (get(".move-choice:enabled") ?? button).click();
  }
}
await ready("#roll-button");
assert.equal(globalThis.attempts, 1);
assert.equal(document.querySelectorAll(".static-dice .die-button").length, 2);
console.log("Four rolls completed with a failed WebGL renderer, with no repeated setup attempts.");
dom.window.close();
