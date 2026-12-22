import { blockedReason, groupDestinations, previewMove } from "./move-guide.js";
import { previewRoute, HOLES_BY_ID, PLAYER_ORDER, PLAYER_MARKS, PLAYERS, describeMove, renderBoard } from "./board.js";
import { chooseBotMove, normalizeBotSkill } from "./bot.js";
import { getPlayerDiceRows, getPlayerProgress, rollDice } from "./dice.js";
import { LOCAL_GAME_KEY, loadLocalGame, readStored, writeStored } from "./session.js";
import { loadTurnReplay, saveTurnReplay } from "./replay.js";
import { playSound, setSoundEnabled, unlockSound } from "./sound.js";
import { applyTheme, loadTheme } from "./theme.js";
import {
  applyMove,
  applyOpeningRoll,
  applyRoll,
  createGame,
  endGame,
  gameActionKey,
  getLegalMoves,
  restoreGambitTurn,
  startGame,
} from "./game.js";
import {
  createRoom,
  joinRoom,
  leaveRoom,
  signIn,
  readRoom,
  subscribeToPresence,
  subscribeToRoom,
  updateRoomTransaction,
} from "./firebase.js";

import { activeSeat } from "./room.js";

const screens = [...document.querySelectorAll("[data-screen]")];
const createRoomForm = document.querySelector("#create-room-form");
const joinRoomForm = document.querySelector("#join-room-form");
const homeError = document.querySelector("#home-error");
const roomCodeInput = document.querySelector("#room-code");
const localModeButton = document.querySelector("#local-mode-button");
const settingsButton = document.querySelector("#settings-button");
const settingsDialog = document.querySelector("#settings-dialog");
const themeInputs = [...settingsDialog.querySelectorAll("[name='theme']")];
const setupForm = document.querySelector("#local-game-form");
const playerInputs = [...setupForm.querySelectorAll("[name='playerName']")];
const botInputs = [...setupForm.querySelectorAll("[data-bot-for]")];
const lobbyCode = document.querySelector("#lobby-code");
const inviteLink = document.querySelector("#invite-link");
const copyInviteButton = document.querySelector("#copy-invite-button");
const playerList = document.querySelector("#player-list");
const lobbyStatus = document.querySelector("#lobby-status");
const startButton = document.querySelector("#start-game-button");
const addBotButton = document.querySelector("#add-bot-button");
const removeBotButton = document.querySelector("#remove-bot-button");
const leaveButton = document.querySelector("#leave-room-button");
const phaseLabel = document.querySelector("#phase-label");
const gameTitle = document.querySelector("#game-title");
const mainMenuButton = document.querySelector("#main-menu-button");
const newGameButton = document.querySelector("#new-game-button");
const gameSidebar = document.querySelector(".game-sidebar");
const board = document.querySelector("#board");
const dieChoice = document.querySelector("#die-choice");
const dieOptions = document.querySelector("#die-options");
const gameActions = document.querySelector(".game-actions");
const compactLayout = matchMedia("(max-width: 760px), (max-width: 1050px) and (max-height: 520px) and (orientation: landscape)");
gameActions.open = !compactLayout.matches;
compactLayout.addEventListener?.("change", () => { gameActions.open = !compactLayout.matches; });
const diceRollStage = document.querySelector("#dice-roll-stage");
const rollButton = document.querySelector("#roll-button");
const replayMoveButton = document.querySelector("#replay-move-button");
const reviewDialog = document.querySelector("#move-review");

const endGameButton = document.querySelector("#end-game-button");
const turnStatus = document.querySelector("#turn-status");
const progressBoardList = document.querySelector("#progress-board-list");
const victoryWinner = document.querySelector("#victory-winner");
const victoryStats = document.querySelector("#victory-stats");
const victoryRestartButton = document.querySelector("#victory-restart-button");
const victoryMenuButton = document.querySelector("#victory-menu-button");
const victoryStatus = document.querySelector("#victory-status");
const helpDialog = document.querySelector("#help-dialog");
const quickPlayInput = document.querySelector("#quick-play");
const soundInput = document.querySelector("#sound-effects");
const botSkillInputs = [...settingsDialog.querySelectorAll("[name='bot-skill']")];
const turnGuideTitle = document.querySelector("#turn-guide-title");
const turnGuideCopy = document.querySelector("#turn-guide-copy");
const turnDice = document.querySelector("#turn-dice");
const resumePanel = document.querySelector("#resume-panel");
const moveChoices = document.querySelector("#move-choices");
const onlineStatus = document.querySelector("#online-status");
const retryOnlineButton = document.querySelector("#retry-online-button");
const saveStatus = document.querySelector("#save-status");
let storage;
try { storage = window.localStorage; } catch { /* Play remains available without storage. */ }
let savedLocalGame = loadLocalGame(storage);
let savedState = null;
let lastActivityKey = null;
let activity = [];
let roomWatchToken = 0;

let firebaseUser = null;
let onlineRoom = null;
let onlineRoomCode = null;
let unsubscribeRoom = null;
let stopPresence = null;
let roomReady = false;
let connectedPlayers = null;
const seenPlayers = new Set();
const onlineResume = document.querySelector("#online-resume");
const resumeOnlineButton = document.querySelector("#resume-online-button");
const roomConnection = document.querySelector("#room-connection");
const lobbyConnection = document.querySelector("#lobby-connection");
const reconnectMessage = "Connection lost. Reconnecting automatically…";
const resumeKey = () => "project-brian-room-" + firebaseUser.uid;
let lastRoom = null;
let resumeVersion = 0;

function rememberRoom(code) {
  resumeVersion++;
  lastRoom = code;
  writeStored(storage, resumeKey(), code);
  onlineResume.hidden = !code;
  document.querySelector("#online-resume-code").textContent = code ? "Online room " + code : "";
}

async function checkResume() {
  if (!firebaseUser || !lastRoom) return;
  const version = ++resumeVersion;
  const code = lastRoom;
  try {
    const room = await readRoom(code);
    if (version === resumeVersion) rememberRoom(activeSeat(room, firebaseUser.uid) ? code : null);
  } catch {
    // A temporary network error does not invalidate an existing seat.
    if (version === resumeVersion) rememberRoom(code);
  }
}

resumeOnlineButton.addEventListener("click", () => {
  if (lastRoom) runOnlineAction(() => watchRoom(lastRoom));
});

function showConnections() {
  let message = "";
  if (onlineRoom && !roomReady) message = reconnectMessage;
  else if (onlineRoom && connectedPlayers) {
    const absent = sortedPlayers(onlineRoom).filter(({ uid }) =>
      uid !== firebaseUser.uid && !isBotUid(uid) && !connectedPlayers.has(uid));
    const missing = absent.map(({ name, uid }) =>
      name + (seenPlayers.has(uid) ? " disconnected" : " · connection unconfirmed"));
    if (absent.some(({ uid }) => uid === onlineRoom.hostUid && seenPlayers.has(uid))
      && gameMode === "online" && isBotUid(gameState?.turnUid)) {
      missing.push("NPC play is paused until the host returns.");
    }
    message = missing.join(" · ");
  }
  for (const element of [roomConnection, lobbyConnection]) {
    element.textContent = message;
    element.hidden = !message;
  }
}

function stopRoomListeners() {
  unsubscribeRoom?.();
  stopPresence?.();
  stopPresence = unsubscribeRoom = null;
  connectedPlayers = null;
  seenPlayers.clear();
  roomReady = false;
  clearTimeout(botTimer);
}
let onlineBusy = false;
let gameMode = null;
let gameState = null;
let selectedMarbleId = null;
let statusMessage = "";
let actionLocked = false;
let replayInProgress = false;
let pendingMoveReplay = null;
let lastTurnReplay = [];
let botTimer = null;
let lastDiceByUid = {};
let lastDiceRollKey = null;
let diceScene = null;
let diceRollToken = 0;
let diceRollCancel = null;
let diceRendererUnavailable = false;
let diceInMotion = false;
let lastLocalPhysicalRoll = null;
let moveUnlockDelayMs = 0;
let victoryHoldUntil = 0;
let victoryTimer = null;
let diceStageTimer = null;
let celebratedGameKey = null;
let turnCueKey = null;

const activeTheme = applyTheme(document.documentElement, storage, loadTheme(storage));
themeInputs.find(({ value }) => value === activeTheme).checked = true;
quickPlayInput.checked = readStored(storage, "project-brian-quick-play", false) === true;
document.documentElement.dataset.quickPlay = quickPlayInput.checked;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const quickMotion = () => quickPlayInput.checked || reducedMotion.matches;
function syncMotion() {
  document.querySelector("#motion-note").textContent = reducedMotion.matches
    ? "System reduced motion is on. Dice and replays stay still."
    : "Use still dice and a numbered replay map.";
  if (quickMotion()) diceRollCancel?.(new Error("Using static dice."));
}
syncMotion();
reducedMotion.addEventListener?.("change", syncMotion);
quickPlayInput.addEventListener("change", () => {
  document.documentElement.dataset.quickPlay = quickPlayInput.checked;
  syncMotion();
  writeStored(storage, "project-brian-quick-play", quickPlayInput.checked);
});
soundInput.checked = readStored(storage, "project-brian-sound", true) !== false;
setSoundEnabled(soundInput.checked);
soundInput.addEventListener("change", () => {
  setSoundEnabled(soundInput.checked);
  writeStored(storage, "project-brian-sound", soundInput.checked);
  if (soundInput.checked) { unlockSound(); playSound("settle"); }
});
let botSkill = normalizeBotSkill(readStored(storage, "project-brian-bot-skill", "normal"));
for (const input of botSkillInputs) {
  input.checked = input.value === botSkill;
  input.addEventListener("change", () => {
    botSkill = normalizeBotSkill(input.value);
    writeStored(storage, "project-brian-bot-skill", botSkill);
  });
}
for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, unlockSound, { capture: true });
const rememberedName = readStored(storage, "project-brian-name", "");
if (typeof rememberedName === "string") {
  for (const input of [playerInputs[0], document.querySelector("#host-name"), document.querySelector("#join-name")]) input.value = rememberedName.slice(0, 24);
}
renderBoard(document.querySelector("#home-board-preview"), {
  idPrefix: "preview-",
  marbles: Object.values(createGame(PLAYER_ORDER.map((name) => ({ uid: name, name }))).pieces),
});
updateResume();

// Bots get an NPC tag unless their name already says so.
function needsNpcTag(player) {
  return isBotUid(player.uid) && !/^NPC\b/i.test(player.name ?? "");
}

function openDialog(dialog) {
  clearTimeout(botTimer);
  dialog.showModal();
}
settingsButton.addEventListener("click", () => openDialog(settingsDialog));
for (const button of document.querySelectorAll("[data-help]")) button.addEventListener("click", () => openDialog(helpDialog));
for (const dialog of [settingsDialog, helpDialog]) dialog.addEventListener("close", scheduleBotTurn);
settingsDialog.addEventListener("change", ({ target }) => {
  if (target.matches("[name='theme']")) applyTheme(document.documentElement, storage, target.value);
});

function showScreen(name) {
  if (name !== "game" && reviewDialog.open) reviewDialog.close();
  const changed = screens.find((screen) => !screen.hidden)?.dataset.screen !== name;
  for (const screen of screens) screen.hidden = screen.dataset.screen !== name;
  if (name !== "game" && dieChoice.open) dieChoice.close();
  if (name === "home") { updateResume(); checkResume(); }
  if (changed) {
    const heading = document.querySelector(`[data-screen="${name}"] h1`);
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
    if (name === "game" && compactLayout.matches) {
      document.querySelector(".screen-wide").scrollIntoView?.({ block: "start" });
    } else window.scrollTo(0, 0);
  }
}

function resumableLocalGame() {
  const saved = loadLocalGame(storage);
  return saved?.phase === "finished" ? null : saved;
}

function updateResume() {
  savedLocalGame = resumableLocalGame();
  resumePanel.hidden = !savedLocalGame;
  if (savedLocalGame) document.querySelector("#resume-description").textContent = savedLocalGame.players.map(({ name }) => name).join(" · ");
}

document.querySelector("#resume-button").addEventListener("click", () => {
  updateResume();
  if (!savedLocalGame) return;
  forgetOnlineRoom();
  resetDiceDisplays();
  pendingMoveReplay = null;
  lastTurnReplay = [];
  gameMode = "local";
  gameState = savedLocalGame;
  turnCueKey = turnKey();
  const dice = gameState.dice ?? gameState.lastAction?.dice;
  const diceUid = gameState.dice ? gameState.turnUid : gameState.lastAction?.uid;
  const roller = gameState.players.find(({ uid }) => uid === diceUid);
  if (dice && roller) {
    lastLocalPhysicalRoll = { uid: diceUid, dice: [...dice] };
  }
  selectedMarbleId = null;
  activity = [];
  lastActivityKey = null;
  statusMessage = "Game resumed.";
  showScreen("game");
  if (dice && roller) animateDice(roller, dice, true).then(() => renderGame());
  renderGame();
});

function resetDiceDisplays() {
  diceScene?.dispose();
  diceScene = null;
  diceRollCancel?.(new Error("The dice roll was canceled."));
  diceRollCancel = null;
  diceRollToken += 1;
  diceInMotion = false;
  lastLocalPhysicalRoll = null;
  lastDiceByUid = {};
  lastDiceRollKey = null;
  clearTimeout(victoryTimer);
  victoryHoldUntil = 0;
  celebratedGameKey = null;
  setDiceStageState(null);
  const label = document.createElement("strong");
  label.textContent = "Dice table";
  const table = document.createElement("div");
  table.className = "dice-table-surface";
  table.setAttribute("aria-hidden", "true");
  const ready = document.createElement("span");
  ready.className = "dice-table-ready";
  ready.textContent = "Roll 'em";
  table.append(ready);
  diceRollStage.replaceChildren(label, table);
  diceRollStage.hidden = false;
}

function setOnlineBusy(busy) {
  onlineBusy = busy;
  for (const button of [
    resumeOnlineButton,
    createRoomForm.querySelector("button[type='submit']"),
    joinRoomForm.querySelector("button[type='submit']"),
  ]) button.disabled = busy || !firebaseUser;
}

function roomUrl(code) {
  const url = new URL(location.href);
  url.search = `?room=${code}`;
  return url.href;
}

function setRoomUrl(code) {
  const url = new URL(location.href);
  url.search = code ? `?room=${code}` : "";
  history.replaceState(null, "", url);
}

function sortedPlayers(room) {
  return Object.values(room.players ?? {}).sort((first, second) => first.seat - second.seat);
}

function gamePlayers(room) {
  const order = room.turnOrder ?? sortedPlayers(room).map(({ uid }) => uid);
  return order.map((uid) => ({ uid, name: room.players[uid].name }));
}

function isBotUid(uid) {
  return /^(?:npc-|local-npc-)/.test(uid);
}

function freshGame(room, hostUid) {
  return startGame(createGame(gamePlayers(room)), hostUid);
}

function renderOnlineLobby() {
  if (!onlineRoom || !firebaseUser || onlineRoom.status !== "waiting") return;
  const players = sortedPlayers(onlineRoom);
  const isHost = onlineRoom.hostUid === firebaseUser.uid;

  lobbyCode.textContent = onlineRoomCode;
  inviteLink.value = roomUrl(onlineRoomCode);
  playerList.replaceChildren(...players.map((player) => {
    const row = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = "player-swatch";
    swatch.style.setProperty("--player-color", PLAYERS[player.color].color);
    swatch.setAttribute("aria-hidden", "true");
    row.append(swatch, document.createTextNode(player.name));
    if (needsNpcTag(player)) row.append(document.createTextNode(" (NPC)"));
    if (player.uid === onlineRoom.hostUid) row.append(document.createTextNode(" (host)"));
    return row;
  }));

  lobbyStatus.textContent = players.length < 2
    ? "Waiting for at least one more player."
    : `${players.length} players are ready.`;
  startButton.hidden = !isHost;
  startButton.disabled = !roomReady || onlineBusy || players.length < 2 || players.length > 4;
  const bots = players.filter(({ uid }) => isBotUid(uid));
  addBotButton.hidden = !isHost;
  addBotButton.disabled = !roomReady || onlineBusy || players.length >= 4;
  removeBotButton.hidden = !isHost || !bots.length;
  removeBotButton.disabled = !roomReady || onlineBusy;
  leaveButton.disabled = !roomReady || onlineBusy;
}

function forgetOnlineRoom() {
  roomWatchToken += 1;
  stopRoomListeners();
  onlineRoom = null;
  onlineRoomCode = null;
  showConnections();
  if (gameMode === "online") {
    gameMode = null;
    gameState = null;
  }
  pendingMoveReplay = null;
  lastTurnReplay = [];
  resetDiceDisplays();
  clearTimeout(botTimer);
  botTimer = null;
  setRoomUrl(null);
}

function returnToMainMenu() {
  clearTimeout(botTimer);
  botTimer = null;
  if (gameMode === "online") forgetOnlineRoom();
  else {
    gameMode = null;
    gameState = null;
    pendingMoveReplay = null;
    lastTurnReplay = [];
    resetDiceDisplays();
  }
  selectedMarbleId = null;
  statusMessage = "";
  homeError.textContent = "";
  showScreen("home");
}

function playerName(uid) {
  return gameState?.players.find((player) => player.uid === uid)?.name ?? "Unknown player";
}

function formatRoll(dice) {
  return `${dice[0]} + ${dice[1]} = ${dice[0] + dice[1]}`;
}

function listNames(uids) {
  const names = uids.map(playerName);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "";
}

function moveAnimationDuration(path) {
  if (quickMotion()) return 0;
  return Math.min(1000, 380 + Math.max(path?.length ?? 1, 1) * 95);
}

function moveAnimationTotal(replay) {
  return replay.durationMs + (replay.captureId ? 350 : 50);
}

function createMoveReplay(state, move) {
  const path = move.path?.length ? [...move.path] : [move.destination];
  return {
    pieceId: move.pieceId,
    fromPositionId: state.pieces[move.pieceId].positionId,
    destinationId: move.destination,
    die: move.die,
    kind: move.kind,
    path,
    durationMs: moveAnimationDuration(path),
    forceMotion: false,
    captureId: move.captureId ?? null,
    capturedFromPositionId: move.captureId ? state.pieces[move.captureId].positionId : null,
  };
}

function finishMoveReplay(replay, state) {
  if (replay.captureId) replay.capturedDestinationId = state.pieces[replay.captureId].positionId;
  return replay;
}

// Keeps the board up long enough to watch the winning marble arrive before the results screen.
function holdVictory(ms) {
  victoryHoldUntil = Date.now() + ms;
  clearTimeout(victoryTimer);
  victoryTimer = setTimeout(renderGame, ms);
}

function playMoveSounds(replay) {
  const duration = replay.durationMs ?? 0;
  const steps = duration ? Math.max(1, replay.path?.length ?? 1) : 1;
  for (let step = 0; step < steps; step += 1) playSound("step", { at: (duration / steps) * step / 1000 });
  const landing = () => {
    if (replay.captureId) playSound("capture");
    else if (replay.destinationId.startsWith("home:")) playSound("home");
  };
  if (duration) setTimeout(landing, duration);
  else landing();
}

function describeLastAction() {
  const action = gameState?.lastAction;
  if (!action) return "Waiting for the game state.";
  const name = action.uid ? playerName(action.uid) : "The host";

  switch (action.type) {
    case "started":
      return "Opening roll: everyone rolls once, and the highest total goes first.";
    case "opening-roll": {
      const rolled = `${name} rolled ${formatRoll(action.dice)}.`;
      if (gameState.phase === "roll") return `${rolled} ${playerName(gameState.turnUid)} goes first!`;
      if (gameState.phase === "opening-roll" && !Object.keys(gameState.opening?.rolls ?? {}).length) {
        return `${rolled} Tie for the lead: ${listNames(gameState.opening.candidateUids)} roll again.`;
      }
      return rolled;
    }
    case "roll":
      return `${name} rolled ${formatRoll(action.dice)}.`;
    case "no-move":
      return [
        name + " rolled " + formatRoll(action.dice) + ".",
        blockedReason(gameState, action.uid, action.dice),
        action.extraTurn ? "Doubles · Roll again." : playerName(gameState.turnUid) + " goes next.",
      ].join(" ");
    case "move": {
      const capture = action.captureId
        ? ` ${playerName(gameState.pieces[action.captureId].ownerUid)}'s marble returned to Base.`
        : "";
      const extraTurn = gameState.phase === "roll" && gameState.turnUid === action.uid ? " Doubles — roll again!" : "";
      const next = gameState.phase === "roll" && !extraTurn ? " " + playerName(gameState.turnUid) + " goes next." : "";
      return `${name}: ${describeMove(action)}.${capture}${extraTurn}${next}`;
    }
    case "ended":
      return `${name} ended the game.`;
    default:
      return "The game state was updated.";
  }
}

function watchRoom(code) {
  stopRoomListeners();
  if (onlineRoomCode !== code) onlineRoom = null;
  const watchToken = ++roomWatchToken;
  onlineRoomCode = code;
  if (!document.querySelector('[data-screen="home"]').hidden) {
    homeError.textContent = "Connecting to room " + code + "…";
  }
  unsubscribeRoom = subscribeToRoom(code, (room) => {
    if (watchToken !== roomWatchToken) return;
    const reconnecting = !roomReady;
    roomReady = true;
    if (lastRoom === code && !activeSeat(room, firebaseUser.uid)) rememberRoom(null);
    if (!room) {
      const wasActive = Boolean(onlineRoom);
      forgetOnlineRoom();
      homeError.textContent = wasActive
        ? "This room was deleted. Create or join another room."
        : "That room code does not exist.";
      showScreen("home");
      return;
    }
    if (!room.players?.[firebaseUser.uid]) {
      forgetOnlineRoom();
      roomCodeInput.value = code;
      homeError.textContent = room.status === "waiting"
        ? "Enter your name to join this room."
        : "That game has already started.";
      showScreen("home");
      return;
    }

    onlineRoom = room;
    if (activeSeat(room, firebaseUser.uid) && lastRoom !== code) rememberRoom(code);
    if (!stopPresence) {
      stopPresence = subscribeToPresence(code, firebaseUser.uid, (members) => {
        if (watchToken !== roomWatchToken) return;
        connectedPlayers = members;
        members?.forEach((uid) => seenPlayers.add(uid));
        showConnections();
      });
    }
    showConnections();
    setRoomUrl(code);
    homeError.textContent = "";
    if (room.status === "playing" && room.game) {
      if (room.game.phase === "ended") {
        returnToMainMenu();
        return;
      }
      room.game = restoreGambitTurn(room.game);
      const previousGame = gameMode === "online" ? gameState : null;
      if (!previousGame) {
        activity = [];
        lastActivityKey = null;
        selectedMarbleId = null;
      }
      if (previousGame && JSON.stringify(previousGame) === JSON.stringify(room.game)) {
        if (reconnecting) { statusMessage = "Connection restored."; renderGame(); }
        return;
      }
      if (reviewDialog.open) reviewDialog.close();
      const action = room.game.lastAction;
      const gameId = room.restartedAt ?? room.startedAt;
      if (!previousGame) lastTurnReplay = loadTurnReplay(storage, code, gameId);
      if (action?.type === "started") {
        lastTurnReplay = [];
        resetDiceDisplays();
      }
      const previousPiece = previousGame?.pieces?.[action?.pieceId];
      const movedPiece = room.game.pieces?.[action?.pieceId];
      const legalMove = action?.type === "move" && previousGame
        ? getLegalMoves(previousGame, action.uid).find((move) => (
          move.pieceId === action.pieceId
          && move.destination === action.destination
          && move.die === action.die
        ))
        : null;
      const replay = action?.type === "move"
        && previousPiece
        && movedPiece
        && previousPiece.positionId !== movedPiece.positionId
        ? finishMoveReplay(createMoveReplay(previousGame, legalMove ?? {
          pieceId: action.pieceId,
          destination: action.destination,
          die: action.die,
          kind: action.kind,
          path: [action.destination],
          captureId: action.captureId,
        }), room.game)
        : null;
      pendingMoveReplay = replay;
      if (room.game.phase === "finished" && replay && !quickMotion()) holdVictory(moveAnimationTotal(replay) + 700);
      if (replay && action.uid !== firebaseUser.uid) {
        const continuesRoll = previousGame.lastAction?.type === "move"
          && previousGame.lastAction.uid === action.uid;
        lastTurnReplay = continuesRoll ? [...lastTurnReplay, replay] : [replay];
      }
      saveTurnReplay(storage, code, gameId, lastTurnReplay);
      gameMode = "online";
      gameState = room.game;
      statusMessage = describeLastAction();
      showScreen("game");
      renderGame();
    } else {
      gameMode = null;
      gameState = null;
      pendingMoveReplay = null;
      lastTurnReplay = [];
      renderOnlineLobby();
      showScreen("lobby");
    }
  }, () => {
    if (watchToken !== roomWatchToken) return;
    roomReady = false;
    clearTimeout(botTimer);
    showConnections();
    if (gameMode === "online") renderGame();
    else if (onlineRoom?.status === "waiting") renderOnlineLobby();
    else homeError.textContent = reconnectMessage;
  });
}

async function runOnlineAction(action, errorTarget = homeError) {
  if (onlineBusy) return;
  setOnlineBusy(true);
  errorTarget.textContent = "";
  let failure = null;
  try {
    await action();
  } catch (error) {
    failure = `Could not save that action. ${error.message} Please retry.`;
  } finally {
    setOnlineBusy(false);
    renderOnlineLobby();
    if (failure) errorTarget.textContent = failure;
  }
}

createRoomForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!createRoomForm.reportValidity()) return;
  writeStored(storage, "project-brian-name", document.querySelector("#host-name").value.trim());
  runOnlineAction(async () => {
    const result = await createRoom(new FormData(createRoomForm).get("playerName"));
    onlineRoom = result.room;
    onlineRoomCode = result.code;
    renderOnlineLobby();
    showScreen("lobby");
    watchRoom(result.code);
  });
});

joinRoomForm.addEventListener("submit", (event) => {
  event.preventDefault();
  roomCodeInput.value = roomCodeInput.value.trim().toUpperCase();
  if (!joinRoomForm.reportValidity()) return;
  writeStored(storage, "project-brian-name", document.querySelector("#join-name").value.trim());
  runOnlineAction(async () => {
    const result = await joinRoom(roomCodeInput.value, new FormData(joinRoomForm).get("playerName"));
    onlineRoom = result.room;
    onlineRoomCode = result.code;
    if (result.room.status === "waiting") { renderOnlineLobby(); showScreen("lobby"); }
    watchRoom(result.code);
  });
});

copyInviteButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(inviteLink.value);
    lobbyStatus.textContent = "Invite link copied.";
  } catch {
    inviteLink.select();
    lobbyStatus.textContent = "Copy the selected invite link.";
  }
});

addBotButton.addEventListener("click", () => runOnlineAction(async () => {
  await updateRoomTransaction(onlineRoomCode, (room, uid) => {
    if (!room || room.status !== "waiting") throw new Error("This lobby is no longer waiting.");
    if (room.hostUid !== uid) throw new Error("Only the host can add an NPC.");
    if (room.playerCount >= 4) throw new Error("The lobby already has four players.");
    const seat = [1, 2, 3].find((index) => room.seats?.[index] === "");
    if (!seat) throw new Error("There is no available NPC seat.");
    const botUid = `npc-${seat}`;
    const now = Date.now();
    return {
      ...room,
      updatedAt: now,
      playerCount: room.playerCount + 1,
      seats: { ...room.seats, [seat]: botUid },
      players: {
        ...room.players,
        [botUid]: {
          uid: botUid,
          name: `NPC ${seat}`,
          color: PLAYER_ORDER[seat],
          seat,
          joinedAt: now,
          isBot: true,
        },
      },
    };
  });
}, lobbyStatus));

removeBotButton.addEventListener("click", () => runOnlineAction(async () => {
  await updateRoomTransaction(onlineRoomCode, (room, uid) => {
    if (!room || room.status !== "waiting") throw new Error("This lobby is no longer waiting.");
    if (room.hostUid !== uid) throw new Error("Only the host can remove an NPC.");
    const bot = sortedPlayers(room).filter((player) => isBotUid(player.uid)).at(-1);
    if (!bot) throw new Error("There is no NPC to remove.");
    const players = { ...room.players };
    delete players[bot.uid];
    return {
      ...room,
      updatedAt: Date.now(),
      playerCount: room.playerCount - 1,
      seats: { ...room.seats, [bot.seat]: "" },
      players,
    };
  });
}, lobbyStatus));

startButton.addEventListener("click", () => runOnlineAction(async () => {
  await updateRoomTransaction(onlineRoomCode, (room, uid) => {
    if (!room || room.status !== "waiting") throw new Error("This room is no longer waiting.");
    if (room.hostUid !== uid) throw new Error("Only the host can start the game.");
    const players = sortedPlayers(room);
    if (players.length < 2 || players.length > 4) throw new Error("A game requires two to four players.");
    const turnOrder = players.map(({ uid: playerUid }) => playerUid);
    const readyRoom = { ...room, turnOrder };
    return {
      ...readyRoom,
      status: "playing",
      startedAt: Date.now(),
      updatedAt: Date.now(),
      game: freshGame(readyRoom, uid),
    };
  });
}, lobbyStatus));

leaveButton.addEventListener("click", () => runOnlineAction(async () => {
  if (!confirm(onlineRoom.hostUid === firebaseUser.uid
    ? "Leave and close this room for everyone?"
    : "Leave this room?")) return;
  await leaveRoom(onlineRoomCode);
  forgetOnlineRoom();
  showScreen("home");
}, lobbyStatus));

localModeButton.addEventListener("click", () => { forgetOnlineRoom(); showScreen("local"); });
for (const button of document.querySelectorAll("[data-home]")) {
  button.addEventListener("click", () => showScreen("home"));
}

function currentPlayer() {
  return gameState?.players.find(({ uid }) => uid === gameState.turnUid) ?? null;
}

const PIP_POSITIONS = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};
function drawDie(button, value) {
  if (!PIP_POSITIONS[value]) {
    button.classList.add("is-empty");
    button.replaceChildren(document.createTextNode("–"));
    return;
  }

  button.classList.remove("is-empty");
  const filled = new Set(PIP_POSITIONS[value]);
  button.replaceChildren(...Array.from({ length: 9 }, (_, index) => {
    const pip = document.createElement("span");
    pip.className = `die-pip${filled.has(index) ? " is-filled" : ""}`;
    pip.setAttribute("aria-hidden", "true");
    return pip;
  }));
}

function stopPhysicalDiceRoll() {
  diceScene?.dispose();
  diceScene = null;
  diceRollCancel?.(new Error("The dice roll was canceled."));
  diceRollCancel = null;
  diceRollToken += 1;
  diceInMotion = false;
}

// On phones the dice table floats over the board while rolling, then gets out of the way.
function setDiceStageState(state) {
  clearTimeout(diceStageTimer);
  diceRollStage.classList.toggle("is-rolling", state === "rolling");
  diceRollStage.classList.toggle("is-settled", state === "settled");
  if (state === "settled") diceStageTimer = setTimeout(() => setDiceStageState(null), 280);
}

function physicalDiceRoll(player, dice, renderer = null, settled = false) {
  const token = diceRollToken;
  const label = document.createElement("strong");
  label.textContent = `${player.name} is rolling…`;
  const table = document.createElement("div");
  table.className = "dice-table-surface";
  table.setAttribute("aria-hidden", "true");
  diceInMotion = true;
  diceRollStage.style.setProperty("--player-color", PLAYERS[player.color].color);
  diceRollStage.replaceChildren(label, table);
  diceRollStage.hidden = false;
  if (!settled) {
    setDiceStageState("rolling");
    playSound("roll");
    renderGame();
  }

  return new Promise((resolve, reject) => {
    diceRollCancel = reject;
    const loadRenderer = renderer ? Promise.resolve(renderer) : import("./dice-scene.js");
    loadRenderer.then(({ throwDice }) => {
      if (token !== diceRollToken) return;
      diceScene = throwDice(table, dice, (values, rendered = true) => {
        if (token !== diceRollToken) return;
        if (!rendered) {
          reject(new Error("The dice renderer lost its WebGL context."));
          return;
        }
        diceRollCancel = null;
        diceInMotion = false;
        label.textContent = `${player.name} rolled ${formatRoll(values)}`;
        if (!settled) {
          setDiceStageState("settled");
          playSound("settle");
        }
        resolve(values);
      }, settled);
    }).catch((error) => {
      if (token !== diceRollToken) return;
      diceRollCancel = null;
      diceInMotion = false;
      setDiceStageState(null);
      label.textContent = "3D dice unavailable";
      reject(error);
    });
  });
}

function showStaticDice(player, dice) {
  stopPhysicalDiceRoll();
  setDiceStageState(null);
  diceRollStage.hidden = false;
  const label = document.createElement("strong");
  label.textContent = `${player.name} rolled ${formatRoll(dice)}`;
  const tray = document.createElement("div");
  tray.className = "dice-table-surface";
  const faces = document.createElement("div");
  faces.className = "dice static-dice";
  faces.setAttribute("aria-hidden", "true");
  for (const value of dice) {
    const face = document.createElement("span");
    face.className = "die-button";
    drawDie(face, value);
    faces.append(face);
  }
  tray.append(faces);
  diceRollStage.replaceChildren(label, tray);
}

async function animateDice(player, dice, settled = false) {
  stopPhysicalDiceRoll();
  const token = diceRollToken;
  if (quickMotion() || diceRendererUnavailable) {
    showStaticDice(player, dice);
    if (!settled) playSound("settle");
    return;
  }
  diceInMotion = true;
  try {
    const renderer = await import("./dice-scene.js");
    if (token !== diceRollToken) return;
    if (quickMotion()) return showStaticDice(player, dice);
    await physicalDiceRoll(player, dice, renderer, settled);
  } catch {
    // Rendering is cosmetic: a lost WebGL context must never prevent a turn.
    if (token === diceRollToken) {
      // Do not retry a failing WebGL setup on every roll in this session.
      if (!quickMotion()) diceRendererUnavailable = true;
      showStaticDice(player, dice);
    }
  }
}

async function rollDiceFromPhysics(uid) {
  const player = gameState.players.find((candidate) => candidate.uid === uid);
  const dice = rollDice();
  await animateDice(player, dice);
  lastLocalPhysicalRoll = { uid, dice: [...dice] };
  return dice;
}

function renderDiceRoll() {
  const action = gameState.lastAction;
  if (!["opening-roll", "roll", "no-move"].includes(action?.type)) return;
  const stats = gameState.stats?.[action.uid] ?? {};
  const sequence = action.type === "opening-roll" ? stats.openingRolls : stats.rolls;
  const key = `${action.type}:${action.uid}:${sequence}:${action.dice.join("-")}`;
  if (key === lastDiceRollKey) return;
  lastDiceRollKey = key;

  const player = gameState.players.find(({ uid }) => uid === action.uid);
  if (lastLocalPhysicalRoll?.uid === action.uid
      && lastLocalPhysicalRoll.dice.every((die, index) => die === action.dice[index])) {
    lastLocalPhysicalRoll = null;
    return;
  }

  animateDice(player, action.dice).then(() => {
    if (key === lastDiceRollKey) renderGame();
  });
}

// The scoreboard: Home progress, captures, and each player's latest dice.
function renderPlayers() {
  const rows = getPlayerDiceRows(gameState, lastDiceByUid);
  lastDiceByUid = Object.fromEntries(rows.flatMap(({ uid, dice }) => dice ? [[uid, dice]] : []));
  const progressByUid = Object.fromEntries(getPlayerProgress(gameState).map((progress) => [progress.uid, progress]));
  progressBoardList.replaceChildren(...rows.map((row) => {
    const progress = progressByUid[row.uid];
    const item = document.createElement("li");
    item.style.setProperty("--player-color", PLAYERS[row.color].color);
    item.classList.toggle("is-current", row.isActive);
    const identity = document.createElement("div");
    identity.className = "progress-player";
    const name = document.createElement("strong");
    name.textContent = row.name;
    const mark = document.createElement("span");
    mark.className = "seat-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = PLAYER_MARKS[row.color];
    name.prepend(mark);
    name.title = row.name;
    if (needsNpcTag(row)) {
      const tag = document.createElement("small");
      tag.textContent = "NPC";
      name.append(tag);
    }
    const total = document.createElement("span");
    total.textContent = `${progress.homeCount}/5 Home`;
    identity.append(name, total);
    const marbles = document.createElement("div");
    marbles.className = "progress-marbles";
    marbles.setAttribute("role", "img");
    marbles.setAttribute("aria-label", `${progress.homeCount} of 5 marbles Home`);
    marbles.append(...Array.from({ length: 5 }, (_, index) => {
      const marble = document.createElement("span");
      marble.classList.toggle("is-home", index < progress.homeCount);
      return marble;
    }));
    const captures = document.createElement("span");
    captures.className = "progress-captures";
    captures.textContent = `${progress.captures} capture${progress.captures === 1 ? "" : "s"}`;

    const dice = document.createElement("div");
    dice.className = "dice progress-dice";
    dice.setAttribute("role", "img");
    dice.setAttribute("aria-label", row.dice
      ? `${row.name}'s last roll: ${row.dice[0]} and ${row.dice[1]}`
      : `${row.name} has not rolled yet`);
    const remaining = row.isActive && gameState.phase === "move" ? [...(gameState.remainingDice ?? [])] : null;
    dice.append(...[0, 1].map((index) => {
      const display = document.createElement("span");
      display.className = "die-button";
      drawDie(display, row.dice?.[index]);
      if (remaining && row.dice) {
        const left = remaining.indexOf(row.dice[index]);
        display.classList.toggle("is-used", left < 0);
        if (left >= 0) remaining.splice(left, 1);
      }
      return display;
    }));
    item.append(identity, marbles, captures, dice);
    return item;
  }));
  renderDiceRoll();
}

function canControlTurn() {
  return !isBotUid(gameState?.turnUid)
    && (gameMode === "local" || (roomReady && firebaseUser?.uid === gameState?.turnUid));
}

function scheduleBotTurn() {
  clearTimeout(botTimer);
  botTimer = null;
  const player = currentPlayer();
  const hostCanRunBot = gameMode === "local" || (roomReady && firebaseUser?.uid === onlineRoom?.hostUid);
  if (settingsDialog.open || helpDialog.open || reviewDialog.open || !["opening-roll", "roll", "move"].includes(gameState?.phase)) return;
  if (!player || !isBotUid(player.uid) || !hostCanRunBot || actionLocked || replayInProgress || diceInMotion) return;
  // Moves already wait for their animation to finish, so the pause before the next action can be short.
  const delay = quickMotion() ? 350 : gameState.phase === "move" ? 650 : 850;
  botTimer = setTimeout(() => runGameAction(playBotTurn), delay);
}

async function playBotTurn() {
  const uid = currentPlayer()?.uid;
  if (!uid || !isBotUid(uid)) return;

  if (["opening-roll", "roll"].includes(gameState.phase)) {
    const expectedGame = gameState;
    const expectedKey = gameActionKey(expectedGame);
    const dice = await rollDiceFromPhysics(uid);
    const transition = (state) => state.phase === "opening-roll"
      ? applyOpeningRoll(state, uid, dice)
      : applyRoll(state, uid, dice);
    if (gameMode === "online" && gameState !== expectedGame) return;
    transition(gameState);
    if (gameMode === "online") await commitOnlineGame(transition, true, uid, expectedKey);
    else gameState = transition(gameState);
    return;
  }

  const move = chooseBotMove(gameState, uid, { skill: botSkill });
  if (!move) return;
  const replay = createMoveReplay(gameState, move);
  moveUnlockDelayMs = moveAnimationTotal(replay);
  const continuesRoll = gameState.lastAction?.type === "move" && gameState.lastAction.uid === uid;
  const transition = (state) => applyMove(state, uid, move.pieceId, move.destination, move.die);
  transition(gameState);
  if (gameMode === "online") await commitOnlineGame(transition, true, uid);
  else {
    gameState = transition(gameState);
    finishMoveReplay(replay, gameState);
    pendingMoveReplay = replay;
    lastTurnReplay = continuesRoll ? [...lastTurnReplay, replay] : [replay];
  }
}

function renderVictory() {
  clearTimeout(botTimer);
  botTimer = null;
  const gameKey = gameActionKey(gameState);
  if (celebratedGameKey !== gameKey) {
    celebratedGameKey = gameKey;
    playSound("win");
  }
  const winner = gameState.players.find(({ uid }) => uid === gameState.winnerUid);
  const hostUid = gameMode === "online" ? onlineRoom.hostUid : gameState.hostUid;
  const canRestart = gameMode === "local" || firebaseUser.uid === hostUid;
  victoryWinner.textContent = winner.name;
  victoryWinner.style.setProperty("--winner-color", PLAYERS[winner.color].color);
  victoryRestartButton.hidden = !canRestart;
  victoryRestartButton.disabled = actionLocked || (gameMode === "online" && !roomReady);
  victoryMenuButton.disabled = actionLocked;
  victoryStatus.textContent = canRestart ? "" : `Waiting for ${playerName(hostUid)} to start the next game.`;

  if (gameMode === "online" && !roomReady) victoryStatus.textContent = reconnectMessage;
  const players = [winner, ...gameState.players.filter(({ uid }) => uid !== winner.uid)];
  victoryStats.replaceChildren(...players.map((player) => {
    const stats = gameState.stats?.[player.uid] ?? {};
    const home = Object.values(gameState.pieces).filter((piece) => (
      piece.ownerUid === player.uid && piece.positionId.startsWith("home:")
    )).length;
    const values = [
      ["Marbles Home", `${home} / 5`],
      ["Opening rolls", stats.openingRolls ?? 0],
      ["Rolls", stats.rolls ?? 0],
      ["Average roll", stats.rolls ? (stats.diceTotal / stats.rolls).toFixed(1) : "–"],
      ["Dice total", stats.diceTotal ?? 0],
      ["Sixes", stats.sixes ?? 0],
      ["Doubles", stats.doubles ?? 0],
      ["Moves", stats.moves ?? 0],
      ["Captures", stats.captures ?? 0],
      ["Times captured", stats.timesCaptured ?? 0],
      ["Gambit visits", stats.gambits ?? 0],
      ["Blocked rolls", stats.blockedRolls ?? 0],
    ];
    const card = document.createElement("article");
    card.className = `victory-player${player.uid === winner.uid ? " is-winner" : ""}`;
    card.style.setProperty("--player-color", PLAYERS[player.color].color);
    const heading = document.createElement("h3");
    heading.textContent = player.uid === winner.uid ? `${player.name} — Champion` : player.name;
    const list = document.createElement("dl");
    for (const [label, value] of values) {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const detail = document.createElement("dd");
      term.textContent = label;
      detail.textContent = value;
      row.append(term, detail);
      list.append(row);
    }
    card.append(heading, list);
    return card;
  }));
}

function destinationName(id) {
  const hole = HOLES_BY_ID[id];
  if (!hole) return "the board";
  if (hole.kind === "center") return "the Gambit";
  if (hole.kind === "home") return `Home ${Number(id.split(":")[2]) + 1}`;
  if (hole.kind === "base") return "Base";
  return hole.player ? `${PLAYERS[hole.player].label} Start` : "the track";
}

function selectMarble(id) {
  selectedMarbleId = selectedMarbleId === id ? null : id;
  statusMessage = selectedMarbleId ? "" : describeLastAction();
  renderGame();
}

const inBase = (piece) => piece.positionId.startsWith("base:");

// Marbles waiting in Base are interchangeable, so they share one choice led by the lowest number.
function marbleChoices(legalMoves) {
  const movable = [...new Set(legalMoves.map(({ pieceId }) => pieceId))]
    .map((id) => gameState.pieces[id])
    .sort((first, second) => first.number - second.number);
  const waiting = movable.filter(inBase);
  return [
    ...(waiting.length ? [{ piece: waiting[0], base: waiting.length }] : []),
    ...movable.filter((piece) => !inBase(piece)).map((piece) => ({ piece, base: 0 })),
  ];
}

function commitChoice(snapshot, move) {
  if (snapshot !== gameState || move.pieceId !== selectedMarbleId || actionLocked ||
      replayInProgress || diceInMotion || !canControlTurn()) return;
  if (dieChoice.open) dieChoice.close();
  runGameAction(() => moveSelectedMarble(move.destination, move.die));
}

function moveButton(snapshot, move, preview) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary move-choice" + (move.captureId ? " is-capture" : "");
  button.dataset.destination = move.destination;
  button.dataset.die = move.die;
  button.disabled = actionLocked || replayInProgress || diceInMotion;
  const die = document.createElement("span");
  die.className = "move-die";
  die.textContent = move.die;
  die.setAttribute("aria-hidden", "true");
  const copy = document.createElement("span");
  const detail = document.createElement("small");
  detail.textContent = preview.detail;
  copy.append(document.createTextNode(preview.title), detail);
  button.setAttribute("aria-label", "Use " + move.die + ". " + preview.title + ". " + preview.detail);
  button.append(die, copy);
  for (const type of ["mouseenter", "focus"]) {
    button.addEventListener(type, () => previewRoute(board, move.destination));
  }
  for (const type of ["mouseleave", "blur"]) {
    button.addEventListener(type, () => previewRoute(board, null));
  }
  button.addEventListener("click", () => commitChoice(snapshot, move));
  return button;
}

function renderTurnDice() {
  const live = gameState.phase === "move" && Array.isArray(gameState.dice);
  turnDice.hidden = !live;
  if (!live) {
    turnDice.replaceChildren();
    return;
  }
  const remaining = [...(gameState.remainingDice ?? [])];
  turnDice.replaceChildren(...gameState.dice.map((value) => {
    const face = document.createElement("span");
    face.className = "die-button";
    drawDie(face, value);
    const index = remaining.indexOf(value);
    face.classList.toggle("is-used", index < 0);
    if (index >= 0) remaining.splice(index, 1);
    return face;
  }));
  const left = gameState.remainingDice?.length ?? 0;
  turnDice.setAttribute("aria-label", `Rolled ${gameState.dice.join(" and ")}; ${left} ${left === 1 ? "die" : "dice"} left to use`);
}

function renderTurnGuide(legalMoves, canAct, previews) {
  const player = currentPlayer();
  const busy = actionLocked || replayInProgress || diceInMotion;
  const moving = gameState.phase === "move";
  const opening = gameState.phase === "opening-roll";
  const finished = gameState.phase === "finished";
  turnGuideTitle.textContent = finished ? `${playerName(gameState.winnerUid)} brings the last marble Home!`
    : replayInProgress ? "Replaying the last move"
    : diceInMotion ? "Rolling…" : !canAct ? `Waiting for ${player.name}`
    : moving ? selectedMarbleId ? "Move marble " + gameState.pieces[selectedMarbleId].number : "Choose a marble"
    : opening ? "Opening roll" : "Roll dice";
  turnGuideCopy.textContent = finished || busy ? ""
    : moving && canAct
    ? selectedMarbleId ? "Choose a space or a move below. × marks a capture." : "Pick a ringed marble to see where it can go."
    : opening ? (gameState.opening.round > 1 ? "Tied players roll again." : "Everyone rolls once. Highest total starts.") : "";
  renderTurnDice();
  rollButton.hidden = moving || finished;
  moveChoices.replaceChildren();
  if (!moving || !canAct) return;
  const choices = document.createElement("div");
  choices.className = "marble-choices";
  choices.setAttribute("role", "group");
  choices.setAttribute("aria-label", "Playable marbles");
  const selectedPiece = gameState.pieces[selectedMarbleId];
  for (const { piece, base } of marbleChoices(legalMoves)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `secondary marble-choice${base ? " is-base" : ""}`;
    button.textContent = base ? "Base" : piece.number;
    button.setAttribute("aria-label", base
      ? `Bring a marble out of Base (${base} waiting)`
      : `Marble ${piece.number} at ${destinationName(piece.positionId)}`);
    button.setAttribute("aria-pressed", String(base ? Boolean(selectedPiece && inBase(selectedPiece)) : piece.id === selectedMarbleId));
    button.disabled = busy;
    button.addEventListener("click", (event) => {
      selectMarble(base && selectedPiece && inBase(selectedPiece) ? selectedPiece.id : piece.id);
      if (event.detail === 0) moveChoices.querySelector(".move-choice")?.focus();
    });
    choices.append(button);
  }
  moveChoices.append(choices);
  for (const [move, preview] of previews) {
    moveChoices.append(moveButton(gameState, move, preview));
  }
}

function turnKey() {
  return `${gameState?.turnUid}|${gameState?.phase}`;
}

function renderGame() {
  if (!gameState) return;
  if (gameMode === "local" && savedState !== gameState) {
    // A won game has nothing left to resume, so its save is cleared.
    const finished = gameState.phase === "finished";
    const saved = writeStored(storage, LOCAL_GAME_KEY, finished ? null : gameState);
    if (saved) savedState = gameState;
    saveStatus.textContent = finished ? "" : saved ? "Game saved" : "Storage unavailable — keep this page open to keep your game.";
  } else if (gameMode === "online") saveStatus.textContent = `Room ${onlineRoomCode}`;
  showConnections();
  const activityKey = gameActionKey(gameState);
  if (activityKey !== lastActivityKey) {
    if (gameState.lastAction?.type === "started") activity = [];
    lastActivityKey = activityKey;
    activity = [describeLastAction(), ...activity].slice(0, 12);
    document.querySelector("#activity-list").replaceChildren(...activity.map((message) => {
      const item = document.createElement("li");
      item.textContent = message;
      return item;
    }));
  }
  if (gameState.phase === "finished" && !actionLocked && Date.now() >= victoryHoldUntil) {
    showScreen("victory");
    renderVictory();
    return;
  }
  const player = currentPlayer();
  const canAct = canControlTurn();
  const busy = actionLocked || replayInProgress || diceInMotion;
  const legalMoves = gameState.phase === "move" ? getLegalMoves(gameState, gameState.turnUid) : [];
  renderPlayers();
  const movableMarbles = [...new Set(legalMoves.map(({ pieceId }) => pieceId))];
  const cueKey = turnKey();
  if (cueKey !== turnCueKey) {
    turnCueKey = cueKey;
    if (canAct && ["opening-roll", "roll"].includes(gameState.phase)) playSound("turn");
  }

  if (selectedMarbleId && (!canAct || !movableMarbles.includes(selectedMarbleId))) selectedMarbleId = null;
  if (!selectedMarbleId && canAct && !busy && gameState.phase === "move") {
    const choices = marbleChoices(legalMoves);
    // With only one marble able to move, skip straight to choosing its destination.
    if (choices.length === 1) selectedMarbleId = choices[0].piece.id;
  }
  const snapshot = gameState;
  const groups = groupDestinations(legalMoves, selectedMarbleId);
  const destinations = [...groups.keys()];
  const selectedMoves = [...groups.values()].flat();
  const previews = new Map(selectedMoves.map((move) => [move, previewMove(snapshot, move)]));
  const destinationDice = {};
  const destinationPaths = {};
  const destinationLabels = {};
  for (const [id, choices] of groups) {
    destinationDice[id] = choices.map(({ die }) => die);
    destinationPaths[id] = choices[0].path;
    destinationLabels[id] = choices.map((move) => {
      const { title, detail } = previews.get(move);
      return "Use " + move.die + ". " + title + ". " + detail;
    }).join(" or ");
  }

  const openingWinner = gameState.phase === "roll" && gameState.lastAction?.type === "opening-roll";
  phaseLabel.textContent = gameState.phase === "opening-roll"
    ? `Opening roll ${gameState.opening.round}`
    : openingWinner ? "Opening winner"
    : gameState.phase === "finished" ? "Winner"
    : gameState.phase === "ended" ? "Game ended" : "Current turn";
  gameTitle.textContent = gameState.phase === "finished"
    ? `${playerName(gameState.winnerUid)} wins!`
    : gameState.phase === "ended" ? "Game ended"
    : `${player.name}'s turn`;
  const titlePlayer = gameState.players.find(({ uid }) => uid === (gameState.winnerUid ?? player.uid));
  gameSidebar.style.setProperty("--active-color", PLAYERS[titlePlayer.color].darkColor);
  gameSidebar.style.setProperty("--active-accent", PLAYERS[titlePlayer.color].color);

  rollButton.textContent = gameState.phase === "move"
    ? "Dice in play"
    : isBotUid(player.uid) ? `${player.name} is thinking...`
    : gameMode === "local" ? `Roll for ${player.name}`
    : canAct ? (gameState.phase === "opening-roll" ? "Make your opening roll" : "Roll your dice")
    : `Waiting for ${player.name}`;
  rollButton.disabled = actionLocked || replayInProgress || diceInMotion || !canAct || !["opening-roll", "roll"].includes(gameState.phase);
  replayMoveButton.hidden = !lastTurnReplay.length;
  const replaySubject = gameMode === "online" ? "opponent" : "last";
  replayMoveButton.textContent = "Replay " + replaySubject + (lastTurnReplay.length > 1 ? " moves" : " move");
  replayMoveButton.disabled = actionLocked || replayInProgress || diceInMotion;
  const hostUid = gameMode === "online" ? onlineRoom.hostUid : gameState.hostUid;
  const isHost = gameMode === "online" ? firebaseUser.uid === hostUid : true;
  mainMenuButton.disabled = actionLocked || replayInProgress || diceInMotion;
  mainMenuButton.textContent = gameMode === "local" ? "Save & main menu" : "Main menu";

  endGameButton.hidden = !isHost || !["opening-roll", "roll", "move"].includes(gameState.phase);
  endGameButton.disabled = (gameMode === "online" && !roomReady) || actionLocked || replayInProgress || diceInMotion;
  newGameButton.hidden = gameMode === "online" && (firebaseUser.uid !== hostUid || !["finished", "ended"].includes(gameState.phase));
  newGameButton.textContent = gameMode === "online" ? "Restart game" : "New game";
  newGameButton.disabled = actionLocked || replayInProgress || diceInMotion;
  turnStatus.textContent = replayInProgress
    ? "Replaying last move…"
    : actionLocked && gameMode === "online"
    ? "Saving action..."
    : statusMessage;
  const showError = /^(Action not saved|Connection lost)/.test(statusMessage);
  turnStatus.classList.toggle("game-error", showError);
  if (dieChoice.open) dieChoice.close();
  dieOptions.replaceChildren();
  renderTurnGuide(legalMoves, canAct, previews);

  const selectableMarbles = busy || !canAct ? [] : movableMarbles;
  const showDestinations = !busy && canAct;
  const replayMove = pendingMoveReplay;
  pendingMoveReplay = null;
  if (replayMove) playMoveSounds(replayMove);
  renderBoard(board, {
    marbles: Object.values(gameState.pieces),
    activePlayer: player?.color ?? null,
    playerNames: Object.fromEntries(gameState.players.map(({ color, name }) => [color, name])),
    selectedMarbleId,
    selectableMarbleIds: selectableMarbles,
    legalMarbleIds: canAct && !replayInProgress && !diceInMotion ? movableMarbles : [],
    legalDestinationIds: showDestinations ? destinations : [],
    destinationDice: showDestinations ? destinationDice : {},
    destinationPaths,
    captureTargetIds: showDestinations ? selectedMoves.flatMap(({ captureId }) => captureId ? [captureId] : []) : [],
    destinationLabels,
    captureDestinations: selectedMoves.filter((move) => move.captureId).map((move) => move.destination),
    replayMove: quickMotion() ? null : replayMove,
    reducedMotion: quickMotion(),
    onMarbleSelect(marbleId) {
      if (actionLocked || replayInProgress || diceInMotion || !canControlTurn() || gameState.phase !== "move") return;
      selectMarble(marbleId);
    },
    onDestinationSelect(destination) {
      if (actionLocked || replayInProgress || diceInMotion || !selectedMarbleId || !canControlTurn() || gameState.phase !== "move") return;
      if (snapshot !== gameState) return;
      const choices = groups.get(destination);
      if (!choices?.length) return;
      if (choices.length === 1) return commitChoice(snapshot, choices[0]);
      dieOptions.replaceChildren(...choices.map((move) => moveButton(snapshot, move, previews.get(move))));
      dieChoice.showModal();
    },
  });
  scheduleBotTurn();
}

async function commitOnlineGame(transition, requireTurn = true, actingUid = null, expectedKey = gameActionKey(gameState)) {
  if (!roomReady) throw new Error(reconnectMessage);
  const staleAction = new Error("The action is stale.");
  let latestGame = null;
  try {
    await updateRoomTransaction(onlineRoomCode, (room, uid) => {
      if (!room || room.status !== "playing" || !room.game) throw new Error("The game state changed.");
      if (!room.players?.[uid]) throw new Error("You are not a member of this room.");
      room.game = restoreGambitTurn(room.game);
      if (gameActionKey(room.game) !== expectedKey) {
        latestGame = room.game;
        throw staleAction;
      }
      const actor = actingUid ?? uid;
      if (actingUid && (uid !== room.hostUid || !isBotUid(actor))) throw new Error("Only the host can run an NPC turn.");
      if (requireTurn && room.game.turnUid !== actor) throw new Error("That turn has already changed.");
      return { ...room, game: transition(room.game, actor) };
    });
  } catch (error) {
    if (error !== staleAction) throw error;
    gameState = latestGame;
    statusMessage = describeLastAction();
  }
}

async function runGameAction(action) {
  if (actionLocked) return;
  const keyboardAction = document.activeElement?.matches?.(
    "#roll-button:focus-visible, .move-choice:focus-visible, [data-hole-id]:focus-visible",
  );
  actionLocked = true;
  moveUnlockDelayMs = 0;
  renderGame();
  try {
    await action();
    if (gameMode === "local") {
      statusMessage = describeLastAction();
      renderGame();
    }
  } catch (error) {
    lastLocalPhysicalRoll = null;
    selectedMarbleId = null;
    moveUnlockDelayMs = 0;
    statusMessage = `Action not saved. ${error.message} The latest room state is shown; please retry.`;
  } finally {
    let settleDelay = quickMotion() ? 0 : moveUnlockDelayMs || 300;
    // Pause on the winning move before switching to the results screen.
    if (gameState?.phase === "finished") settleDelay += quickMotion() ? 400 : 700;
    await new Promise((resolve) => setTimeout(resolve, settleDelay));
    moveUnlockDelayMs = 0;
    actionLocked = false;
    renderGame();
    if (keyboardAction && gameState && canControlTurn() && document.activeElement === document.body) {
      const next = gameState.phase === "move"
        ? moveChoices.querySelector(".move-choice") ?? moveChoices.querySelector("button")
        : rollButton;
      next?.focus({ preventScroll: true });
    }
  }
}

async function handleRoll() {
  const uid = gameMode === "online" ? firebaseUser.uid : currentPlayer().uid;
  const expectedGame = gameState;
  const expectedKey = gameActionKey(expectedGame);
  const dice = await rollDiceFromPhysics(uid);
  const transition = (state, actingUid) => state.phase === "opening-roll"
    ? applyOpeningRoll(state, actingUid, dice)
    : applyRoll(state, actingUid, dice);
  if (gameMode === "online" && gameState !== expectedGame) return;
  transition(gameState, uid);

  if (gameMode === "online") await commitOnlineGame(transition, true, null, expectedKey);
  else gameState = transition(gameState, uid);
}

async function moveSelectedMarble(destination, selectedDie) {
  const uid = gameMode === "online" ? firebaseUser.uid : currentPlayer().uid;
  const pieceId = selectedMarbleId;
  const move = getLegalMoves(gameState, uid).find((candidate) => (
    candidate.pieceId === pieceId && candidate.destination === destination
    && candidate.die === selectedDie
  ));
  if (!move) throw new Error("That destination is no longer available.");
  const die = move.die;
  const replay = createMoveReplay(gameState, move);
  moveUnlockDelayMs = moveAnimationTotal(replay);
  const continuesRoll = gameState.lastAction?.type === "move"
    && gameState.lastAction.uid === uid;
  const transition = (state, actingUid) => applyMove(state, actingUid, pieceId, destination, die);
  transition(gameState, uid);

  if (gameMode === "online") await commitOnlineGame(transition);
  else {
    gameState = transition(gameState, uid);
    finishMoveReplay(replay, gameState);
    pendingMoveReplay = replay;
    lastTurnReplay = continuesRoll ? [...lastTurnReplay, replay] : [replay];
  }
}

function reviewMoves() {
  const moves = lastTurnReplay.filter((move) => gameState.pieces[move.pieceId]
    && HOLES_BY_ID[move.fromPositionId] && HOLES_BY_ID[move.destinationId]);
  if (!moves.length) return;
  const results = document.querySelector("#review-results");
  results.replaceChildren(...moves.map((move) => {
    const piece = gameState.pieces[move.pieceId];
    const captured = gameState.pieces[move.captureId];
    const result = document.createElement("li");
    const description = move.die
      ? describeMove({ ...move, destination: move.destinationId })
      : destinationName(move.fromPositionId) + " → " + destinationName(move.destinationId);
    result.textContent = playerName(piece.ownerUid) + " #" + piece.number + " · " + description
      + (captured ? " · " + playerName(captured.ownerUid) + "'s marble returned to Base" : "");
    return result;
  }));
  renderBoard(document.querySelector("#review-board"), {
    idPrefix: "review-",
    playerNames: Object.fromEntries(gameState.players.map(({ color, name }) => [color, name])),
    review: moves,
    reducedMotion: true,
  });
  openDialog(reviewDialog);
}

reviewDialog.addEventListener("close", scheduleBotTurn);

async function replayLastTurn() {
  if (actionLocked || diceInMotion || replayInProgress || !lastTurnReplay.length) return;
  if (quickMotion()) return reviewMoves();
  replayInProgress = true;
  selectedMarbleId = null;
  try {
    for (const replay of [...lastTurnReplay]) {
      if (quickMotion()) break;
      const durationMs = moveAnimationDuration(replay.path);
      pendingMoveReplay = { ...replay, durationMs, forceMotion: false };
      renderGame();
      await new Promise((resolve) => setTimeout(
        resolve,
        moveAnimationTotal({ ...replay, durationMs }),
      ));
    }
  } finally {
    pendingMoveReplay = null;
    replayInProgress = false;
    renderGame();
  }
}

setupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const players = playerInputs.map((input, index) => {
    const bot = botInputs.find(({ dataset }) => dataset.botFor === input.id)?.checked;
    const name = input.value.trim();
    if (!name) return null;
    return {
      uid: bot ? `local-npc-${index}` : `local-${index + 1}`,
      name,
    };
  }).filter(Boolean);
  playerInputs[0].setCustomValidity(playerInputs[0].value.trim() ? "" : "Enter your name.");
  playerInputs[1].setCustomValidity(players.length >= 2 ? "" : "Add another player or tick NPC.");
  if (!setupForm.reportValidity()) return;

  if (resumableLocalGame() && !confirm("Replace the saved local game with a new game?")) return;
  writeStored(storage, "project-brian-name", players[0].name);
  startLocalGame(players);
});

function startLocalGame(players) {
  forgetOnlineRoom();
  activity = [];
  lastActivityKey = null;
  gameMode = "local";
  gameState = createGame(players);
  gameState = startGame(gameState, gameState.hostUid);
  resetDiceDisplays();
  pendingMoveReplay = null;
  lastTurnReplay = [];
  selectedMarbleId = null;
  turnCueKey = null;
  statusMessage = describeLastAction();
  showScreen("game");
  renderGame();
}

for (const input of playerInputs) input.addEventListener("input", () => {
  for (const field of playerInputs) field.setCustomValidity("");
});
for (const [index, checkbox] of botInputs.entries()) {
  checkbox.addEventListener("change", () => {
    const input = document.querySelector(`#${checkbox.dataset.botFor}`);
    input.disabled = checkbox.checked;
    input.value = checkbox.checked ? `NPC ${index + 1}` : "";
    for (const field of playerInputs) field.setCustomValidity("");
    input.setCustomValidity("");
  });
}
rollButton.addEventListener("click", () => runGameAction(handleRoll));
replayMoveButton.addEventListener("click", replayLastTurn);
document.addEventListener("keydown", (event) => {
  if (dieChoice.open || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target.closest("input, textarea, select, [contenteditable], dialog") || settingsDialog.open || helpDialog.open) return;
  if (gameState && !document.querySelector('[data-screen="game"]').hidden) {
    if (event.key.toLowerCase() === "r" && !rollButton.disabled && !rollButton.hidden) { event.preventDefault(); rollButton.click(); }
    if (event.key === "Escape" && selectedMarbleId) { selectedMarbleId = null; renderGame(); }
    // Number keys pick the current player's marble with that number when it can move.
    if (/^[1-5]$/.test(event.key) && gameState.phase === "move" && canControlTurn()
      && !actionLocked && !replayInProgress && !diceInMotion) {
      const piece = Object.values(gameState.pieces).find(({ ownerUid, number }) => (
        ownerUid === gameState.turnUid && number === Number(event.key)
      ));
      if (piece && getLegalMoves(gameState, gameState.turnUid).some(({ pieceId }) => pieceId === piece.id)) {
        event.preventDefault();
        selectMarble(piece.id);
      }
    }
  }
});
document.querySelector(".brand").addEventListener("click", (event) => {
  event.preventDefault();
  if (gameState?.phase === "finished") returnToMainMenu();
  else if (gameState) mainMenuButton.click();
  else if (onlineRoom) leaveButton.click();
  else showScreen("home");
});


endGameButton.addEventListener("click", () => {
  if (!confirm("End this game for everyone?")) return;
  runGameAction(async () => {
    if (gameMode === "online") {
      endGame(gameState, firebaseUser.uid);
      await commitOnlineGame((state, uid) => endGame(state, uid), false);
    } else {
      gameState = endGame(gameState, gameState.hostUid);
      writeStored(storage, LOCAL_GAME_KEY, null);
    }
    selectedMarbleId = null;
    returnToMainMenu();
  });
});

mainMenuButton.addEventListener("click", () => {
  const active = ["opening-roll", "roll", "move"].includes(gameState?.phase);
  const warning = gameMode === "online"
    ? "Return to the main menu? Your seat will remain in room " + onlineRoomCode + ". Rejoin from this browser." + (firebaseUser.uid === onlineRoom.hostUid ? " NPC turns pause while you are away." : "")
    : "Return to the main menu? Your local game is saved on this browser.";
  if (actionLocked || replayInProgress || diceInMotion) return;
  if (active && gameMode === "online" && !confirm(warning)) return;
  if (active && gameMode === "local" && savedState !== gameState && !confirm("This browser could not save your game. Leave anyway?")) return;
  returnToMainMenu();
});

function restartGame() {
  if (gameMode === "local") {
    if (!["finished", "ended"].includes(gameState.phase) && !confirm("Start a new game?")) return;
    clearTimeout(botTimer);
    resetDiceDisplays();
    gameMode = null;
    gameState = null;
    selectedMarbleId = null;
    statusMessage = "";
    lastTurnReplay = [];
    showScreen("local");
    return;
  }

  if (!confirm("Restart this room with the same players?")) return;
  runGameAction(async () => {
    await updateRoomTransaction(onlineRoomCode, (room, uid) => {
      if (room.hostUid !== uid) throw new Error("Only the host can restart the room.");
      if (!["finished", "ended"].includes(room.game?.phase)) throw new Error("The current game is still active.");
      return { ...room, game: freshGame(room, uid) };
    });
  });
}

newGameButton.addEventListener("click", restartGame);
victoryRestartButton.addEventListener("click", () => {
  // Local rematches keep the same players and seats.
  if (gameMode === "local") startLocalGame(gameState.players.map(({ uid, name }) => ({ uid, name })));
  else restartGame();
});
victoryMenuButton.addEventListener("click", returnToMainMenu);
diceRollStage.addEventListener("click", () => {
  if (diceRollStage.classList.contains("is-settled")) setDiceStageState(null);
});

async function initializeOnlinePlay() {
  setOnlineBusy(true);
  retryOnlineButton.hidden = true;
  onlineStatus.textContent = "Connecting to online rooms…";
  const initialWatchToken = roomWatchToken;
  const requestedCode = new URLSearchParams(location.search).get("room")?.trim().toUpperCase();
  if (requestedCode) roomCodeInput.value = requestedCode;
  try {
    firebaseUser = await signIn();
    const storedCode = readStored(storage, resumeKey());
    if (/^[A-HJ-NP-Z2-9]{6}$/.test(storedCode ?? "")) {
      lastRoom = storedCode;
      checkResume();
    }
    setOnlineBusy(false);
    onlineStatus.textContent = "Online rooms ready";
    onlineStatus.dataset.state = "ready";
    if (requestedCode && !/^[A-HJ-NP-Z2-9]{6}$/.test(requestedCode)) {
      homeError.textContent = "That invite code is invalid.";
    } else if (requestedCode && roomWatchToken === initialWatchToken) watchRoom(requestedCode);
  } catch {
    onlineStatus.textContent = "Online unavailable · Local play is ready";
    onlineStatus.dataset.state = "offline";
    retryOnlineButton.hidden = false;
    setOnlineBusy(false);
  }
}

retryOnlineButton.addEventListener("click", initializeOnlinePlay);
window.addEventListener("focus", () => {
  if (!onlineRoomCode && !document.querySelector('[data-screen="home"]').hidden) checkResume();
});
initializeOnlinePlay();
