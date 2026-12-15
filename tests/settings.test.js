import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SETTINGS } from "../src/constants.js";
import { WaitingRoom } from "../src/waiting-room.js";
import { inMinutes, installFoundry, teardownFoundry } from "./fixtures/foundry.js";

describe("réglages du module", () => {
  let world;

  beforeEach(() => {
    world = installFoundry({ nextSession: inMinutes(45) });
    WaitingRoom.registerSettings();
  });

  afterEach(() => {
    WaitingRoom.close({ animate: false });
    teardownFoundry();
  });

  it("propose la salle d'attente, active par défaut", () => {
    const setting = world.settingOf(SETTINGS.waitingRoom);
    expect(setting.default).toBe(true);
    expect(setting.config).toBe(true);
    expect(setting.scope).toBe("world");
    expect(setting.type).toBe(Boolean);
  });

  it("nomme et explique le réglage par des clés traduites", () => {
    const setting = world.settingOf(SETTINGS.waitingRoom);
    expect(setting.name).toBe("FQCOSM.settings.waitingRoom.name");
    expect(setting.hint).toBe("FQCOSM.settings.waitingRoom.hint");
  });

  it("garde la porte hors de l'écran de configuration", () => {
    const setting = world.settingOf(SETTINGS.doorOpenedFor);
    expect(setting.config).toBe(false);
    expect(setting.scope).toBe("world");
    expect(setting.default).toBe("");
  });

  it("éteindre la salle d'attente lève le voile déjà posé", async () => {
    WaitingRoom.show();
    expect(WaitingRoom.isOpen).toBe(true);

    await game.settings.set("fq-cosmetic-features", SETTINGS.waitingRoom, false);
    expect(WaitingRoom.isOpen).toBe(false);
  });

  it("rallumer le réglage repose le voile de ceux qui patientent", async () => {
    await game.settings.set("fq-cosmetic-features", SETTINGS.waitingRoom, false);
    expect(WaitingRoom.isOpen).toBe(false);

    // La bascule vaut dans les deux sens : le joueur qui attend est repris.
    await game.settings.set("fq-cosmetic-features", SETTINGS.waitingRoom, true);
    expect(WaitingRoom.isOpen).toBe(true);
  });

  it("la porte ouverte pour cette séance lève le voile sur chaque client", async () => {
    WaitingRoom.show();
    await game.settings.set("fq-cosmetic-features", SETTINGS.doorOpenedFor, game.world.nextSession);
    expect(WaitingRoom.isOpen).toBe(false);
  });

  it("une porte ouverte pour une autre séance ne lève rien", async () => {
    WaitingRoom.show();
    await game.settings.set("fq-cosmetic-features", SETTINGS.doorOpenedFor, inMinutes(999).toISOString());
    expect(WaitingRoom.isOpen).toBe(true);
  });
});
