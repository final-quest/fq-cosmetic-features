import { afterEach, describe, expect, it } from "vitest";
import { MODULE_ID, SETTINGS } from "../src/constants.js";
import { WaitingRoom } from "../src/waiting-room.js";
import { inMinutes, installFoundry, teardownFoundry } from "./fixtures/foundry.js";

/** Installe un monde, enregistre les réglages, retient les compendiums voulus, pose le voile. */
async function veilWith(options = {}) {
  const world = installFoundry({ nextSession: inMinutes(45), ...options });
  WaitingRoom.registerSettings();
  WaitingRoom.registerWorldSettings();

  const chosen = (options.packs ?? []).filter((p) => p.chosen).map((p) => p.collection);
  if (chosen.length) await game.settings.set(MODULE_ID, SETTINGS.notesPacks, chosen);

  WaitingRoom.show();
  return world;
}

const buttons = () => [...document.querySelectorAll(".fq-wr-action")].map((b) => b.textContent);
const panel = () => document.querySelector(".fq-wr-notes");
const groupTitles = () =>
  [...document.querySelectorAll(".fq-wr-notes-title")].map((h) => h.textContent);
const noteNames = () =>
  [...document.querySelectorAll(".fq-wr-note")].map((b) => b.textContent);
const folderNames = () =>
  [...document.querySelectorAll(".fq-wr-folder-name")].map((s) => s.textContent);

/** L'arborescence du panneau, à plat : « Titre / Dossier / Sous-dossier / Note ». */
function notePaths() {
  const child = (element, tag) => [...element.children].find((c) => c.tagName === tag);

  const walk = (list, prefix) =>
    [...list.children].flatMap((item) => {
      const box = child(item, "DETAILS");
      if (!box) return [[...prefix, item.firstElementChild.textContent].join(" / ")];
      return walk(child(box, "UL"), [...prefix, child(box, "SUMMARY").textContent]);
    });

  return [...document.querySelectorAll(".fq-wr-notes-group")].flatMap((group) =>
    walk(child(group, "UL"), [child(group, "H3").textContent]));
}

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
  it("est proposé et actif par défaut", async () => {
    const world = await veilWith();
    const setting = world.settingOf(SETTINGS.waitingRoomAccess);
    expect(setting.default).toBe(true);
    expect(setting.config).toBe(true);
    expect(setting.scope).toBe("world");
  });

  it("éteint, ne laisse aucun bouton", async () => {
    await veilWith({ character: "Pakhur", journals: [true] });
    expect(buttons()).toHaveLength(2);

    await game.settings.set(MODULE_ID, SETTINGS.waitingRoomAccess, false);
    expect(buttons()).toEqual([]);
  });

  it("rallumé en pleine attente, remet les boutons", async () => {
    await veilWith({ character: "Pakhur", journals: [true] });
    await game.settings.set(MODULE_ID, SETTINGS.waitingRoomAccess, false);
    await game.settings.set(MODULE_ID, SETTINGS.waitingRoomAccess, true);
    expect(buttons()).toHaveLength(2);
  });
});

describe("la fiche de personnage", () => {
  it("s'ouvre depuis le voile", async () => {
    const world = await veilWith({ character: "Pakhur" });
    expect(buttons()).toEqual(["FQCOSM.waitingRoom.openSheet"]);

    document.querySelector(".fq-wr-action").click();
    expect(world.opened).toEqual([{ sheet: "Pakhur", options: { force: true } }]);
  });

  it("n'est pas proposée à qui n'a pas de personnage assigné", async () => {
    await veilWith({ character: null });
    expect(buttons()).toEqual([]);
  });
});

describe("la liste des compendiums", () => {
  it("est un choix multiple, vide au départ, offrant les compendiums de journaux", () => {
    const world = installFoundry({
      packs: [
        { title: "Le monde de Eizh", collection: "eizh.monde" },
        { title: "Doc GM", collection: "eizh.docgm", visible: false },
        { title: "Objets", collection: "eizh.objets", documentName: "Item" },
      ],
    });
    WaitingRoom.registerWorldSettings();

    const setting = world.settingOf(SETTINGS.notesPacks);
    expect(setting.default).toEqual([]);
    expect(setting.config).toBe(true);
    expect(setting.scope).toBe("world");
    // Le MJ choisit parmi tous ses compendiums de journaux, y compris ceux
    // qu'il garde fermés aux joueurs ; les autres documents n'y sont pas.
    expect(setting.type.element.choices).toEqual({
      "eizh.monde": "Le monde de Eizh",
      "eizh.docgm": "Doc GM",
    });
  });
});

describe("le bouton Notes", () => {
  it("apparaît pour une entrée du monde visible", async () => {
    await veilWith({ journals: [true] });
    expect(buttons()).toEqual(["FQCOSM.waitingRoom.openNotes"]);
  });

  it("n'apparaît pas pour un compendium que le MJ n'a pas retenu", async () => {
    await veilWith({ packs: [{ title: "Le monde de Eizh", collection: "eizh.monde" }] });
    expect(buttons()).toEqual([]);
  });

  it("apparaît pour un compendium retenu, même sans entrée dans le monde", async () => {
    await veilWith({
      packs: [{ title: "Le monde de Eizh", collection: "eizh.monde", chosen: true }],
    });
    expect(buttons()).toEqual(["FQCOSM.waitingRoom.openNotes"]);
  });

  it("n'apparaît pas quand rien n'est lisible", async () => {
    await veilWith({ journals: [false], packs: [] });
    expect(buttons()).toEqual([]);
  });

  it("tient les permissions pour un compendium retenu mais fermé à ce joueur", async () => {
    await veilWith({
      packs: [{ title: "Doc GM", collection: "eizh.docgm", visible: false, chosen: true }],
    });
    expect(buttons()).toEqual([]);
  });
});

describe("les entrées techniques du monde", () => {
  it("ne compte pas une entrée sans page, telle qu'un module en pose", async () => {
    // Sequencer crée « sequencerDatabase » dans le monde, ouverte à tous, pour
    // y ranger sa base d'effets : rien à lire, donc rien à montrer.
    await veilWith({ journals: [{ name: "sequencerDatabase", visible: true, pages: 0 }] });
    expect(buttons()).toEqual([]);
  });

  it("ne compte pas une entrée dont les pages sont fermées à ce joueur", async () => {
    await veilWith({ journals: [{ name: "Secrets", visible: true, pagesVisible: false }] });
    expect(buttons()).toEqual([]);
  });

  it("laisse passer les entrées qui ont bien une page à lire", async () => {
    await veilWith({
      journals: [
        { name: "sequencerDatabase", visible: true, pages: 0 },
        { name: "Carnet d'Eizh", visible: true },
      ],
    });

    await openNotes();
    expect(noteNames()).toEqual(["Carnet d'Eizh"]);
  });
});

describe("le panneau des notes", () => {
  it("reste replié tant qu'on ne l'ouvre pas", async () => {
    await veilWith({ journals: [true] });
    expect(panel().hidden).toBe(true);
  });

  it("réunit le monde et les compendiums retenus, chacun sous son titre", async () => {
    await veilWith({
      journals: [{ name: "Carnet d'Eizh", visible: true }, { name: "Notes MJ", visible: false }],
      packs: [
        { title: "Le monde de Eizh", collection: "eizh.monde", chosen: true, entries: ["Ras Shamra", "Île Oko"] },
        { title: "Bestiaire", collection: "eizh.bestiaire", entries: ["Môt"] },
      ],
    });

    await openNotes();
    expect(panel().hidden).toBe(false);
    // Le bestiaire n'a pas été retenu, et l'entrée invisible reste dehors.
    expect(groupTitles()).toEqual(["FQCOSM.waitingRoom.notesWorld", "Le monde de Eizh"]);
    expect(noteNames()).toEqual(["Carnet d'Eizh", "Île Oko", "Ras Shamra"]);
  });

  it("se replie au second clic", async () => {
    await veilWith({ journals: [true] });
    const button = await openNotes();
    expect(panel().hidden).toBe(false);

    button.click();
    expect(panel().hidden).toBe(true);
  });

  it("se replie quand le MJ change sa liste, pour se rouvrir à jour", async () => {
    await veilWith({
      journals: [true],
      packs: [{ title: "Le monde de Eizh", collection: "eizh.monde", entries: ["Ras Shamra"] }],
    });
    await openNotes();
    expect(groupTitles()).toEqual(["FQCOSM.waitingRoom.notesWorld"]);

    await game.settings.set(MODULE_ID, SETTINGS.notesPacks, ["eizh.monde"]);
    expect(panel().hidden).toBe(true);

    await openNotes();
    expect(groupTitles()).toEqual(["FQCOSM.waitingRoom.notesWorld", "Le monde de Eizh"]);
  });

  it("ouvre la fiche d'une entrée du monde", async () => {
    const world = await veilWith({ journals: [{ name: "Carnet d'Eizh", visible: true }] });
    await openNotes();

    document.querySelector(".fq-wr-note").click();
    expect(world.opened).toEqual([{ journal: "Carnet d'Eizh", options: { force: true } }]);
  });

  it("charge puis ouvre une entrée de compendium", async () => {
    const world = await veilWith({
      packs: [{ title: "Le monde de Eizh", collection: "eizh.monde", chosen: true, entries: ["Ras Shamra"] }],
    });
    await openNotes();

    document.querySelector(".fq-wr-note").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(world.opened).toEqual([
      { pack: "Le monde de Eizh", id: "p0e0", options: { force: true } },
    ]);
  });
});

describe("les dossiers des notes", () => {
  /** Un compendium rangé : une cité dans un sous-dossier, une île, et une entrée à la racine. */
  const eizh = {
    title: "Le monde de Eizh",
    collection: "eizh.monde",
    chosen: true,
    folders: [
      { id: "f-lieux", name: "Lieux", folder: null },
      { id: "f-cites", name: "Cités", folder: "f-lieux" },
    ],
    entries: [
      { name: "Ras Shamra", folder: "f-cites" },
      { name: "Île Oko", folder: "f-lieux" },
      "Préface",
    ],
  };

  it("reprend l'arborescence du compendium, dossiers d'abord", async () => {
    await veilWith({ packs: [eizh] });
    await openNotes();

    expect(notePaths()).toEqual([
      "Le monde de Eizh / Lieux / Cités / Ras Shamra",
      "Le monde de Eizh / Lieux / Île Oko",
      "Le monde de Eizh / Préface",
    ]);
  });

  it("range de même les entrées du monde", async () => {
    await veilWith({
      journals: [
        { name: "Carnet d'Eizh", folder: { id: "f-table", name: "Table", folder: null } },
        { name: "Préface" },
      ],
    });
    await openNotes();

    expect(notePaths()).toEqual([
      "FQCOSM.waitingRoom.notesWorld / Table / Carnet d'Eizh",
      "FQCOSM.waitingRoom.notesWorld / Préface",
    ]);
  });

  it("laisse les dossiers ouverts, et repliables d'un clic", async () => {
    await veilWith({ packs: [eizh] });
    await openNotes();

    expect(folderNames()).toEqual(["Lieux", "Cités"]);
    expect([...document.querySelectorAll(".fq-wr-folder details")].every((d) => d.open)).toBe(true);
  });

  it("ouvre une entrée rangée au fond d'un dossier", async () => {
    const world = await veilWith({ packs: [eizh] });
    await openNotes();

    document.querySelector(".fq-wr-note").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(world.opened).toEqual([
      { pack: "Le monde de Eizh", id: "p0e0", options: { force: true } },
    ]);
  });

  it("remet à la racine une entrée dont le dossier manque à l'appel", async () => {
    await veilWith({
      packs: [{
        title: "Le monde de Eizh",
        collection: "eizh.monde",
        chosen: true,
        entries: [{ name: "Ras Shamra", folder: "f-disparu" }],
      }],
    });
    await openNotes();

    expect(folderNames()).toEqual([]);
    expect(noteNames()).toEqual(["Ras Shamra"]);
  });
});

describe("le clavier pendant la consultation", () => {
  it("laisse vivre ce qui part d'une fenêtre ouverte", async () => {
    await veilWith({ character: "Pakhur", journals: [true] });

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

describe("la bibliothèque de cartes", () => {
  const clickSpellbook = () =>
    [...document.querySelectorAll(".fq-wr-action")]
      .find((b) => b.textContent === "FQCOSM.waitingRoom.openSpellbook")
      .click();

  it("n'est pas proposée à qui n'en a pas", async () => {
    await veilWith({ cards: [] });
    expect(buttons()).toEqual([]);
  });

  it("n'est pas proposée sans le deck que sa fenêtre exige", async () => {
    // fq-card-engine réclame les deux : sans deck, sa fenêtre se contente d'un
    // avertissement, et le bouton ne mènerait nulle part.
    await veilWith({ cards: ["SPELLBOOK"] });
    expect(buttons()).toEqual([]);
  });

  it("apparaît en troisième, après la fiche et les notes", async () => {
    await veilWith({ character: "Pakhur", journals: [true], cards: ["SPELLBOOK", "DECK"] });
    expect(buttons()).toEqual([
      "FQCOSM.waitingRoom.openSheet",
      "FQCOSM.waitingRoom.openNotes",
      "FQCOSM.waitingRoom.openSpellbook",
    ]);
  });

  it("s'ouvre par la façade de fq-card-engine", async () => {
    const world = await veilWith({ cards: ["SPELLBOOK", "DECK"] });
    clickSpellbook();
    expect(world.opened).toEqual([{ spellbook: true }]);
  });

  it("retombe sur la fiche du document quand la façade manque", async () => {
    const world = await veilWith({ cards: ["SPELLBOOK", "DECK"], cardEngine: false });
    clickSpellbook();
    expect(world.opened).toEqual([{ cards: "SPELLBOOK", options: { force: true } }]);
  });

  it("ignore une bibliothèque qui n'est pas la sienne", async () => {
    await veilWith({ cards: ["SPELLBOOK", "DECK"] });
    for (const deck of game.cards) deck.system.fq.owner = "someone-else";
    WaitingRoom.refreshActions();

    expect(buttons()).toEqual([]);
  });
});
