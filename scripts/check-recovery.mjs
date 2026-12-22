import { createRequire } from "node:module";
import fs from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
// Optional integration check. See README for emulator and test-only packages.
// Run from the project root. All three identities belong to the local demo project.
const req = createRequire(import.meta.url);
const { JSDOM } = req("jsdom");
const { EventSource } = req("eventsource");
const { initializeApp } = req("firebase/app"),
  api = req("firebase/database");
const { createMockUserToken } = req("@firebase/util");
const base = "http://127.0.0.1:9185",
  projectId = "demo-brian";
const rules = await fetch(base + "/.settings/rules.json?ns=" + projectId, {
  method: "PUT",
  headers: { Authorization: "Bearer owner" },
  body: fs.readFileSync("database.rules.json"),
});
assert.equal(rules.status, 200);
const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: base });
for (const key of ["window", "document", "history", "location", "FormData", "localStorage"])
  globalThis[key] = dom.window[key];
window.scrollTo = () => {};
globalThis.matchMedia = () => ({ matches: false });
globalThis.confirm = () => true;
globalThis.EventSource = EventSource;
localStorage.setItem("project-brian-quick-play", "true");
const clients = {};
globalThis.api = api;
globalThis.clients = clients;
function client(uid) {
  const token = createMockUserToken({ sub: uid, user_id: uid }, projectId);
  const app = initializeApp({ projectId, databaseURL: base + "?ns=" + projectId }, uid);
  const db = api.getDatabase(app);
  api.connectDatabaseEmulator(db, "127.0.0.1", 9185, { mockUserToken: token });
  clients[uid] = { app, user: { uid, getIdToken: async () => token }, db };
  // Substitute the SDK and anonymous login only in memory. Keep the real REST
  // transactions, event stream, presence listeners and UI handlers under test.
  const src = fs
    .readFileSync("src/firebase.js", "utf8")
    .replace(
      /async function services\(\)[\s\S]*?async function databaseUrl/,
      "async function services(){return clients." + uid + "} async function databaseUrl",
    )
    .replace(
      /export async function signIn\(\)[\s\S]*?export async function createRoom/,
      "export async function signIn(){return clients." + uid + ".user} export async function createRoom",
    )
    .replace(/https:\/\/aggravation-game-default-rtdb.firebaseio.com/g, base)
    .replace(".json?auth=", ".json?ns=demo-brian&auth=")
    .replace(/import\("https:.*?firebase-database.js"\)/, "globalThis.api")
    .replace("./room.js", new URL("../src/room.js", import.meta.url).href);
  assert.ok(src.includes('databaseURL: "' + base + '"'));
  assert.ok(!src.includes("firebaseio.com") && !src.includes("www.gstatic.com"));
  return "data:text/javascript;base64," + Buffer.from(src).toString("base64");
}
for (const key of ["addEventListener", "removeEventListener"]) globalThis[key] = window[key].bind(window);
const host = client("host"),
  guest = await import(client("guest")),
  stranger = await import(client("stranger"));
const source = fs
  .readFileSync("src/app.js", "utf8")
  .replace("./firebase.js", host)
  .replaceAll('from "./', 'from "' + new URL("../src/", import.meta.url).href);
await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const el = (id) => document.getElementById(id);
async function until(fn, msg) {
  for (let i = 0; i < 120; i++) {
    if (fn()) return;
    await wait(50);
  }
  throw Error(
    msg +
      " " +
      ["home-error", "lobby-status", "room-connection", "turn-status", "online-status"]
        .map((x) => el(x).textContent)
        .join("|"),
  );
}
await until(() => el("online-status").dataset.state === "ready", "login");
el("host-name").value = "Host";
el("create-room-form").requestSubmit();
await until(() => el("lobby-code").textContent.length === 6, "create");
const code = el("lobby-code").textContent;
console.log("created", code);
await guest.joinRoom(code, "Guest");
let members;
const stop = guest.subscribeToPresence(code, "guest", (v) => (members = v));
await until(() => members?.size === 2, "presence");
await until(() => !el("start-game-button").disabled, "join");
el("add-bot-button").click();
await until(() => el("lobby-status").textContent.includes("3 players"), "add bot");
el("start-game-button").click();
await until(() => !el("roll-button").disabled && !el("roll-button").closest("[data-screen]").hidden, "start");
console.log("game started");
const resumed = await guest.joinRoom(code, "Other name");
assert.equal(resumed.room.players.guest.name, "Guest");
await assert.rejects(stranger.joinRoom(code, "Other"), /already started/);
await assert.rejects(api.get(api.ref(clients.stranger.db, "presence/" + code)));
console.log("guest restored, stranger refused");
api.goOffline(clients.guest.db);
await until(() => el("room-connection").textContent.includes("Guest disconnected"), "offline");
api.goOnline(clients.guest.db);
await until(() => el("room-connection").hidden, "reconnect");
console.log("disconnect and reconnect passed");
// Fix both opening rolls below the guest's 12 to avoid random tie-breaks.
const original = crypto.getRandomValues.bind(crypto);
crypto.getRandomValues = (bytes) => (bytes.length === 1 ? bytes.fill(2) : original(bytes));
el("roll-button").click();
await until(() => el("game-title").textContent.includes("Guest"), "roll");
await wait(150);
el("main-menu-button").click();
await until(
  () => !el("online-resume").hidden && !el("online-resume").closest("[data-screen]").hidden,
  "menu",
);
await until(() => members?.size === 1, "host left");
el("resume-online-button").click();
await until(() => members?.size === 2 && !el("game-title").closest("[data-screen]").hidden, "resume host");
assert.ok(el("game-title").textContent.includes("Guest"));
console.log("host returned with guest turn preserved");
const { applyOpeningRoll } = await import("../src/game.js");
window.dispatchEvent(new window.Event("offline"));
await guest.updateRoomTransaction(code, (room) => ({
  ...room,
  game: applyOpeningRoll(room.game, "guest", [6, 6]),
}));
await wait(600);
assert.equal((await guest.readRoom(code)).game.turnUid, "npc-2");
window.dispatchEvent(new window.Event("online"));
await until(() => el("game-title").textContent.includes("NPC"), "bot restored");
await until(() => el("game-title").textContent.includes("Guest"), "bot completed");
await wait(500);
const after = (await guest.readRoom(code)).game;
assert.equal(after.stats["npc-2"].openingRolls, 1);
console.log("host reconnected on bot turn, one bot opening roll");
el("end-game-button").click();
await until(() => el("online-resume").hidden && !el("online-resume").closest("[data-screen]").hidden, "end");
console.log("ended game cleared");
stop();
for (const { db } of Object.values(clients)) api.goOffline(db);
dom.window.close();
process.exit(0);
