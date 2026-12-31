// Illustrations des cartes, dessinées à partir du contenu : ingrédients d'un plat, matière d'un cours, type de sport.
import { plain } from "../meals.js";

const NS = "http://www.w3.org/2000/svg", W = 320, H = 180;
let serial = 0;
function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children.flat(Infinity).filter(Boolean));
  return el;
}
function random(seed) {
  let n = 2166136261;
  for (const c of seed) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return () => { n = Math.imul(n ^ (n >>> 15), 2246822507) + 0x9e3779b9 | 0; return ((n ^ (n >>> 13)) >>> 0) / 4294967296; };
}
const canvas = (...children) => s("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "xMidYMid slice", class: "art", "aria-hidden": "true" }, children);
function gradient(stops, attrs = {}, type = "linearGradient") {
  const id = "g" + ++serial;
  return [s("defs", {}, s(type, { id, ...attrs }, stops.map(([offset, color]) => s("stop", { offset, "stop-color": color })))), `url(#${id})`];
}
const backdrop = (light, dark) => {
  const [defs, fill] = gradient([[0, light], [1, dark]], { cx: .3, cy: .15, r: 1.05 }, "radialGradient");
  return [defs, s("rect", { width: W, height: H, fill, class: "back", "data-light": light, "data-dark": dark })];
};
// Zone utile du dessin (x, y, largeur, hauteur), pour les vignettes étroites.
const framed = (box, svg) => { svg.dataset.frame = box; return svg; };
// Vignette du calendrier : le dessin y tient en entier, quelle que soit sa hauteur, et son fond remplit le reste.
export function thumb(svg) {
  const back = svg.querySelector(".back"), { light, dark } = back.dataset; back.remove();
  svg.setAttribute("viewBox", svg.dataset.frame ?? "56 24 208 136"); svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const box = document.createElement("span"); box.className = "thumb"; box.style.background = `radial-gradient(circle at 30% 15%,${light},${dark})`; box.append(svg);
  return box;
}
const at = (x, y, r = 0, k = 1) => ({ transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${r.toFixed(0)}) scale(${k})` });
const dot = (cx, cy, r, fill, more = {}) => s("circle", { cx, cy, r, fill, ...more });

// --- Morceaux d'aliments, dessinés autour de (0,0) ---
const cube = (fill, light) => () => [s("rect", { x: -11, y: -8, width: 22, height: 16, rx: 5, fill }), s("rect", { x: -8, y: -6, width: 14, height: 5, rx: 2.5, fill: light, opacity: .55 })];
const bean = (fill, light) => () => [s("ellipse", { rx: 8, ry: 5, fill }), s("ellipse", { cx: -2, cy: -2, rx: 3.5, ry: 1.3, fill: light, opacity: .7 })];
const PIECES = [
  [/banane/, () => [dot(0, 0, 13, "#e9cf7a"), dot(0, 0, 11, "#fbefc0"), [0, 120, 240].map(a => s("ellipse", { cx: 0, cy: -3.6, rx: 1.1, ry: 2.4, fill: "#8d6b33", transform: `rotate(${a})` }))], 6],
  [/fruit rouge|framboise|myrtille|fraise/, () => [dot(-5, 3, 7, "#a51d46"), dot(5, 4, 7, "#c92c58"), dot(0, -5, 7, "#5a2c7d"), dot(-2, -7, 2, "#a984cc"), dot(3, 2, 1.8, "#ff8fae")], 6],
  [/carotte/, () => [dot(0, 0, 10, "#e2701a"), dot(0, 0, 6.5, "#f79a45"), dot(0, 0, 2.5, "#e2701a")], 6],
  [/petit pois/, () => [dot(-6, 2, 5, "#5f9e35"), dot(4, 4, 5, "#74b843"), dot(1, -5, 5, "#69ab3b"), dot(0, -7, 1.4, "#c4e8a2")], 8],
  [/epinard|salade|basilic|coriandre|persil|brocoli|courgette/, () => [s("path", { d: "M-15 0C-8-13 8-12 16 0 8 11-8 12-15 0Z", fill: "#2f7a3d" }), s("path", { d: "M-14 0H13M-5 0l5-6M-5 0l5 6M4 0l4-4M4 0l4 4", stroke: "#8cc98a", "stroke-width": 1.2, fill: "none" })], 7],
  [/^oeuf/, () => [s("path", { d: "M-20-3C-21-17-5-20 6-17 21-14 24 1 15 12 6 21-9 18-15 12-19 8-20 3-20-3Z", fill: "#fffdf6" }), dot(0, -1, 9, "#f6a81c"), dot(-3, -4, 2.6, "#ffe08a")], 2],
  [/poulet|dinde/, cube("#c98a45", "#f0c98a"), 7],
  [/boeuf|porc|steak|jambon|lardon/, cube("#7b3b25", "#b56d4b"), 7],
  [/thon|saumon|poisson|crevette/, cube("#e3a08a", "#ffe0d2"), 7],
  [/haricot rouge/, bean("#6b1723", "#c96a72"), 11],
  [/lentille/, bean("#d9772b", "#ffc98d"), 9],
  [/pois chiche/, () => [dot(0, 0, 6.5, "#d9ae62"), dot(-2, -2, 2, "#f7dfa8")], 9],
  [/amande|noix|noisette|cacahuete$|cajou/, () => [s("path", { d: "M-10 0C-6-8 5-8 11 0 5 8-6 8-10 0Z", fill: "#b27742" }), s("path", { d: "M-6 0H7M-4-3H4", stroke: "#dfae78", "stroke-width": 1.1 })], 6],
  [/datte|raisin sec/, () => [s("ellipse", { rx: 12, ry: 6.5, fill: "#4e2413" }), s("path", { d: "M-7-2Q0-5 7-2", stroke: "#a05c36", "stroke-width": 1.6, fill: "none" })], 5],
  [/chocolat/, () => [s("rect", { x: -9, y: -7, width: 18, height: 14, rx: 2, fill: "#3b1d12" }), s("path", { d: "M-6-4H5V3", stroke: "#7d4c34", "stroke-width": 1.4, fill: "none" })], 5],
  [/pomme de terre|patate/, () => [s("rect", { x: -13, y: -10, width: 26, height: 20, rx: 8, fill: "#d99b34" }), s("rect", { x: -10, y: -8, width: 20, height: 14, rx: 6, fill: "#f4cd70" })], 9],
  [/emmental|fromage|parmesan|mozzarella/, () => [s("path", { d: "M-13-3Q0-9 13-1", stroke: "#ffe39a", "stroke-width": 4.5, "stroke-linecap": "round", fill: "none" })], 9],
  [/avocat/, () => [s("ellipse", { rx: 13, ry: 9, fill: "#5d8c32" }), s("ellipse", { rx: 10.5, ry: 6.8, fill: "#d6e28d" })], 5],
  [/tomate|poivron/, () => [dot(0, 0, 9.5, "#c0321d"), dot(0, 0, 7, "#e4583a"), [0, 120, 240].map(a => s("ellipse", { cx: 0, cy: -3.4, rx: 1.5, ry: 2.4, fill: "#ffc08a", transform: `rotate(${a})` }))], 4],
  [/oignon/, () => [s("path", { d: "M-9 3A9 9 0 0 1 9 3M-5 4A5 5 0 0 1 5 4", stroke: "#eadcf0", "stroke-width": 2.2, fill: "none", "stroke-linecap": "round" })], 4],
  [/galette de riz/, () => [dot(0, 0, 25, "#e8dcc0"), dot(0, 0, 21, "#a9672f"), ...[[-9, -6], [6, -9], [8, 7], [-6, 9], [0, 0]].map(([x, y]) => dot(x, y, 2.4, "#d59a5a"))], 4],
  [/flocon/, () => [s("ellipse", { rx: 5, ry: 3.6, fill: "#e5cfa1" }), s("path", { d: "M-3 0H3", stroke: "#b8965a", "stroke-width": 1 })], 13],
];
const pieceFor = name => PIECES.find(([re]) => re.test(name));

const BASES = [
  [/curry|dahl|lentille corail/, "#d98d22", "#f3bb52"], [/chili|bolognaise/, "#8f2f17", "#c95a30"], [/smoothie|fruits rouges/, "#b93266", "#ea7ba0"],
  [/yaourt|skyr/, "#ece5d8", "#ffffff"], [/porridge|avoine/, "#cbae7a", "#ead6ab"], [/chocolat|cacao/, "#6a402a", "#9b6748"],
  [/tomate/, "#c9502c", "#ef8a5c"], [/creme|pates|gratin/, "#e0b070", "#f6d9a4"], [/riz/, "#eee5d2", "#fffaf0"], [/soupe|veloute/, "#cf7a2a", "#f0ab5c"],
];
const TABLES = [["#34504f", "#0f1c1e"], ["#5a3326", "#1d0f0c"], ["#3d4663", "#12151f"], ["#5a4a26", "#1b160b"], ["#4b3158", "#170f1d"], ["#2f5140", "#0e1a14"]];

const scatter = (rnd, count, rx, ry) => Array.from({ length: count }, (_, i) => {
  const a = i * 2.39996 + rnd() * .5, d = Math.sqrt((i + .6) / count);
  return [Math.cos(a) * d * rx, Math.sin(a) * d * ry, rnd() * 360];
});
function toppings(names, rnd, rx, ry, k = 1, max = 26) {
  const found = [...new Map(names.map(n => [pieceFor(n), n]).filter(([p]) => p)).keys()];
  let list = found.flatMap(([, draw, n]) => Array.from({ length: n }, () => draw));
  list = list.map(d => [rnd(), d]).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, max);
  return scatter(rnd, list.length, rx, ry).map(([x, y, r], i) => s("g", at(x, y, r, k), list[i]()));
}

function glass(title, names, rnd) {
  const [dark, light] = /rouge|fraise|framboise/.test(title) ? ["#a3244f", "#ef7fa3"] : /cacao|chocolat|cafe/.test(title) ? ["#5a3220", "#b98058"] : /epinard|avocat|vert/.test(title) ? ["#4d7d33", "#a9cf74"] : /mangue|abricot/.test(title) ? ["#d9801c", "#ffc65c"] : ["#c79a4e", "#f6dfa2"];
  const [d1, liquid] = gradient([[0, light], [1, dark]], { x1: 0, y1: 0, x2: .5, y2: 1 });
  const fruit = [[62, 150, -10], [96, 162, 40], [238, 154, 20], [268, 140, 80], [214, 166, 60]], draw = names.map(pieceFor).filter(p => p && !/flocon/.test(p[0].source));
  return canvas(backdrop(dark, "#120d10"), d1,
    dot(160, 78, 84, light, { opacity: .16 }), s("ellipse", { cx: 160, cy: 168, rx: 120, ry: 14, fill: "#000", opacity: .35 }),
    s("path", { d: "M176 40 L198-6", stroke: "#fff", "stroke-width": 7, "stroke-linecap": "round", opacity: .92 }), s("path", { d: "M179 34 L198-6", stroke: light, "stroke-width": 7, "stroke-dasharray": "7 9", opacity: .8 }),
    s("path", { d: "M118 26H202L191 156Q190 166 180 166H140Q130 166 129 156Z", fill: "#fff", opacity: .2 }),
    s("path", { d: "M121 42H199L189 153Q188 161 180 161H140Q132 161 131 153Z", fill: liquid }),
    s("ellipse", { cx: 160, cy: 42, rx: 39, ry: 8, fill: light }), s("ellipse", { cx: 154, cy: 41, rx: 22, ry: 3.5, fill: "#fff", opacity: .5 }),
    s("path", { d: "M132 56L139 144", stroke: "#fff", "stroke-width": 5, "stroke-linecap": "round", opacity: .4 }),
    draw.length && fruit.map(([x, y, r], i) => s("g", at(x, y, r + rnd() * 30, 1.35), draw[i % draw.length][1]())));
}
function stack(title, names, rnd) {
  const dark = /sarrasin/.test(title), [side, top] = dark ? ["#6d4526", "#a87443"] : ["#b8732c", "#e7ae5b"], [light, deep] = TABLES[Math.floor(rnd() * TABLES.length)];
  const extra = [...new Set(names.filter(n => dark && /galette/.test(title) || !/^oeuf/.test(n)).map(pieceFor).filter(p => p && !/flocon/.test(p[0].source)))].slice(0, 4);
  return canvas(backdrop(light, deep), s("ellipse", { cx: 160, cy: 152, rx: 128, ry: 24, fill: "#000", opacity: .3 }), s("ellipse", { cx: 160, cy: 143, rx: 122, ry: 25, fill: "#f1ece2" }), s("ellipse", { cx: 160, cy: 140, rx: 96, ry: 18, fill: "#d8d0c2" }),
    [0, 1, 2, 3].map(i => { const y = 130 - i * 16, x = 160 + (rnd() - .5) * 10; return [s("rect", { x: x - 76, y: y - 4, width: 152, height: 17, rx: 8.5, fill: side }), s("ellipse", { cx: x, cy: y - 2, rx: 76, ry: 16, fill: top })]; }),
    !dark && s("path", { d: "M104 78Q130 66 160 68 200 66 216 80 218 92 212 108 206 112 204 100 200 90 190 92 184 96 184 122 178 128 175 116 172 94 160 94 140 96 138 108 132 114 130 100 126 88 104 78Z", fill: "#c96f12", opacity: .85 }),
    extra.flatMap((p, i) => [0, 1].map(j => s("g", at(126 + i * 24 + j * 12, 74 - (i % 2) * 6 + j * 7, rnd() * 360, 1.15), p[1]()))));
}
function dish(title, names, rnd) {
  const [light, deep] = TABLES[Math.floor(rnd() * TABLES.length)], base = BASES.find(([re]) => re.test(title)) ?? BASES[7];
  return canvas(backdrop(light, deep), s("rect", { x: 34, y: 30, width: 260, height: 142, rx: 26, fill: "#000", opacity: .35 }), s("rect", { x: 8, y: 74, width: 304, height: 42, rx: 14, fill: "#c9533a" }), s("rect", { x: 28, y: 16, width: 264, height: 148, rx: 28, fill: "#e26a4c" }), s("rect", { x: 40, y: 27, width: 240, height: 126, rx: 19, fill: base[1] }),
    s("g", at(160, 90), toppings(names, rnd, 108, 52, 1.25, 34)));
}
function bowl(title, names, rnd) {
  const [light, deep] = TABLES[Math.floor(rnd() * TABLES.length)], base = BASES.find(([re]) => re.test(title)) ?? BASES[7], x = 160, y = 96;
  const [defs, fill] = gradient([[0, base[2]], [1, base[1]]], { cx: .4, cy: .35, r: .75 }, "radialGradient");
  const rice = names.some(n => /^riz/.test(n)) && !/riz (au lait|saute)/.test(title), pasta = names.some(n => /^(pates?|spaghetti|nouille|tagliatelle)/.test(n));
  const flat = /galettes? de riz/.test(title), balls = /boule/.test(title);
  const clip = "c" + ++serial, rest = names.filter(n => !/^riz/.test(n));
  return canvas(backdrop(light, deep), defs, s("defs", {}, s("clipPath", { id: clip }, dot(x, y, 74))),
    dot(x + 8, y + 12, 94, "#000", { opacity: .35 }), dot(x, y, 92, "#f3eee4"), dot(x, y, 82, "#d9d1c3"), dot(x, y, 74, flat || balls ? "#efe9dd" : fill),
    s("g", { "clip-path": `url(#${clip})` },
      rice && [s("path", { d: `M${x + 4} ${y - 80}Q${x - 14} ${y} ${x + 10} ${y + 80}H${x + 90}V${y - 80}Z`, fill: "#f8f2e4" }), Array.from({ length: 46 }, () => s("rect", { x: -4, y: -1.4, width: 8, height: 2.8, rx: 1.4, fill: rnd() > .5 ? "#fff" : "#dfd3b9", ...at(x + 8 + rnd() * 64, y - 66 + rnd() * 132, rnd() * 180) }))],
      pasta && Array.from({ length: 15 }, () => s("path", { d: "M-46 0Q-23-22 0 0T46 0", stroke: rnd() > .5 ? "#f3cf7c" : "#e4b458", "stroke-width": 6, fill: "none", "stroke-linecap": "round", ...at(x - 30 + rnd() * 60, y - 45 + rnd() * 90, rnd() * 360) })),
      /riz (au lait|saute)/.test(title) && Array.from({ length: 80 }, () => s("rect", { x: -4, y: -1.5, width: 8, height: 3, rx: 1.5, fill: rnd() > .5 ? "#fff" : "#d9caa6", ...at(x - 70 + rnd() * 140, y - 70 + rnd() * 140, rnd() * 180) })),
      balls ? scatter(rnd, 7, 46, 46).map(([a, b]) => [dot(x + a, y + b, 19, "#5b3a22"), dot(x + a - 5, y + b - 6, 8, "#8d613c"), dot(x + a + 6, y + b + 4, 2, "#e0c391"), dot(x + a - 2, y + b + 9, 2, "#e0c391")])
        : flat ? [...scatter(rnd, 4, 34, 34).map(([a, b, r]) => s("g", at(x + a, y + b, r), pieceFor("galette de riz")[1]())), toppings(rest.filter(n => !/galette/.test(n)), rnd, 46, 46, 1, 10).map(g => s("g", at(x, y), g))]
        : s("g", at(rice ? x - 34 : x, y), toppings(rest, rnd, rice ? 34 : 58, 58, rice ? 1.05 : 1.15, rice ? 20 : 26))),
    s("path", { d: `M${x - 78} ${y - 26}A82 82 0 0 1 ${x - 26} ${y - 78}`, stroke: "#fff", "stroke-width": 5, "stroke-linecap": "round", fill: "none", opacity: .75 }));
}
export function mealArt(meal, source = meal) {
  const title = plain(meal.title), names = source.ingredients.map(i => plain(i.name)), rnd = random(title);
  if (/shake|smoothie(?! bowl)|milkshake/.test(title)) return framed("70 -4 180 184", glass(title, names, rnd));
  if (/pancake|crepe|galettes? de sarrasin|gaufre/.test(title)) return framed("32 40 256 136", stack(title, names, rnd));
  if (/gratin|roti|au four|lasagne|plaque/.test(title)) return framed("4 12 312 156", dish(title, names, rnd));
  return framed("64 0 192 192", bowl(title, names, rnd));
}
export function trayArt() {
  return framed("28 14 264 152", canvas(backdrop("#4a5568", "#14171e"), s("rect", { x: 38, y: 26, width: 244, height: 140, rx: 20, fill: "#000", opacity: .3 }), s("rect", { x: 32, y: 18, width: 256, height: 142, rx: 20, fill: "#d8dde6" }), s("rect", { x: 42, y: 28, width: 236, height: 122, rx: 13, fill: "#b9c1ce" }),
    dot(130, 92, 52, "#fff"), dot(130, 92, 40, "#e9e6df"), s("path", { d: "M130 52A40 40 0 0 1 130 132Z", fill: "#e6b04c" }), dot(114, 92, 15, "#a5532c"),
    dot(226, 64, 26, "#fff"), dot(226, 64, 19, "#6aa84a"), s("rect", { x: 200, y: 102, width: 54, height: 36, rx: 9, fill: "#fff" }), dot(227, 120, 11, "#e2573c"),
    s("path", { d: "M58 60V126M52 60V78Q52 84 58 84 64 84 64 78V60", stroke: "#fff", "stroke-width": 4, "stroke-linecap": "round", fill: "none" })));
}

// --- Cours ---
const line = (d, more = {}) => s("path", { d, fill: "none", stroke: "#fff", "stroke-width": 5, "stroke-linecap": "round", "stroke-linejoin": "round", ...more });
const SUBJECTS = [
  [/algo|structure|poo|objet/, "#6d4bd8", "#1a0f45", () => [line("M160 48L104 98M160 48L216 98M104 98L76 146M104 98L132 146M216 98L244 146", { opacity: .55 }), [[160, 46, 19], [104, 98, 15], [216, 98, 15], [76, 146, 11], [132, 146, 11], [244, 146, 11]].map(([x, y, r], i) => dot(x, y, r, i % 2 ? "#c9b8ff" : "#fff"))]],
  [/base|donnees|sql/, "#138a72", "#04261f", () => [[128, 90, 52].map((y, i) => [s("path", { d: `M98 ${y}V${y + 26}A62 17 0 0 0 222 ${y + 26}V${y}Z`, fill: ["#6fd3bb", "#a4eadb", "#dcfff7"][i] }), s("ellipse", { cx: 160, cy: y, rx: 62, ry: 17, fill: "#fff", opacity: .92 }), dot(204, y + 22, 3.5, "#0c5c4b")])]],
  [/theor|automat|math|logique|proba|analyse|algebre/, "#c2417c", "#360a21", () => [line("M118 84Q160 46 200 82M200 104Q160 142 118 106M64 94H86", { opacity: .7 }), line("M190 68L202 84L184 88M128 120L116 104L134 100", { "stroke-width": 4 }), dot(104, 94, 27, "none", { stroke: "#fff", "stroke-width": 5 }), dot(216, 94, 27, "none", { stroke: "#fff", "stroke-width": 5 }), dot(216, 94, 18, "none", { stroke: "#ffb6d5", "stroke-width": 4 }), dot(104, 94, 9, "#ffb6d5")]],
  [/anglais|langue|communication|espagnol|allemand/, "#d9822b", "#3a1b04", () => [s("path", { d: "M76 44H176Q192 44 192 60V96Q192 112 176 112H118L94 134V112H76Q60 112 60 96V60Q60 44 76 44Z", fill: "#fff" }), s("path", { d: "M208 76H238Q252 76 252 90V124Q252 138 238 138H232V156L212 138H166Q152 138 152 124H178Q208 124 208 94Z", fill: "#ffcf96" }), line("M84 70H164M84 90H138", { stroke: "#a85c12", "stroke-width": 6 })]],
  [/reseau|systeme distrib|telecom/, "#2a86c9", "#06233a", () => [line("M160 92L88 52M160 92L236 48M160 92L82 138M160 92L240 136", { opacity: .55 }), dot(160, 92, 24, "#fff"), [[88, 52], [236, 48], [82, 138], [240, 136]].map(([x, y]) => dot(x, y, 14, "#a9dcff"))]],
  [/projet|gestion|entreprise/, "#4d6b7f", "#101c25", () => [[62, 130, 198].map((x, i) => [s("rect", { x, y: 34, width: 58, height: 116, rx: 10, fill: "#fff", opacity: .16 }), Array.from({ length: 3 - i }, (_, j) => s("rect", { x: x + 7, y: 42 + j * 34, width: 44, height: 27, rx: 6, fill: ["#fff", "#ffd166", "#8ce0b5"][i] }))])]],
  [/program|web|java|python|\bc\b|logiciel|systeme/, "#2f62d9", "#081638", () => [line("M112 44Q90 44 90 64V78Q90 92 74 92 90 92 90 106V120Q90 140 112 140M208 44Q230 44 230 64V78Q230 92 246 92 230 92 230 106V120Q230 140 208 140", { "stroke-width": 9 }), line("M130 72H174M142 93H194M130 114H160", { stroke: "#9dbbff", "stroke-width": 7 })]],
];
const subjectOf = subject => SUBJECTS.find(([re]) => re.test(plain(subject)));
export const courseColor = subject => subjectOf(subject)?.[1] ?? "#5b6478";
export function courseArt(subject) {
  const [, light, deep, draw] = subjectOf(subject) ?? [0, "#5b6478", "#12151c", () => [s("path", { d: "M160 56Q126 36 74 46V138Q126 128 160 148Z", fill: "#fff" }), s("path", { d: "M160 56Q194 36 246 46V138Q194 128 160 148Z", fill: "#cfd6e4" }), line("M92 68Q120 64 142 72M92 90Q120 86 142 94M178 72Q200 64 228 68", { stroke: "#7c869b", "stroke-width": 4 })]];
  return canvas(backdrop(light, deep), dot(262, 26, 92, "#fff", { opacity: .05 }), dot(40, 170, 70, "#fff", { opacity: .05 }), draw());
}

// --- Sport ---
const SPORTS = [
  [/course|courir|run|footing|jog|marche/, "#e0523a", "#3a0d08", () => [[0, 1, 2, 3].map(i => s("ellipse", { cx: 160, cy: 190, rx: 210 - i * 36, ry: 142 - i * 30, fill: "none", stroke: "#fff", "stroke-width": 4, opacity: .85 - i * .12 })), line("M36 172L98 172", { opacity: 0 })]],
  [/natation|piscine|nage/, "#1f9ec4", "#052a3c", () => [50, 84, 118, 152].map((y, i) => line(`M-10 ${y}Q20 ${y - 20} 50 ${y}T110 ${y}T170 ${y}T230 ${y}T290 ${y}T350 ${y}`, { "stroke-width": 9, opacity: .95 - i * .2 }))],
  [/velo|cycl/, "#7ba428", "#1e2b07", () => [dot(98, 114, 36, "none", { stroke: "#fff", "stroke-width": 6 }), dot(222, 114, 36, "none", { stroke: "#fff", "stroke-width": 6 }), line("M98 114L132 66H196L222 114M132 66L156 114H98M156 114L196 66M196 66L190 48H208M122 54H142", { "stroke-width": 6 })]],
  [/foot|basket|tennis|volley|hand|badminton|escalade/, "#dd8a1f", "#3a1f03", () => [dot(160, 92, 60, "#fff"), line("M100 92H220M160 32V152M118 50Q150 92 118 134M202 50Q170 92 202 134", { stroke: "#d07c14" })]],
  [/yoga|etirement|mobilite|gainage/, "#8a5bc7", "#1f0f36", () => [dot(160, 92, 66, "none", { stroke: "#fff", "stroke-width": 4, opacity: .4 }), dot(160, 48, 13, "#fff"), line("M160 68V106M160 76L112 108M160 76L208 108M100 134Q160 104 220 134", { "stroke-width": 10 })]],
];
const kindOf = name => SPORTS.find(([re]) => re.test(plain(name)));
export const sportColor = name => kindOf(name)?.[1] ?? "#e8792b";
export function sportArt(name) {
  const [, light, deep, draw] = kindOf(name) ?? [0, "#e8792b", "#3a1604", () => s("g", at(160, 90, -18), s("rect", { x: -70, y: -7, width: 140, height: 14, rx: 7, fill: "#f2f2f2" }), [-1, 1].map(k => [s("rect", { x: k * 62 - 11, y: -46, width: 22, height: 92, rx: 8, fill: "#fff" }), s("rect", { x: k * 88 - 9, y: -34, width: 18, height: 68, rx: 7, fill: "#ffd2ad" }), s("rect", { x: k * 105 - 5, y: -7, width: 10, height: 14, rx: 4, fill: "#f2f2f2" })]))];
  return canvas(backdrop(light, deep), dot(270, 20, 90, "#fff", { opacity: .06 }), draw());
}

// --- Espaces de l'accueil ---
export function marketArt() {
  const rnd = random("marche"), names = ["banane", "carotte", "tomate", "epinard", "petit pois", "avocat", "pomme de terre", "fruit rouge"];
  return canvas(backdrop("#3c6b3f", "#0d1c10"), s("g", at(160, 92), toppings(names, rnd, 165, 92, 1.7, 40)));
}
export const taskArt = () => canvas(backdrop("#4a5bd0", "#0d1130"), [44, 84, 124].map((y, i) => [s("rect", { x: 74, y, width: 28, height: 28, rx: 8, fill: i < 2 ? "#fff" : "none", stroke: "#fff", "stroke-width": 4 }), i < 2 && line(`M81 ${y + 14}l5 6 10-11`, { stroke: "#4a5bd0" }), s("rect", { x: 118, y: y + 8, width: [128, 92, 112][i], height: 12, rx: 6, fill: "#fff", opacity: i < 2 ? .45 : .95 })]));
export const nightArt = () => canvas(backdrop("#3b3f7a", "#0a0b1c"), dot(232, 58, 34, "#f5edcf"), dot(218, 50, 30, "#2a2d5c"), [[60, 40], [110, 74], [150, 30], [286, 110], [40, 104], [190, 100]].map(([x, y], i) => dot(x, y, 1.6 + i % 3 * .7, "#fff")), s("path", { d: "M0 180V146Q60 112 120 142T240 134T320 150V180Z", fill: "#06070f" }));
