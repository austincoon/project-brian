import { describeMove, HOME_POSITIONS, START_POSITIONS, TRACK_ORDER } from "./board.js";
import { applyMove, getLegalMoves } from "./game.js";

export function groupDestinations(moves, pieceId) {
  const groups = new Map();
  for (const move of moves) {
    if (move.pieceId !== pieceId) continue;
    if (!groups.has(move.destination)) groups.set(move.destination, []);
    const choices = groups.get(move.destination);
    if (!choices.some(({ die }) => die === move.die)) choices.push(move);
  }
  return groups;
}

// Only simulate on the immutable engine snapshot. Never run a game action for a preview.
export function previewMove(state, move) {
  const { turnUid, remainingDice } = state;
  const next = applyMove(state, turnUid, move.pieceId, move.destination, move.die);
  const captured = state.pieces[move.captureId];
  const opponent = captured && state.players.find(({ uid }) => uid === captured.ownerUid);
  const title = describeMove(move) + (opponent ? " · Capture " + opponent.name : "");
  if (next.phase === "finished") return { title, detail: "Wins the game" };
  if (next.phase === "move") {
    const [die] = next.remainingDice;
    const options = getLegalMoves(next, turnUid);
    const pieces = new Set(options.map(({ pieceId }) => {
      const piece = next.pieces[pieceId];
      return piece.positionId.startsWith("base:") ? "Base" : "#" + piece.number;
    }));
    const follow = options.length === 1 ? describeMove(options[0]) : "Play " + [...pieces].join(", ");
    return { title, detail: "Keep " + die + " · " + follow };
  }
  const other = remainingDice[0] === move.die ? remainingDice[1] : remainingDice[0];
  const blocked = remainingDice.length === 2 ? other + " blocked · " : "";
  const nextPlayer = next.players.find(({ uid }) => uid === next.turnUid);
  return { title, detail: blocked + (next.turnUid === turnUid ? "Doubles · Roll again" : nextPlayer.name + " goes next") };
}

export function blockedReason(state, uid, dice) {
  const pieces = Object.values(state.pieces).filter((piece) => piece.ownerUid === uid);
  const base = pieces.filter((piece) => piece.positionId.startsWith("base:"));
  const color = pieces[0]?.color;
  if (base.length && pieces.every((piece) => base.includes(piece) || piece.positionId.startsWith("home:"))
      && !dice.some((die) => die === 1 || die === 6)) {
    return "A 1 or 6 brings a marble out of Base.";
  }
  if (base.length && dice.some((die) => die === 1 || die === 6)
      && pieces.some((piece) => piece.positionId === START_POSITIONS[color])) {
    return "A friendly marble blocks Start.";
  }
  if (pieces.some((piece) => piece.positionId === "center") && !dice.some((die) => die === 1 || die === 6)) {
    return "Leaving the Gambit requires a 1 or 6.";
  }
  if (color) {
    const occupied = new Set(pieces.map(({ positionId }) => positionId));
    const last = pieces.find((piece) => piece.positionId.startsWith("track:"));
    if (last && HOME_POSITIONS[color].slice(1).every((id) => occupied.has(id))) {
      const distance = TRACK_ORDER.length - 1 - last.progress;
      if (distance > 0 && distance <= 6) return "Home needs an exact " + distance + ".";
    }
  }
  return "Neither die has a legal move.";
}
