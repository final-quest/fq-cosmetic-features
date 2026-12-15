import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODULE_ID, SETTINGS } from "../src/constants.js";
import { WaitingRoom } from "../src/waiting-room.js";
import { inMinutes, installFoundry, teardownFoundry } from "./fixtures/foundry.js";

const badge = () => document.getElementById("fq-session-badge");
const text = () => badge()?.querySelector(".fq-session-value")?.textContent;

/** Installe un monde et enregistre les réglages, comme le hook `init` le ferait. */
function start(options = {}) {
  const world = installFoundry({ isGM: true, nextSession: inMinutes(30), ...options });
  WaitingRoom.registerSettings();
  return world;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T19:00:00.000Z"));
});

afterEach(() => {
  WaitingRoom.close({ animate: false });
  WaitingRoom.disarmSessionStart();
  teardownFoundry();
  vi.useRealTimers();
});

describe("le repère du MJ", () => {
  it("est proposé et actif par défaut", () => {
    const world = start();
    const setting = world.settingOf(SETTINGS.gmCountdown);
    expect(setting.default).toBe(true);
    expect(setting.config).toBe(true);
    expect(setting.scope).toBe("world");
  });

  it("se pose chez le MJ quand une séance approche", async () => {
    start();
    await WaitingRoom.checkSession({ initial: true });

    expect(badge()).not.toBeNull();
    expect(text()).toBe("30:00");
  });

  it("ne se pose pas chez un joueur, qui a déjà le voile", async () => {
    start({ isGM: false });
    await WaitingRoom.checkSession({ initial: true });

    expect(badge()).toBeNull();
  });

  it("compte les jours tant qu'il en reste", async () => {
    // Trois jours et quatre heures.
    start({ nextSession: inMinutes(3 * 1440 + 240) });
    await WaitingRoom.checkSession({ initial: true });

    expect(text().startsWith("3")).toBe(true);
    expect(text()).toContain("04:00");
  });

  it("bat la seconde", async () => {
    start();
    await WaitingRoom.checkSession({ initial: true });

    await vi.advanceTimersByTimeAsync(1000);
    expect(text()).toBe("29:59");
  });

  it("dit l'heure exacte au survol", async () => {
    start();
    await WaitingRoom.checkSession({ initial: true });

    expect(badge().title).toContain("FQCOSM.waitingRoom.gmBadge");
  });

  it("s'efface à l'heure dite, sans attendre un autre minuteur", async () => {
    const world = start({ nextSession: inMinutes(1) });
    await game.settings.set(MODULE_ID, SETTINGS.sessionMusic, false);
    await WaitingRoom.checkSession({ initial: true });
    expect(badge()).not.toBeNull();

    await vi.advanceTimersByTimeAsync(61000);
    expect(badge()).toBeNull();
    expect(world.played).toEqual([]);
  });

  it("s'efface quand la porte s'ouvre en avance", async () => {
    start();
    await WaitingRoom.checkSession({ initial: true });
    expect(badge()).not.toBeNull();

    await WaitingRoom.openDoor();
    expect(badge()).toBeNull();
  });

  it("ne se pose pas quand le réglage est éteint", async () => {
    start();
    await game.settings.set(MODULE_ID, SETTINGS.gmCountdown, false);

    await WaitingRoom.checkSession({ initial: true });
    expect(badge()).toBeNull();
  });

  it("s'efface dès que le MJ éteint le réglage", async () => {
    start();
    await WaitingRoom.checkSession({ initial: true });
    expect(badge()).not.toBeNull();

    await game.settings.set(MODULE_ID, SETTINGS.gmCountdown, false);
    expect(badge()).toBeNull();
  });

  it("ne se pose pas sans séance programmée", async () => {
    start({ nextSession: null });
    await WaitingRoom.checkSession({ initial: true });

    expect(badge()).toBeNull();
  });
});
