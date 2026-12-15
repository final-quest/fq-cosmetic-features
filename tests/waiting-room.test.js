import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SETTINGS } from "../src/constants.js";
import { WaitingRoom } from "../src/waiting-room.js";
import { inMinutes, installFoundry, teardownFoundry } from "./fixtures/foundry.js";

/** Installe un monde et enregistre les réglages, comme le hook `init` le ferait. */
function start(options) {
  const world = installFoundry(options);
  WaitingRoom.registerSettings();
  return world;
}

afterEach(() => {
  WaitingRoom.close({ animate: false });
  teardownFoundry();
});

describe("qui patiente à la connexion", () => {
  it("retient le joueur quand la séance est à venir", async () => {
    start({ nextSession: inMinutes(45) });
    await WaitingRoom.checkSession({ initial: true });
    expect(WaitingRoom.isOpen).toBe(true);
    expect(document.getElementById("fq-waiting-room")).not.toBeNull();
  });

  it("ne retient jamais le MJ, mais le prévient que ses joueurs le sont", async () => {
    const world = start({ nextSession: inMinutes(45), isGM: true });
    await WaitingRoom.checkSession({ initial: true });
    expect(WaitingRoom.isOpen).toBe(false);
    expect(world.notifications).toHaveLength(1);
    expect(world.notifications[0].message).toContain("FQCOSM.waitingRoom.gmNotice");
  });

  it("ne retient personne une fois l'heure passée", async () => {
    start({ nextSession: inMinutes(-1) });
    await WaitingRoom.checkSession({ initial: true });
    expect(WaitingRoom.isOpen).toBe(false);
  });

  it("ne retient personne sans séance programmée", async () => {
    start({ nextSession: null });
    await WaitingRoom.checkSession({ initial: true });
    expect(WaitingRoom.isOpen).toBe(false);
  });

  it("ne retient personne sur une date illisible", async () => {
    start({ nextSession: "un soir, peut-être" });
    await WaitingRoom.checkSession({ initial: true });
    expect(WaitingRoom.isOpen).toBe(false);
  });

  it("ne retient personne quand le réglage est éteint", async () => {
    start({ nextSession: inMinutes(45) });
    await game.settings.set("fq-cosmetic-features", SETTINGS.waitingRoom, false);
    await WaitingRoom.checkSession({ initial: true });
    expect(WaitingRoom.isOpen).toBe(false);
  });

  it("ne retient personne quand la porte est déjà ouverte pour cette séance", async () => {
    start({ nextSession: inMinutes(45) });
    await game.settings.set("fq-cosmetic-features", SETTINGS.doorOpenedFor, game.world.nextSession);
    await WaitingRoom.checkSession({ initial: true });
    expect(WaitingRoom.isOpen).toBe(false);
  });

  it("retient de nouveau dès qu'une nouvelle séance est programmée", async () => {
    start({ nextSession: inMinutes(45) });
    await game.settings.set("fq-cosmetic-features", SETTINGS.doorOpenedFor, game.world.nextSession);

    // Le MJ programme la séance suivante : l'ouverture précédente se périme.
    game.world.nextSession = inMinutes(10080).toISOString();
    await WaitingRoom.checkSession({ initial: true });
    expect(WaitingRoom.isOpen).toBe(true);
  });
});

describe("ouvrir la porte", () => {
  it("est refusé à un joueur, sans rien écrire", async () => {
    const world = start({ nextSession: inMinutes(45) });
    await WaitingRoom.openDoor();
    expect(world.valueOf(SETTINGS.doorOpenedFor)).toBe("");
    expect(world.notifications[0]).toEqual({ level: "warn", message: "FQCOSM.waitingRoom.gmOnly" });
  });

  it("marque la séance en cours et prévient le MJ", async () => {
    const world = start({ nextSession: inMinutes(45), isGM: true });
    await WaitingRoom.openDoor();
    expect(world.valueOf(SETTINGS.doorOpenedFor)).toBe(game.world.nextSession);
    expect(world.notifications.at(-1).message).toBe("FQCOSM.waitingRoom.doorOpened");
  });

  it("lève le voile de ceux qui patientaient", async () => {
    start({ nextSession: inMinutes(45) });
    await WaitingRoom.checkSession({ initial: true });
    expect(WaitingRoom.isOpen).toBe(true);

    game.user.isGM = true;
    await WaitingRoom.openDoor();
    expect(WaitingRoom.isOpen).toBe(false);
  });
});

describe("l'heure attendue", () => {
  it("vient du monde, pas d'un réglage du module", () => {
    const session = inMinutes(45);
    start({ nextSession: session });
    expect(WaitingRoom.nextSession.toISOString()).toBe(session.toISOString());
  });

  it("vaut null quand le monde n'annonce rien de lisible", () => {
    start({ nextSession: "pas une date" });
    expect(WaitingRoom.nextSession).toBeNull();
  });
});
