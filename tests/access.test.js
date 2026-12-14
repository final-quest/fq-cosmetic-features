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

const buttons = () => [...document.querySelectorAll(".fq-wr-action")].map((b) => b.textContent);
const panel = () => document.querySelector(".fq-wr-notes");
const groupTitles = () =>
  [...document.querySelectorAll(".fq-wr-notes-title")].map((h) => h.textContent);
const noteNames = () =>
  [...document.querySelectorAll(".fq-wr-note")].map((b) => b.textContent);

/** Déplie le panneau des notes en cliquant son bouton. */
async function openNotes() {
  const button = [...document.querySelectorAll(".fq-wr-action")]
    .find((b) => b.textContent === "FQCOSM.waitingRoom.openNotes");
  button.click();
  // Les index des compendiums sont lus de façon asynchrone.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return button;
}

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
    const world = veilWith({ character: "Pakhur" });
    expect(buttons()).toEqual(["FQCOSM.waitingRoom.openSheet"]);

    document.querySelector(".fq-wr-action").click();
    expect(world.opened).toEqual([{ sheet: "Pakhur", options: { force: true } }]);
  });

  it("n'est pas proposée à qui n'a pas de personnage assigné", () => {
    veilWith({ character: null });
    expect(buttons()).toEqual([]);
  });
});

describe("le bouton Notes", () => {
  it("apparaît pour une entrée du monde visible", () => {
    veilWith({ journals: [true] });
    expect(buttons()).toEqual(["FQCOSM.waitingRoom.openNotes"]);
  });

  it("apparaît pour un compendium, même sans entrée dans le monde", () => {
    veilWith({ journals: [], packs: [{ title: "Le monde de Eizh", entries: ["Ras Shamra"] }] });
    expect(buttons()).toEqual(["FQCOSM.waitingRoom.openNotes"]);
  });

  it("n'apparaît pas quand rien n'est lisible", () => {
    veilWith({ journals: [false], packs: [] });
    expect(buttons()).toEqual([]);
  });

  it("ignore les compendiums fermés à ce joueur", () => {
    veilWith({ journals: [], packs: [{ title: "Doc GM", visible: false, entries: ["Secrets"] }] });
    expect(buttons()).toEqual([]);
  });

  it("ignore les compendiums d'un autre type", () => {
    veilWith({ journals: [], packs: [{ title: "Objets", documentName: "Item", entries: ["Épée"] }] });
    expect(buttons()).toEqual([]);
  });
});

describe("le panneau des notes", () => {
  it("reste replié tant qu'on ne l'ouvre pas", () => {
    veilWith({ journals: [true] });
    expect(panel().hidden).toBe(true);
  });

  it("réunit le monde et les compendiums, chacun sous son titre", async () => {
    veilWith({
      journals: [{ name: "Carnet d'Eizh", visible: true }, { name: "Notes MJ", visible: false }],
      packs: [
        { title: "Le monde de Eizh", entries: ["Ras Shamra", "Île Oko"] },
        { title: "Doc GM", visible: false, entries: ["Secrets"] },
      ],
    });

    await openNotes();
    expect(panel().hidden).toBe(false);
    expect(groupTitles()).toEqual(["FQCOSM.waitingRoom.notesWorld", "Le monde de Eizh"]);
    // Les entrées non visibles et les compendiums fermés restent dehors.
    expect(noteNames()).toEqual(["Carnet d'Eizh", "Île Oko", "Ras Shamra"]);
  });

  it("se replie au second clic", async () => {
    veilWith({ journals: [true] });
    const button = await openNotes();
    expect(panel().hidden).toBe(false);

    button.click();
    expect(panel().hidden).toBe(true);
  });

  it("ouvre la fiche d'une entrée du monde", async () => {
    const world = veilWith({ journals: [{ name: "Carnet d'Eizh", visible: true }] });
    await openNotes();

    document.querySelector(".fq-wr-note").click();
    expect(world.opened).toEqual([{ journal: "Carnet d'Eizh", options: { force: true } }]);
  });

  it("charge puis ouvre une entrée de compendium", async () => {
    const world = veilWith({ packs: [{ title: "Le monde de Eizh", entries: ["Ras Shamra"] }] });
    await openNotes();

    document.querySelector(".fq-wr-note").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(world.opened).toEqual([
      { pack: "Le monde de Eizh", id: "p0e0", options: { force: true } },
    ]);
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
    // dans une fiche ouverte depuis le voile.
    const sheet = document.createElement("div");
    sheet.className = "application";
    const field = document.createElement("input");
    sheet.append(field);
    document.body.append(sheet);

    field.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true }));
    expect(seen).toEqual(["foundry"]);
  });
});
