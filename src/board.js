const SVG_NS = "http://www.w3.org/2000/svg";
const CENTER = 500;
const TRACK_LENGTH = 48;
const BOARD_SURFACE_PATH = "M350 80H650V350H920V650H650V920H350V650H80V350H350Z";

const rotateCounterClockwise = ({ x, y }, turns) => {
  let point = { x, y };
  for (let turn = 0; turn < turns; turn += 1) {
    point = { x: CENTER + (point.y - CENTER), y: CENTER - (point.x - CENTER) };
  }
  return point;
};

export const PLAYER_ORDER = Object.freeze(["red", "blue", "green", "yellow"]);
export const PLAYER_MARKS = Object.freeze({ red: "◆", blue: "●", green: "▲", yellow: "■" });

export const PLAYERS = Object.freeze({
  red: {
    label: "Red",
    color: "#d94b4b",
    darkColor: "#8f2828",
    seat: "south",
    orientation: 90,
    start: "track:2",
    homeEntrance: "track:0",
    baseCenter: { x: 850, y: 850 },
  },
  blue: {
    label: "Blue",
    color: "#367bc7",
    darkColor: "#1f4f88",
    seat: "west",
    orientation: 180,
    start: "track:38",
    homeEntrance: "track:36",
    baseCenter: { x: 150, y: 850 },
  },
  green: {
    label: "Green",
    color: "#3f9b68",
    darkColor: "#23613e",
    seat: "north",
    orientation: 270,
    start: "track:26",
    homeEntrance: "track:24",
    baseCenter: { x: 150, y: 150 },
  },
  yellow: {
    label: "Yellow",
    color: "#e0ad2f",
    darkColor: "#8a6511",
    seat: "east",
    orientation: 0,
    start: "track:14",
    homeEntrance: "track:12",
    baseCenter: { x: 850, y: 150 },
  },
});

export const TRACK_ORDER = Object.freeze(
  Array.from({ length: TRACK_LENGTH }, (_, index) => `track:${index}`),
);

const startColors = Object.fromEntries(
  PLAYER_ORDER.map((color) => [PLAYERS[color].start, color]),
);

const quarterTrack = [
  { x: 500, y: 860 },
  { x: 560, y: 860 },
  { x: 620, y: 860 },
  { x: 620, y: 800 },
  { x: 620, y: 740 },
  { x: 620, y: 680 },
  { x: 620, y: 620 },
  { x: 680, y: 620 },
  { x: 740, y: 620 },
  { x: 800, y: 620 },
  { x: 860, y: 620 },
  { x: 860, y: 560 },
];

const trackHoles = TRACK_ORDER.map((id, index) => ({
  id,
  kind: "track",
  ...rotateCounterClockwise(
    quarterTrack[index % quarterTrack.length],
    Math.floor(index / quarterTrack.length),
  ),
  player: startColors[id] ?? null,
}));

const baseOffsets = Array.from({ length: 5 }, (_, index) => {
  const angle = (-126 + index * 72) * Math.PI / 180;
  return { x: 46 * Math.cos(angle), y: 46 * Math.sin(angle) };
});

export const BASE_POSITIONS = Object.freeze(Object.fromEntries(
  PLAYER_ORDER.map((color) => [
    color,
    Object.freeze(baseOffsets.map((offset, index) => `base:${color}:${index}`)),
  ]),
));

const baseHoles = PLAYER_ORDER.flatMap((color) => {
  const { baseCenter } = PLAYERS[color];
  return BASE_POSITIONS[color].map((id, index) => ({
    id,
    kind: "base",
    player: color,
    x: baseCenter.x + baseOffsets[index].x,
    y: baseCenter.y + baseOffsets[index].y,
  }));
});

export const HOME_POSITIONS = Object.freeze(Object.fromEntries(
  PLAYER_ORDER.map((color) => [
    color,
    Object.freeze(Array.from({ length: 5 }, (_, index) => `home:${color}:${index}`)),
  ]),
));

const homeHoles = PLAYER_ORDER.flatMap((color) => {
  const quarter = { south: 0, east: 1, north: 2, west: 3 }[PLAYERS[color].seat];
  return HOME_POSITIONS[color].map((id, index) => ({
    id,
    kind: "home",
    player: color,
    ...rotateCounterClockwise({ x: 500, y: 800 - index * 60 }, quarter),
  }));
});

const centerAccess = [
  { track: "track:6", exit: "track:6" },
  { track: "track:18", exit: "track:18" },
  { track: "track:30", exit: "track:30" },
  { track: "track:42", exit: "track:42" },
];

export const CENTER_SHORTCUT = Object.freeze({
  id: "center",
  access: Object.freeze(centerAccess),
});

const centerHole = { id: CENTER_SHORTCUT.id, kind: "center", x: CENTER, y: CENTER };

export const BOARD_HOLES = Object.freeze([
  ...trackHoles,
  ...baseHoles,
  ...homeHoles,
  centerHole,
]);

export const HOLES_BY_ID = Object.freeze(Object.fromEntries(
  BOARD_HOLES.map((hole) => [hole.id, hole]),
));

export const START_POSITIONS = Object.freeze(Object.fromEntries(
  PLAYER_ORDER.map((color) => [color, PLAYERS[color].start]),
));

const connections = Object.fromEntries(BOARD_HOLES.map(({ id }) => [id, []]));

TRACK_ORDER.forEach((id, index) => {
  connections[id].push(TRACK_ORDER[(index + 1) % TRACK_LENGTH]);
});

for (const color of PLAYER_ORDER) {
  for (const baseId of BASE_POSITIONS[color]) {
    connections[baseId].push(START_POSITIONS[color]);
  }

  connections[PLAYERS[color].homeEntrance].push(HOME_POSITIONS[color][0]);
  HOME_POSITIONS[color].forEach((id, index) => {
    if (HOME_POSITIONS[color][index + 1]) {
      connections[id].push(HOME_POSITIONS[color][index + 1]);
    }
  });
}

for (const { track, exit } of centerAccess) {
  connections[track].push(CENTER_SHORTCUT.id);
  connections[CENTER_SHORTCUT.id].push(exit);
}

export const ROUTE_CONNECTIONS = Object.freeze(Object.fromEntries(
  Object.entries(connections).map(([id, destinations]) => [id, Object.freeze(destinations)]),
));

export function validateBoardData() {
  const ids = BOARD_HOLES.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) {
    throw new Error("Every board hole must have a unique stable ID.");
  }

  for (const color of PLAYER_ORDER) {
    if (BASE_POSITIONS[color].length !== 5 || HOME_POSITIONS[color].length !== 5) {
      throw new Error(`${color} must have five Base and five Home positions.`);
    }
    if (!HOLES_BY_ID[START_POSITIONS[color]]) {
      throw new Error(`${color} has an invalid Start position.`);
    }
  }

  for (const [from, destinations] of Object.entries(ROUTE_CONNECTIONS)) {
    if (!HOLES_BY_ID[from] || destinations.some((id) => !HOLES_BY_ID[id])) {
      throw new Error(`Route contains an unknown hole at ${from}.`);
    }
  }

  return true;
}

validateBoardData();

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
  return element;
}

function points(ids) {
  return ids.map((id) => `${HOLES_BY_ID[id].x},${HOLES_BY_ID[id].y}`).join(" ");
}

function accessibleHoleName(hole, playerNames = {}) {
  if (hole.kind === "center") return "Gambit center";
  if (hole.kind === "track") return hole.player
    ? `${playerNames[hole.player] ?? PLAYERS[hole.player].label} Start`
    : "the track";
  return `${playerNames[hole.player] ?? PLAYERS[hole.player].label} ${hole.kind} ${Number(hole.id.split(":")[2]) + 1}`;
}

export function describeMove(move) {
  if (move.kind === "leave-base") return "Leave Base";
  const hole = HOLES_BY_ID[move.destination];
  if (move.kind === "exit-gambit") {
    return `Leave Gambit → ${hole.y < CENTER ? "upper" : "lower"} ${hole.x < CENTER ? "left" : "right"}`;
  }
  const destination = hole?.kind === "center" ? " → Gambit" : hole?.kind === "home" ? " → Home" : "";
  return `Move ${move.die} space${move.die === 1 ? "" : "s"}${destination}`;
}

// One set of paint servers per SVG. The menu preview and live board coexist.
function tabletopPaint(defs, prefix, styles) {
  function paint(name, radial, attrs, stops) {
    const id = prefix + "finish-" + name;
    const gradient = svgElement(radial ? "radialGradient" : "linearGradient", { id, ...attrs });
    for (const [offset, color, opacity = 1] of stops) {
      gradient.append(svgElement("stop", { offset, "stop-color": color, "stop-opacity": opacity }));
    }
    defs.append(gradient);
    styles.push("--finish-" + name + ":url(#" + id + ")");
  }
  const diagonal = { x1: "18%", y1: "0%", x2: "80%", y2: "100%" };
  paint("edge", false, diagonal, [[0, "#fff8d8"], [.45, "#b58144"], [.52, "#e9c68b"], [1, "#714725"]]);
  paint("maple", false, diagonal, [[0, "#fff6df"], [.42, "#f6e4be"], [.7, "#f9ebd1"], [1, "#ecd1a3"]]);
  paint("well", false, diagonal, [[0, "#372118"], [.29, "#775336"], [.72, "#c89f6d"], [1, "#ffe5b3"]]);
  paint("night", false, diagonal, [[0, "#080f10"], [.42, "#152622"], [1, "#56746a"]]);
  paint("shade", true, {}, [[0, "#150c05", .78], [.6, "#201006", .48], [1, "#201006", 0]]);
  paint("glint", false, diagonal, [[0, "#fff", .94], [1, "#fff", .08]]);
  for (const color of PLAYER_ORDER) {
    const player = PLAYERS[color];
    paint(color, true, { cx: ".36", cy: ".26", r: ".77" }, [
      [0, "#fff"], [.2, player.color], [.6, player.darkColor], [.81, "#171221"], [1, player.color],
    ]);
  }
  const id = prefix + "wood-grain";
  const grain = svgElement("pattern", { id, patternUnits: "userSpaceOnUse", width: 1000, height: 160 });
  for (let i = 0; i < 19; i++) {
    const y = i * 8 + 5;
    const wave = 6 * Math.cos(i * .65);
    grain.append(svgElement("path", {
      d: "M0 " + y + " q150 " + wave + " 300 0 t300 0 q220 " + -wave + " 400 0",
      fill: "none", stroke: i % 3 ? "#4d2208" : "#fff", "stroke-width": i % 4 ? 1 : 2,
    }));
  }
  defs.append(grain);
  styles.push("--finish-grain:url(#" + id + ")");
}

function drawRoutes(svg) {
  const routes = svgElement("g", { class: "board-routes", "aria-hidden": "true" });
  routes.append(svgElement("polyline", {
    class: "route-line route-line--track",
    points: points([...TRACK_ORDER, TRACK_ORDER[0]]),
  }));

  for (const color of PLAYER_ORDER) {
    routes.append(svgElement("polyline", {
      class: "home-inlay", points: points(HOME_POSITIONS[color]),
      style: "--player-color:" + PLAYERS[color].color,
    }));
    routes.append(svgElement("polyline", {
      class: "route-line route-line--home",
      points: points([PLAYERS[color].homeEntrance, ...HOME_POSITIONS[color]]),
      style: `--player-color: ${PLAYERS[color].color}`,
    }));
  }

  for (const { track } of CENTER_SHORTCUT.access) {
    routes.append(svgElement("polyline", {
      class: "route-line route-line--gambit",
      points: points([track, CENTER_SHORTCUT.id]),
    }));
  }

  svg.append(routes);
}

function drawPlayerZones(svg, state) {
  const zones = svgElement("g", { class: "player-zones", "aria-hidden": "true" });

  for (const color of PLAYER_ORDER) {
    const player = PLAYERS[color];
    const zone = svgElement("g", {
      class: `player-zone${color === state.activePlayer ? " is-active-player" : ""}`,
      style: `--player-color: ${player.color}; --player-dark: ${player.darkColor}`,
    });
    zone.append(svgElement("circle", {
      class: "base-tray",
      cx: player.baseCenter.x,
      cy: player.baseCenter.y,
      r: 84,
    }));

    const label = svgElement("text", {
      class: "base-label",
      x: player.baseCenter.x,
      y: player.baseCenter.y - 99,
      "text-anchor": "middle",
    });
    const name = state.playerNames[color];
    label.textContent = name ? `${name}'s Base` : `${player.label} Base`;
    if (label.textContent.length > 18) {
      label.setAttribute("textLength", "200");
      label.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }
    const emblem = svgElement("text", {
      x: player.baseCenter.x, y: player.baseCenter.y + 120,
      class: "seat-emblem", "text-anchor": "middle",
    });
    emblem.textContent = PLAYER_MARKS[color];
    zone.append(label, emblem);
    zones.append(zone);
  }

  svg.append(zones);
}

export function previewRoute(container, destination) {
  for (const route of container.querySelectorAll("[data-route]")) {
    route.classList.toggle("is-emphasized", route.dataset.route === destination);
    route.classList.toggle("is-muted-route", Boolean(destination && route.dataset.route !== destination));
  }
}

function drawMoveRoutes(svg, state) {
  if (!state.origin) return;
  for (const id of state.legalDestinationIds) {
    const path = state.destinationPaths[id];
    if (!path?.length) continue;
    const route = svgElement("g", {
      class: "move-route", "data-route": id, "aria-hidden": "true",
    });
    for (const className of ["route-edge", "route-trace"]) {
      route.append(svgElement("polyline", { class: className, points: points([state.origin, ...path]) }));
    }
    svg.append(route);
  }
}

function drawHoles(svg, state) {
  const holes = svgElement("g", { class: "board-holes" });

  for (const hole of BOARD_HOLES) {
    const classes = ["board-hole", `board-hole--${hole.kind}`];
    const styles = [];
    const legalDestination = state.legalDestinationIds.has(hole.id);
    const replayStep = state.replayMove?.path?.indexOf(hole.id) ?? -1;
    if (hole.player) classes.push("board-hole--player");
    if (hole.kind === "track" && hole.player) classes.push("is-start");
    if (legalDestination) classes.push("is-legal-move");
    if (replayStep >= 0) classes.push("is-replay-path");
    if (hole.id === state.replayMove?.destinationId) classes.push("is-replay-destination");

    const circle = svgElement("circle", {
      id: `${state.idPrefix}${hole.id}`,
      class: classes.join(" "),
      cx: hole.x,
      cy: hole.y,
      r: hole.kind === "center" ? 19 : 12,
      "data-hole-id": hole.id,
      "aria-hidden": String(!legalDestination),
    });
    if (hole.player) {
      styles.push(`--player-color: ${PLAYERS[hole.player].color}`);
    }
    if (hole.id === state.replayMove?.destinationId) {
      styles.push(`--move-duration: ${state.replayMove.durationMs ?? 800}ms`);
    }
    if (replayStep >= 0) {
      const stepMs = (state.replayMove.durationMs ?? 800) / state.replayMove.path.length;
      styles.push(`--replay-step-delay: ${replayStep * stepMs}ms`);
    }
    if (styles.length) circle.setAttribute("style", styles.join("; "));

    const title = svgElement("title");
    title.textContent = state.destinationLabels[hole.id] ?? accessibleHoleName(hole, state.playerNames);
    circle.append(title);

    if (legalDestination && state.onDestinationSelect) {
      circle.setAttribute("role", "button");
      circle.setAttribute("tabindex", "0");
      circle.setAttribute("aria-label", title.textContent);
      circle.addEventListener("click", () => state.onDestinationSelect(hole.id));
      circle.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          state.onDestinationSelect(hole.id);
        }
      });
      circle.addEventListener("focus", () => previewRoute(svg, hole.id));
      circle.addEventListener("blur", () => previewRoute(svg, null));
    }

    if (legalDestination && !state.captureDestinations.has(hole.id)) {
      holes.append(svgElement("path", {
        class: "landing-diamond", d: "M0 -27L27 0 0 27 -27 0Z",
        transform: "translate(" + hole.x + " " + hole.y + ")", "aria-hidden": "true",
      }));
    }
    holes.append(circle);
  }

  svg.append(holes);
}

// Small die badges show which roll each highlighted destination spends.
function drawDestinationBadges(svg, state) {
  const badges = svgElement("g", { class: "destination-badges", "aria-hidden": "true" });
  for (const id of state.legalDestinationIds) {
    const hole = HOLES_BY_ID[id];
    const dice = state.destinationDice[id];
    if (!hole || !dice?.length) continue;
    const x = hole.x + (hole.kind === "center" ? 22 : 17);
    const y = hole.y - (hole.kind === "center" ? 22 : 17);
    const badge = svgElement("g", { class: "destination-badge", transform: `translate(${x} ${y})` });
    badge.append(svgElement("rect", { x: dice.length > 1 ? -17 : -11, y: -11, width: dice.length > 1 ? 34 : 22, height: 22, rx: 11 }));
    const label = svgElement("text", { y: 1 });
    label.textContent = dice.join("/");
    badge.append(label);
    if (state.captureDestinations.has(id)) {
      badge.classList.add("capture-badge");
      const cross = svgElement("text", { x: dice.length > 1 ? -40 : -34, y: 1, class: "capture-mark" });
      cross.textContent = "×";
      badge.append(cross);
    }
    badges.append(badge);
    // Above the marble layer so tapping an occupied hole also commits a capture.
    // Adjacent hole centers are at least 54 board units apart.
    const target = svgElement("circle", { class: "move-target", cx: hole.x, cy: hole.y, r: 26 });
    target.addEventListener("mouseenter", () => previewRoute(svg, id));
    target.addEventListener("mouseleave", () => previewRoute(svg, null));
    target.addEventListener("click", () => state.onDestinationSelect?.(id));
    badges.append(target);
  }
  svg.append(badges);
}

function drawMarbles(svg, marbles, state) {
  const layer = svgElement("g", { class: "board-marbles" });
  const replayAnimations = [];

  for (const marble of marbles) {
    const actualPosition = HOLES_BY_ID[marble.positionId];
    const movingReplay = marble.id === state.replayMove?.pieceId;
    const capturedReplay = marble.id === state.replayMove?.captureId;
    const replayFrom = movingReplay
      ? HOLES_BY_ID[state.replayMove.fromPositionId]
      : capturedReplay ? HOLES_BY_ID[state.replayMove.capturedFromPositionId] : null;
    const replayDestination = movingReplay
      ? HOLES_BY_ID[state.replayMove.destinationId]
      : capturedReplay ? HOLES_BY_ID[state.replayMove.capturedDestinationId] : null;
    const replaying = replayFrom
      && replayDestination
      && replayFrom.id !== replayDestination.id
      && !state.reducedMotion
      && (state.replayMove.forceMotion
        || !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    const position = replaying ? replayFrom : actualPosition;
    if (!actualPosition || !position || !PLAYERS[marble.color]) {
      throw new Error(`Marble ${marble.id} has invalid board data.`);
    }

    const selectable = state.selectableMarbleIds.has(marble.id);
    const durationMs = state.replayMove?.durationMs ?? 800;
    const captureDelayMs = Math.max(150, durationMs - 125);
    const classes = ["marble"];
    if (marble.color === state.activePlayer) classes.push("is-active-player");
    if (marble.id === state.selectedMarbleId) classes.push("is-selected");
    if (state.legalMarbleIds.has(marble.id)) classes.push("is-legal-move");
    if (state.captureTargetIds.has(marble.id)) classes.push("is-capture-target");
    if (replaying) classes.push("is-replaying");
    if (movingReplay) classes.push("is-replay-piece");
    if (capturedReplay) classes.push("is-replay-capture");
    if (movingReplay && state.replayMove?.captureId) classes.push("is-capture-attacker");

    const group = svgElement("g", {
      class: classes.join(" "),
      role: "button",
      tabindex: selectable ? "0" : "-1",
      "aria-disabled": String(!selectable),
      "aria-pressed": String(marble.id === state.selectedMarbleId),
      "aria-label": marble.label ?? `${state.playerNames[marble.color] ?? PLAYERS[marble.color].label} marble ${marble.number} at ${accessibleHoleName(actualPosition, state.playerNames)}`,
      "data-marble-id": marble.id,
      "data-position-id": marble.positionId,
      style: `--glass:var(--finish-${marble.color}); --player-color: ${PLAYERS[marble.color].color}; --player-dark: ${PLAYERS[marble.color].darkColor}; --move-duration: ${durationMs}ms; --capture-delay: ${captureDelayMs}ms`,
      transform: `translate(${position.x} ${position.y})`,
    });

    group.append(
      svgElement("circle", { class: "marble-hit-area", r: 26 }),
      svgElement("ellipse", { class: "ball-shadow", cx: 3, cy: 6, rx: 21, ry: 17 }),
      svgElement("circle", { class: "marble-focus", r: 18 }),
      svgElement("circle", { class: "marble-active-ring", r: 16 }),
      svgElement("circle", { class: "marble-disc", r: 13 }),
      svgElement("ellipse", { class: "marble-shine", cx: -6, cy: -10, rx: 6, ry: 3, transform: "rotate(-32 -6 -10)" }),
      svgElement("path", { class: "ball-reflection", d: "M2 14 Q12 13 14 3 Q10 11 2 14" }),
    );
    const number = svgElement("text", { class: "marble-number", "aria-hidden": "true", y: 1 });
    number.textContent = marble.number;
    group.append(number);
    if (actualPosition.kind === "track" || actualPosition.kind === "center") {
      const mark = svgElement("text", {
        class: "piece-mark", x: -17, y: 22, "text-anchor": "middle", "aria-hidden": "true",
      });
      mark.textContent = PLAYER_MARKS[marble.color];
      group.append(mark);
    }
    if (marble.id === state.selectedMarbleId || state.captureTargetIds.has(marble.id)) {
      group.append(svgElement("path", {
        class: "selection-corners", d: "M-24 -12V-24H-12 M12 -24H24V-12 M24 12V24H12 M-12 24H-24V12",
      }));
    }

    if (replaying) {
      const path = movingReplay
        ? [replayFrom, ...(state.replayMove.path ?? [state.replayMove.destinationId])
          .map((id) => HOLES_BY_ID[id]).filter(Boolean)]
        : [replayFrom, replayDestination];
      const animation = svgElement("animateTransform", {
        attributeName: "transform",
        type: "translate",
        values: path.map(({ x, y }) => `${x} ${y}`).join(";"),
        keyTimes: path.map((_, index) => index / (path.length - 1)).join(";"),
        dur: capturedReplay ? "450ms" : `${durationMs}ms`,
        begin: "indefinite",
        calcMode: "linear",
        fill: "freeze",
      });
      group.append(animation);
      replayAnimations.push({ animation, delay: capturedReplay ? captureDelayMs : 0 });
    }

    if (selectable && state.onMarbleSelect) {
      group.addEventListener("click", () => state.onMarbleSelect(marble.id));
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          state.onMarbleSelect(marble.id);
        }
      });
    }

    layer.append(group);
  }

  svg.append(layer);
  return replayAnimations;
}

// A separate, noninteractive map avoids covering legal moves on the live board.
function drawReview(svg, moves) {
  const layer = svgElement("g", { class: "review-routes", "aria-hidden": "true" });
  const pins = [];
  moves.forEach((move, index) => {
    const start = HOLES_BY_ID[move.fromPositionId];
    const end = HOLES_BY_ID[move.destinationId];
    if (!start || !end) return;
    const path = Array.isArray(move.path) ? move.path.filter((id) => HOLES_BY_ID[id]) : [];
    if (path.at(-1) !== end.id) path.push(end.id);
    const trace = points([start.id, ...path]);
    const color = index === 0 ? "#005c51" : "#82256d";
    layer.append(
      svgElement("polyline", { points: trace, stroke: "white", "stroke-width": 20 }),
      svgElement("polyline", { points: trace, stroke: color, "stroke-width": 12 }),
      svgElement("circle", { cx: start.x, cy: start.y, r: 14, fill: "white", stroke: color, "stroke-width": 7 }),
    );
    const pin = svgElement("g", { transform: "translate(" + end.x + " " + end.y + ")" });
    const number = svgElement("text", { y: 12, "text-anchor": "middle" });
    number.textContent = index + 1;
    pin.append(svgElement("circle", { r: 26, fill: color, stroke: "white", "stroke-width": 4 }), number);
    pins.push(pin);
  });
  layer.append(...pins);
  svg.append(layer);
}

export function renderBoard(container, options = {}) {
  const focusedMarble = document.activeElement?.getAttribute?.("data-marble-id");
  const focusedHole = document.activeElement?.getAttribute?.("data-hole-id");
  const state = {
    idPrefix: options.idPrefix ?? "",
    activePlayer: options.activePlayer ?? null,
    legalDestinationIds: new Set(options.legalDestinationIds ?? []),
    destinationLabels: options.destinationLabels ?? {},
    destinationDice: options.destinationDice ?? {},
    destinationPaths: options.destinationPaths ?? {},
    origin: options.marbles?.find(({ id }) => id === options.selectedMarbleId)?.positionId,
    captureDestinations: new Set(options.captureDestinations ?? []),
    captureTargetIds: new Set(options.captureTargetIds ?? []),
    legalMarbleIds: new Set(options.legalMarbleIds ?? []),
    selectableMarbleIds: new Set(options.selectableMarbleIds ?? []),
    selectedMarbleId: options.selectedMarbleId ?? null,
    onMarbleSelect: options.onMarbleSelect ?? null,
    onDestinationSelect: options.onDestinationSelect ?? null,
    playerNames: options.playerNames ?? {},
    replayMove: options.replayMove ?? null,
    reducedMotion: options.reducedMotion ?? false,
  };

  const svg = svgElement("svg", {
    class: "game-board tabletop",
    viewBox: "0 0 1000 1000",
    role: "group",
    "aria-labelledby": `${state.idPrefix}board-title ${state.idPrefix}board-description`,
  });
  // Skins can fill the surface with this gradient; its stop colours come from CSS.
  const shadeId = `${state.idPrefix}board-surface-shade`;
  const shade = svgElement("radialGradient", { id: shadeId, cx: "50%", cy: "45%", r: "62%" });
  shade.append(
    svgElement("stop", { class: "board-shade-light", offset: "0%" }),
    svgElement("stop", { class: "board-shade-dark", offset: "100%" }),
  );
  const defs = svgElement("defs");
  defs.append(shade);
  const styles = [`--board-surface-shade: url(#${shadeId})`];
  tabletopPaint(defs, state.idPrefix, styles);
  if (PLAYERS[state.activePlayer]) {
    styles.push(`--active-player-color: ${PLAYERS[state.activePlayer].color}`, `--active-player-dark: ${PLAYERS[state.activePlayer].darkColor}`);
  }
  svg.setAttribute("style", styles.join("; "));
  const title = svgElement("title", { id: `${state.idPrefix}board-title` });
  title.textContent = "Brian's Aggravation game board";
  const description = svgElement("desc", { id: `${state.idPrefix}board-description` });
  description.textContent = "A four-player board with five Base and Home positions per player, a shared track, and the center Gambit.";
  svg.append(
    title,
    description,
    defs,
    svgElement("path", { class: "inlay-edge", d: BOARD_SURFACE_PATH }),
    svgElement("path", { class: "board-surface", d: BOARD_SURFACE_PATH }),
    svgElement("path", { class: "grain-veil", d: BOARD_SURFACE_PATH, "aria-hidden": "true" }),
  );

  drawRoutes(svg);
  drawPlayerZones(svg, state);
  drawMoveRoutes(svg, state);
  drawHoles(svg, state);
  const replayAnimations = drawMarbles(svg, options.marbles ?? [], state);
  drawDestinationBadges(svg, state);
  if (options.review) drawReview(svg, options.review);
  container.replaceChildren(svg);
  if (focusedMarble || focusedHole) {
    const targets = container.querySelectorAll?.("[data-marble-id], [data-hole-id]") ?? [];
    [...targets].find((element) => focusedMarble
      ? element.getAttribute("data-marble-id") === focusedMarble
      : element.getAttribute("data-hole-id") === focusedHole && element.getAttribute("tabindex") === "0")?.focus({ preventScroll: true });
  }
  (globalThis.requestAnimationFrame ?? ((callback) => callback()))(() => {
    for (const { animation, delay } of replayAnimations) {
      if (delay) setTimeout(() => animation.beginElement(), delay);
      else animation.beginElement();
    }
  });
}
