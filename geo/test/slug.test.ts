import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify } from "../src/slug.js";

/** Slugs históricos já publicados (`docs/rastreabilidade-jsonld.md`). */
const CASES: Array<[string, string]> = [
  ["Cappuccino de Avelã", "cappuccino-de-avela"],
  ["Flat White Australiano", "flat-white-australiano"],
  ["Cold Brew Artesanal", "cold-brew-artesanal"],
  ["Mocha Chocolate Belga", "mocha-chocolate-belga"],
  ["Irish Coffee Clássico", "irish-coffee-classico"],
  ["Matcha Latte", "matcha-latte"],
  ["Prensa Francesa de Vidro", "prensa-francesa-de-vidro"],
  ["Chaleira Bico de Ganso Inox", "chaleira-bico-de-ganso-inox"],
  ["Moedor Manual de Cerâmica", "moedor-manual-de-ceramica"],
  ["Balança Digital com Timer", "balanca-digital-com-timer"],
  ["Copo Térmico Parede Dupla", "copo-termico-parede-dupla"],
  ["Filtro Hario V60 Vidro", "filtro-hario-v60-vidro"],
  ["Tamper 58mm Madeira Nobre", "tamper-58mm-madeira-nobre"],
  ["Jarra Leiteira Pitcher", "jarra-leiteira-pitcher"],
  ["Aeropress Original", "aeropress-original"],
  ["Kit Filtros de Papel (100un)", "kit-filtros-de-papel-100un"],
  ["Pelúcia Grão de Café Kawaii", "pelucia-grao-de-cafe-kawaii"],
  ["Caneca Capivara Barista", "caneca-capivara-barista"],
  ["Pin de Metal Latte Art", "pin-de-metal-latte-art"],
  ["Ecobag Powered by Coffee", "ecobag-powered-by-coffee"],
  ["Colherzinha Pata de Gato", "colherzinha-pata-de-gato"],
  ["Chaveiro Mini Prensa Francesa", "chaveiro-mini-prensa-francesa"],
  ["Vela Aromática Vanilla Latte", "vela-aromatica-vanilla-latte"],
  ["Adesivos Fofos de Cafeteria", "adesivos-fofos-de-cafeteria"],
  ["Garrafa Térmica Gatinho 300ml", "garrafa-termica-gatinho-300ml"],
];

test("slugify reproduz os slugs históricos publicados", () => {
  for (const [name, expected] of CASES) {
    assert.equal(slugify(name), expected, name);
  }
});

test("slugify normaliza acentos, espaços e extremos", () => {
  assert.equal(
    slugify("  Garrafa Térmica Gatinho 300ml "),
    "garrafa-termica-gatinho-300ml"
  );
  assert.equal(slugify("Kit Filtros de Papel (100un)"), "kit-filtros-de-papel-100un");
  assert.equal(slugify("A/B_C & Cia."), "a-b-c-cia");
  assert.equal(slugify(""), "");
});
