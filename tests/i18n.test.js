import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const fr = JSON.parse(read("../lang/fr.json"));
const en = JSON.parse(read("../lang/en.json"));

/**
 * Les clés que le code demande à `game.i18n` : celles qu'il cite littéralement,
 * plus les unités du décompte, construites à l'exécution.
 *
 * @returns {Array<string>}
 */
function usedKeys() {
  const sources = ["../src/module.js", "../src/waiting-room.js"].map(read).join("\n");
  const keys = new Set([...sources.matchAll(/"(FQCOSM\.[A-Za-z0-9.]+)"/g)].map((match) => match[1]));
  for (const unit of ["days", "hours", "minutes", "seconds"]) {
    keys.add(`FQCOSM.waitingRoom.units.${unit}`);
  }
  return [...keys];
}

describe("traductions", () => {
  it("trouve bien les clés dans le code", () => {
    expect(usedKeys().length).toBeGreaterThan(5);
  });

  it("traduit en français tout ce que le code demande", () => {
    expect(usedKeys().filter((key) => !(key in fr))).toEqual([]);
  });

  it("traduit en anglais tout ce que le code demande", () => {
    expect(usedKeys().filter((key) => !(key in en))).toEqual([]);
  });

  it("garde les deux langues sur les mêmes clés", () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
  });

  it("ne traîne pas de clé orpheline", () => {
    const used = new Set([...usedKeys(), "FQCOSM.moduleTitle"]);
    expect(Object.keys(fr).filter((key) => !used.has(key))).toEqual([]);
  });

  it("garde les substitutions dans les deux langues", () => {
    for (const [key, token] of [
      ["FQCOSM.waitingRoom.gmNotice", "{when}"],
      ["FQCOSM.waitingRoom.present", "{name}"],
      ["FQCOSM.waitingRoom.absent", "{name}"],
    ]) {
      expect(fr[key], `fr · ${key}`).toContain(token);
      expect(en[key], `en · ${key}`).toContain(token);
    }
  });
});
