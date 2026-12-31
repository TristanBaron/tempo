// Filet de sécurité : repère le gluten et le lactose dans les noms d'ingrédients, même si l'étiquette du plat les oublie.
// Dans le doute, le produit est signalé : « pain au maïs » contient souvent du blé, « pain de sarrasin » non.
export const plain = text => text.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// « pâté » et « pâte » ne diffèrent que par l'accent, que plain retire.
export const splitPate = name => name.normalize("NFC").replace(/p[âa]té(s?)(?!\p{L})/giu, "terrine$1");

// --- Listes à compléter : les mots s'écrivent au singulier, avec leurs accents ; le pluriel en s ou en x est compris. ---

// Gluten. L'avoine n'est sûre que certifiée, donc écrite « sans gluten ».
const CEREALS = "avoine, blé, ebly, froment, orge, seigle, épeautre, engrain, kamut, farro, freekeh, pilpil, bulgur, boulghour, malt, malté, maltée, seitan, gluten, levain, bière, farine";
// Pâtes, semoules et pains existent aussi avec une céréale sûre : « nouilles de riz », « pain de sarrasin ».
const PASTA = `pâte, nouille, vermicelle, spaghetti, tagliatelle, linguine, fettuccine, macaroni, coquillette, penne, fusilli, farfalle, rigatoni, cannelloni, tortellini, tortelloni, lasagne,
  bucatini, capellini, casarecce, cavatappi, cavatelli, cheveu d'ange, conchiglie, conchiglioni, crozet, ditalini, fregola, gemelli, knepfle, linguini, mafalda, orecchiette, orzo, paccheri,
  pappardelle, risoni, rotini, soba, spaetzle, spaghettoni, spätzle, strozzapreti, torsade, trofie, ziti`;
const SEMOLINA = "semoule, couscous, boulgour, taboulé, gnocchi, raviole, ravioli, ramen, somen, udon";
const BREAD = `pain, baguette, brioche, bun, bagel, bao, pita, naan, nan, chapati, focaccia, fougasse, ciabatta, tortilla, wrap, fajita, taco, burrito, pizza, tartine, toast, blini, biscotte, cracotte, triscotte, krisproll,
  cracker, gressin, grissini, croûton, chapelure, panure, panko, crêpe, pancake, gaufre, muffin, cake, cookie, biscuit, gâteau, céréale, granola, muesli, porridge`;
const PASTRY = `baba au rhum, beignet, boudoir, bretzel, brick, brownie, bûche de Noël, canelé, cannelé, chausson, chouquette, churro, crème pâtissière, croissant, crumble, cupcake, donut, éclair, feuilleté, filo,
  financier, flan pâtissier, fondant au chocolat, galette bretonne, galette des rois, gaufrette, génoise, madeleine, mille feuille, millefeuille, moelleux au chocolat, oreo, palet breton, panettone,
  petit beurre, pretzel, profiterole, quatre quart, sablé, scone, spéculoos, strudel, tarte, tartelette, viennoiserie`;
const BREAKFAST = "céréalier, céréalière, chocapic, corn flake, cornflake, pétale de maïs, special k, weetabix";
const WHEAT_DISHES = `accra, acra, bâtonnet de poisson, bouchée à la reine, boulette, burger, cheeseburger, cordon bleu, croquette, dim sum, dumpling, empanada, en croûte, escalope milanaise, escalope viennoise, falafel,
  flammekueche, friand, gyoza, hamburger, hot dog, kebab, meunière, nem, nugget, pané, panée, panini, pastilla, pissaladière, pomme dauphine, quenelle, samosa, samoussa, sandwich, surimi, tarama, tempura, tourte,
  vol au vent, wonton, escalope végétale, galette végétale, haché végétal, saucisse végétale, steak végétal, steak de soja`;
const WHEAT_SAUCES = `sauce soja, sauce au soja, sauce de soja, soy sauce, soya sauce, shoyu, shoyou, sho yu, teriyaki, yakitori, yakisoba, hoisin, ponzu, bulgogi, sukiyaki, katsu, tonkatsu, kecap, gochujang, sauce wok,
  sauce huître, sauce d'huître, sauce aux huîtres, worcester, worcestershire, gravy, maggi, kub, bouillon, fumet, demi glace,
  fond blanc, fond brun, fond de bœuf, fond de gibier, fond de légume, fond de poisson, fond de veau, fond de viande, fond de volaille`;
// Farine et produit laitier à la fois : le gluten passe avant, le lactose reste signalé dans la version sans gluten.
const BOTH = "béchamel, cheesecake, clafoutis, croque madame, croque monsieur, croziflette, far breton, gougère, mornay, moussaka, quiche, tiramisu";

// Lactose.
const MILK = `lait, laitage, laitier, laitière, lacté, lactée, lactose, lactosérum, babeurre, vache, brebis, crème, chantilly, beurre, ghee, yaourt, yogourt, yogurt, yoghourt, skyr, faisselle, petit suisse, kéfir, lassi, ayran,
  labneh, quark, raïta, tzatziki, glace, milkshake, milk shake, cappuccino, latte, whey, caséine, protéine en poudre, poudre de protéine, barre protéinée, actimel, activia, danette, yop`;
const FRENCH_CHEESES = `fromage, fromager, fromagère, abondance, beaufort, brie, brillat savarin, brocciu, brousse, cabécou, camembert, cancoillotte, cantal, carré de l'est, chabichou, chaource, chèvre, comté,
  coulommiers, crottin, emmental, emmenthal, époisse, fourme, gruyère, laguiole, langres, livarot, maroilles, mimolette, mont d'or, morbier, munster, neufchâtel, ossau iraty, pélardon, picodon,
  pont l'évêque, raclette, reblochon, rocamadour, roquefort, saint félicien, saint marcellin, saint nectaire, saint paulin, sainte maure, salers, selles sur cher, tome, tomme, vacherin, valençay`;
const OTHER_CHEESES = `appenzell, appenzeller, asiago, bocconcini, burrata, cheddar, cheese, cottage, edam, feta, fior di latte, fontina, gorgonzola, gouda, grana padano, halloumi, havarti, maasdam, manchego, mascarpone,
  mozza, mozzarella, paneer, parmesan, parmigiano, pecorino, provolone, ricotta, scamorza, stilton, stracciatella, taleggio, tête de moine`;
const CHEESE_BRANDS = `apéricube, babybel, boursin, cantadou, caprice des dieux, carré frais, chaumes, chavroux, etorki, kiri, leerdammer, philadelphia, port salut, saint agur, saint môret, tartare ail, vache qui rit`;
const SWEETS = "chocolat blanc, dulce de leche, flan, gâteau de riz, île flottante, lemon curd, mousse au chocolat, nutella, panna cotta, pâte à tartiner";
const MILK_DISHES = "aligot, béarnaise, boudin blanc, carbonara, fondue savoyarde, gratin, hollandaise, parmentier, pesto, sauce au poivre, sauce poivre, sauce blanche, sauce caesar, sauce césar, tartiflette, truffade";

// Plantes sûres : elles lèvent le doute après « de ».
const GRAINS = "riz, sarrasin, maïs, polenta, pois chiche, pois cassé, lentille, légumineuse, haricot mungo, châtaigne, manioc, tapioca, quinoa, millet, teff, sorgho, fonio, amarante, konjac, shirataki, soja, souchet, lupin";
const NUTS = "amande, arachide, cacahouète, cacahuète, cajou, chanvre, chia, coco, lin, macadamia, noisette, noix, pécan, pistache, sésame, tournesol";
const VEGETABLES = "betterave, brocoli, butternut, carotte, céleri, chou fleur, concombre, courge, courgette, fève, haricot, navet, panais, patate douce, petit pois, pois, potimarron, potiron, radis, rutabaga";
const OTHER_FLOURS = "banane, caroube, igname, plantain, pomme de terre, raisin";
const PASTES = "abricot, ail, anchois, cacao, campagne, citron, coing, crevette, curry, datte, figue, foie, fruit, gingembre, harissa, miso, olive, piment, poivron, tamarin, tandoori, tomate, truffe, vanille, volaille, wasabi";
const PLANT_MILKS = "avoine, cacao, cassis, châtaigne, épeautre, graine de courge, graine de tournesol, karité, lupin, maïs, marron, millet, orge, pois, quinoa, riz, sarrasin, soja, souchet, tartre";
// Seuls mots acceptés entre le produit et « de » : un mot inconnu laisse le doute.
const ADJECTIVES = `asiatique, bio, blanc, blanche, brassé, complet, complète, concentré, craquant, craquante, croustillant, croustillante, cuisine, dessert, entier, entière, épais, épaisse, fin, fine, fluide, fouetté, fouettée,
  frais, fraîche, glacé, glacée, grec, gros, grosse, large, léger, légère, liquide, moyen, moyenne, nature, plat, plate, râpé, râpée, rigate, sec, sèche, soba, soufflé, soufflée, sucré, sucrée, vanille`;

// Mots à risque pris dans un autre sens.
const NOT_GLUTEN = `ail semoule, sucre semoule, en semoule, en brick, bo bun, arbre à pain, fruit à pain, pain de sucre, pain des fleurs, de sable, des sables, courge spaghetti, pâte à sucre, pâte à tartiner, sauce soja tamari,
  chips tortilla, tortilla chips, tortilla de pomme de terre, tortilla espagnole`;
const NOT_LACTOSE = `agneau de lait, cochon de lait, porcelet de lait, veau de lait, bœuf salers, bœuf de salers, viande salers, viande de salers, fromage de tête, corne d'abondance, franche comté,
  haricot beurre, laitue beurre, poire beurré, beurre amande, beurre arachide, beurre cacahouète, beurre cacahuète, beurre cajou,
  crème amande, crème avoine, crème balsamique, crème de balsamique, crème coco, crème marron, crème riz, kéfir d'eau, kéfir de fruit,
  café glacé, fruit glacé, marron glacé, thé glacé, sucre glace, glace à l'eau, glace pilée, glace royale,
  charcuterie à raclette, charcuterie pour raclette, pomme de terre à raclette, pomme de terre pour raclette, pomme de terre pour gratin`;
// « Légumes pour couscous », « sauce pizza » : le plat dit à quoi sert le produit, pas ce qu'il contient.
const HELPERS = "assaisonnement, coulis, épice, feuille de riz, fromage, fruit, galette de riz, garniture, herbe, huile, légume, levure, merguez, mozzarella, pois chiche, sauce, saucisse, steak, sucre, vermicelle de riz";
const USES = "bo bun, burger, burrito, couscous, crêpe, fajita, gâteau, gaufre, hot dog, kebab, nem, pain, pâte, pizza, taco, tarte";

// --- Règles ---

// Écriture commune aux listes et aux noms.
const SPELLING = [
  [/\b(?!sans\b|salers\b)([a-z]{3,})[sx]\b/g, "$1"], // au singulier, sauf « salers » qui n'est pas « saler »

  [/\bble noir\b/g, "sarrasin"],
  [/\bsoya\b(?! sauce)/g, "soja"],
  [/\bst(e?)\b/g, "saint$1"],
  [/\bd\b/g, "de"],
  [/(^|\b(?:au|de) )bleu\b/, "$1fromage"], // un fromage en tête de nom ou après « au » ou « de », sinon une couleur
  [/\b((?:chocolat|riz) (?:au )?)lait\b(?! de\b)/, "$1laitage"], // « chocolat au lait noisettes » est au lait de vache, « lait noisettes » non
];
// Les simples traces sont acceptées : « chocolat noir (traces de lait) » est sûr. « Pâtes/riz » se lit « pâtes et riz ».
const clean = name => SPELLING.reduce((text, [from, to]) => text.replace(from, to), plain(splitPate(name.replace(/\b(?:peut\s+contenir|traces?)\b[^)]*/gi, "").replace(/[,;+/&](?!\d)/g, " et "))));
const any = (...lists) => `(?:${lists.join().split(",").map(clean).join("|")})`;
const rule = text => new RegExp(`\\b(?:${text})\\b`, "g");

// Des répétitions bornées : un nom interminable reste rapide à lire.
const ADJ = `(?: ${any(ADJECTIVES)}){0,4}`;
// « de » dit de quoi c'est fait, « aux » ce qu'on y ajoute : « spaghettis de courgette » est sûr, « pâtes aux courgettes » non.
const MADE = `${ADJ}(?: a base de| de| 100| pur)(?: farine de)?`;
const STRANDS = any("spaghetti, tagliatelle, nouille, linguine, vermicelle");
const DAIRY = [MILK, FRENCH_CHEESES, OTHER_CHEESES, CHEESE_BRANDS], MILKY = any(...DAIRY, SWEETS, MILK_DISHES, BOTH);
const PLANT = any(PLANT_MILKS, NUTS), VEGAN = any("végétal, végétale, végétaux, vegan, végane");

const GLUTEN = {
  free: /\bsans (?:\w+ (?:et|ni) )?gluten\b/,
  risk: new RegExp(`\\b${any(CEREALS, PASTA, SEMOLINA, BREAD, PASTRY, BREAKFAST, WHEAT_DISHES, WHEAT_SAUCES, BOTH)}\\b`),
  safe: [
    // « Pâtes lentilles » suffit, mais « pain sarrasin » contient aussi du blé : il faut « pain de sarrasin ».
    `(?:${any(PASTA)}(?:${MADE})?|${any(SEMOLINA, BREAD)}${MADE}) ${any(GRAINS)}`,
    `farine(?:${MADE})?(?: (?:graine|pepin) de)? ${any(GRAINS, NUTS, VEGETABLES, OTHER_FLOURS)}`,
    `(?:${any("pâte, couscous, semoule, taboulé")}|${STRANDS})${MADE} ${any(VEGETABLES)}|${STRANDS} de legume|${any(VEGETABLES)} en ${STRANDS}`,
    `pate de ${any(PASTES, NUTS)}`,
    any(NOT_GLUTEN),
  ].map(rule),
};
const LACTOSE = {
  free: /\bsans (?:\w+ (?:et|ni) )?(?:lactose|lait(?! de vache)|fromage|produit laitier)\b|\bdelactose/,
  risk: new RegExp(`\\b${MILKY}\\b`),
  safe: [
    `lait(?:${ADJ}(?: a base)? de)? ${PLANT}`,
    // Le lait végétal est devenu « plante » : « yaourt au lait de coco » est sûr, « yaourt au beurre de cacahuète » non.
    `${any(...DAIRY)}${ADJ}(?:(?: a base)? de ${PLANT}| (?:au|a la|a base de) plante)`,
    `${any("alternative, spécialité, substitut")} ${VEGAN} (?:a la|a l|au|de|type) ${MILKY}`,
    `${MILKY}${ADJ}(?: au| a la| a base de)? soja`,
    `${MILKY}(?: (?!(?:et|ou|huile)\\b)[a-z0-9]+){0,3} ${VEGAN}`,
    any(NOT_LACTOSE),
  ].map(rule),
};
const USE = new RegExp(`\\b(${any(HELPERS)}(?: (?!(?:a|au|aux|avec|de|et|ou)\\b)[a-z0-9]+){0,2})(?: pour| a)? ${any(USES)}\\b`, "g");

// Les produits sûrs sont retirés du nom, puis ce qui reste est examiné : « crème fraîche et lait de coco » reste signalé.
const has = (name, { free, risk, safe }) => !free.test(name) && risk.test(safe.reduce((text, re) => text.replace(re, "plante"), name));

export function detect(names) {
  const list = names.map(name => clean(name).replace(USE, "$1"));
  return list.some(name => has(name, GLUTEN)) ? "gluten" : list.some(name => has(name, LACTOSE)) ? "lactose" : "aucune";
}
