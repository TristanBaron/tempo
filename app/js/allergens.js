// Filet de sécurité : repère le gluten et le lactose dans les noms d'ingrédients, même si l'étiquette du plat les oublie.
// Dans le doute, le produit est signalé : « pain au maïs » contient souvent du blé, « pain de sarrasin » non.
export const plain = text => text.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// « pâté » et « pâte » ne diffèrent que par l'accent, que plain retire.
export const splitPate = name => name.normalize("NFC").replace(/p[âa]té(s?)(?!\p{L})/giu, "terrine$1");
const words = (list, flags) => new RegExp(`\\b(${list})\\b`, flags);

const PASTA = "pates?|spaghettis?|macaronis?|tagliatelles?|penne|fusillis?|farfalles?|coquillettes?|linguines?|fettuccines?|rigatonis?|cannellonis?|tortellinis?|nouilles?|vermicelles?|lasagnes?|sobas?|farines?";
const BAKED = "semoules?|couscous|boulgour|gnocchis?|ravioles?|raviolis?|pains?|buns?|bagels?|pitas?|naans?|pizzas?|focaccias?|ciabattas?|baguettes?|brioches?|biscuits?|biscottes?|crackers?|croutons?|chapelures?|tortillas?|wraps?|crepes?|gaufres?|cookies?|gateaux?|beignets?|cereales?|cornflakes|pancakes?|muffins?|galettes?";
const GLUTEN = words(`${PASTA}|${BAKED.replace("|galettes?", "")}|ble|orge|seigle|epeautre|kamut|seitan|malt|ramens?|udons?|filo|bricks?|croissants?|bretzels?|speculoos|nuggets|quenelles?|surimis?|panee?s?|en croute|sauce soja|(flocons?|son) d avoine|muesli|granola|bieres?`);
const GRAINS = "riz|sarrasin|mais|polenta|pois chiches?|pois casses|lentilles?|chataignes?|manioc|tapioca|quinoa|millet|teff|sorgho|konjac|patates? douces?|haricots? mungo|coco|amandes?|noisettes?|soja|souchet|lupin";
const NO_GLUTEN = [
  words(`(${PASTA})( complete?s?| fraiches?)?( de| d)?( farine de)? (${GRAINS})`, "g"),
  words(`(${BAKED})( complete?s?| souffle?e?s?)? (de|d)( farine de)? (${GRAINS})`, "g"),
  words("pates? (de|d) (curry|miso|sesame|dattes?|fruits?|tomates?|piments?|arachides?|cacahuetes?|pistaches?|cacao|haricots?|gingembre|ail|crevettes?|tamarin|vanille|olives?|coings?|anchois|campagne|foie|volaille)|pates? a tartiner|sauce pizza", "g"),
];

const MILK = "laits?|cremes?|beurres?|yaourts?|yogourts?|skyr|fromages?|fetas?|mozzarella|ricotta|glaces?|chantilly|bechamel|kefir|pesto|tzatziki";
const LACTOSE = words(`${MILK}|petits? suisses?|mascarpone|burrata|parmesan|emmental|gruyere|comte|cheddar|camembert|brie|chevre|raclette|reblochon|gouda|edam|roquefort|gorgonzola|cantal|munster|halloumi|provolone|pecorino|grana padano|manchego|tomme|morbier|maroilles|beaufort|fourme|boursin|cottage|cancoillotte|panna cotta|faisselle|chocolat blanc|babeurre|whey|lactoserum|ghee`);
const PLANTS = "soja|(noix de )?coco|amandes?|avoine|riz|noisettes?|(noix de )?cajou|cacahuetes?|arachides?|sesame|marrons?|chataignes?|pistaches?|pois|chanvre|cacao|karite|mais|cassis|tartre";
const NO_LACTOSE = [
  words(`(${MILK}) (de|d) (${PLANTS})`, "g"),
  words("laits? (soja|coco|amandes?|avoine|riz|noisettes?)|cremes? (soja|coco|amandes?|avoine|riz|marrons?|balsamique)|beurres? (cacahuetes?|arachides?|amandes?|cajou)", "g"),
  words(`(${MILK})( nature| vanille)?( au| a la| a base de)? (soja|plante)`, "g"), // « yaourt au lait de coco » est devenu « yaourt au plante »
  words(`(${MILK})( (?!et )[a-z]+){0,2} (vegeta(l|le|ux|les)|vegan)`, "g"),
  words("haricots? beurre|(sucre|the|cafe|marrons?|fruits?|cerises?) glaces?|kefir (d eau|de fruits?)", "g"),
];

// Les produits sûrs sont retirés du nom, puis ce qui reste est examiné : « crème fraîche et lait de coco » reste signalé.
const left = (name, safe) => safe.reduce((text, re) => text.replace(re, "plante"), name);

export function detect(names) {
  // Le blé noir est du sarrasin.
  const list = names.map(n => plain(splitPate(n)).replace(/\bble noir\b/g, "sarrasin"));
  if (list.some(n => !/\bsans gluten\b/.test(n) && GLUTEN.test(left(n, NO_GLUTEN)))) return "gluten";
  return list.some(n => !/\bsans (lactose|lait)\b/.test(n) && LACTOSE.test(left(n, NO_LACTOSE))) ? "lactose" : "aucune";
}
