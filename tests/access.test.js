import { afterEach, describe, expect, it } from "vitest";
import { SETTINGS } from "../src/constants.js";
import { WaitingRoom } from "../src/waiting-room.js";
import { inMinutes, installFoundry, teardownFoundry } from "./fixtures/foundry.js";

/** Installe un monde, enregistre les réglages et pose le voile. */
function veilWith(options) {
  const world = installFoundry({ nextSession: inMinutes(45), ...options });
  WaitingRoom.registerSettings();
  WaitingRoom.show();
  return world;
}

const buttons = () =>
  [...document.querySelectorAll(".fq-wr-action")].map((b) => b.textContent);

afterEach(() => {
  WaitingRoom.close({ animate: false });
  teardownFoundry();
});

describe("réglage de la barre d'accès", () => {
  it("est proposé et actif par défaut", () => {
    const world = veilWith({});
    const setting = world.settingOf(SETTINGS.waitingRoomAccess);
    expect(setting.default).toBe(true);
    expect(setting.config).toBe(true);
    expect(setting.scope).toBe("world");
  });

  it("éteint, ne laisse aucun bouton", async () => {
    veilWith({ character: "Pakhur", journals: [true] });
    expect(buttons()).toHaveLength(2);

    await game.settings.set("fq-cosmetic-features", SETTINGS.waitingRoomAccess, false);
    expect(buttons()).toEqual([]);
  });

  it("rallumé en pleine attente, remet les boutons", async () => {
    veilWith({ character: "Pakhur", journals: [true] });
    await game.settings.set("fq-cosmetic-features", SETTINGS.waitingRoomAccess, false);
    await game.settings.set("fq-cosmetic-features", SETTINGS.waitingRoomAccess, true);
    expect(buttons()).toHaveLength(2);
  });
});

describe("la fiche de personnage", () => {
  it("s'ouvre depuis le voile", () => {
    const world = veilWith({ character: "Pakhur", journals: [] });
    expect(buttons()).toEqual(["FQCOSM.waitingRoom.openSheet"]);

    document.querySelector(".fq-wr-action").click();
    expect(world.opened).toEqual([{ sheet: "Pakhur", options: { force: true } }]);
  });

  it("n'est pas proposée à qui n'a pas de personnage assigné", () => {
    veilWith({ character: null, journals: [] });
    expect(buttons()).toEqual([]);
  });
});

describe("le journal", () => {
  it("s'ouvre en fenêtre flottante, par-dessus le voile", () => {
    const world = veilWith({ character: null, journals: [true, false] });
    expect(buttons()).toEqual(["FQCOSM.waitingRoom.openJournal"]);

    document.querySelector(".fq-wr-action").click();
    expect(world.opened).toEqual([{ journal: true }]);
  });

  it("n'est pas proposé quand rien n'est visible pour ce joueur", () => {
    veilWith({ character: null, journals: [false, false] });
    expect(buttons()).toEqual([]);
  });

  it("n'est pas proposé sur un monde sans journal", () => {
    veilWith({ character: null, journals: [] });
    expect(buttons()).toEqual([]);
  });
});

describe("le clavier pendant la consultation", () => {
  it("laisse vivre ce qui part d'une fenêtre ouverte", () => {
    veilWith({ character: "Pakhur", journals: [true] });

    const seen = [];
    document.addEventListener("keydown", () => seen.push("foundry"));

    // Depuis le voile : retenu, pour ne pas déclencher les raccourcis de Foundry.
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true }));
    expect(seen).toEqual([]);

    // Depuis une fenêtre : la frappe lui appartient, par exemple une recherche
    // dans le répertoire des journaux.
    const sheet = document.createElement("div");
    sheet.className = "application";
    const field = document.createElement("input");
    sheet.append(field);
    document.body.append(sheet);

    field.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true }));
    expect(seen).toEqual(["foundry"]);
  });
});
