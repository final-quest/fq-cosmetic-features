import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS } from "../src/constants.js";
import { WaitingRoom } from "../src/waiting-room.js";
import { inMinutes, installFoundry, teardownFoundry } from "./fixtures/foundry.js";

/** Installe un monde et enregistre les réglages, comme le hook `init` le ferait. */
function start(options) {
  const world = installFoundry({ isGM: true, nextSession: inMinutes(30), ...options });
  WaitingRoom.registerSettings();
  return world;
}

/** Laisse filer le temps jusqu'après l'heure de la séance. */
const reachSessionTime = () => vi.advanceTimersByTimeAsync(31 * 60000);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-14T19:00:00.000Z"));
});

afterEach(() => {
  WaitingRoom.close({ animate: false });
  WaitingRoom.armSessionStart.call(WaitingRoom);
  teardownFoundry();
  vi.useRealTimers();
});

describe("réglage de la musique", () => {
  it("est proposé et actif par défaut", () => {
    const world = start({});
    const setting = world.settingOf(SETTINGS.sessionMusic);
    expect(setting.default).toBe(true);
    expect(setting.config).toBe(true);
    expect(setting.scope).toBe("world");
  });
});

describe("à l'heure de la séance", () => {
  it("joue le son que la scène désigne", async () => {
    const world = start({ sceneAudio: "sound" });
    WaitingRoom.armSessionStart();

    expect(world.played).toEqual([]);
    await reachSessionTime();
    expect(world.played).toEqual([{ sound: true, playing: true }]);
  });

  it("joue la playlist entière quand aucun son n'est désigné", async () => {
    const world = start({ sceneAudio: "playlist" });
    WaitingRoom.armSessionStart();
    await reachSessionTime();
    expect(world.played).toEqual([{ playlist: true }]);
  });

  it("ne joue rien si la scène active n'a pas de musique", async () => {
    const world = start({ sceneAudio: "silent" });
    WaitingRoom.armSessionStart();
    await reachSessionTime();
    expect(world.played).toEqual([]);
  });

  it("ne joue rien sans scène active", async () => {
    const world = start({ sceneAudio: null });
    WaitingRoom.armSessionStart();
    await reachSessionTime();
    expect(world.played).toEqual([]);
  });

  it("ne joue rien quand le réglage est éteint", async () => {
    const world = start({ sceneAudio: "sound" });
    await game.settings.set("fq-cosmetic-features", SETTINGS.sessionMusic, false);
    WaitingRoom.armSessionStart();
    await reachSessionTime();
    expect(world.played).toEqual([]);
  });

  it("laisse les playlists tranquilles chez un joueur", async () => {
    const world = start({ isGM: false, sceneAudio: "sound" });
    WaitingRoom.armSessionStart();
    await reachSessionTime();
    expect(world.played).toEqual([]);
  });

  it("ne programme rien pour une séance au-delà de la portée d'un minuteur", async () => {
    // Au-delà de ~24,8 jours le délai déborde : sans garde-fou, la musique
    // partirait sur-le-champ.
    const world = start({ sceneAudio: "sound", nextSession: inMinutes(40 * 1440) });
    WaitingRoom.armSessionStart();

    await vi.advanceTimersByTimeAsync(5000);
    expect(world.played).toEqual([]);
  });
});

describe("quand le MJ ouvre la porte en avance", () => {
  it("lance la musique tout de suite", async () => {
    const world = start({ sceneAudio: "sound" });
    WaitingRoom.armSessionStart();

    await WaitingRoom.openDoor();
    expect(world.played).toEqual([{ sound: true, playing: true }]);
  });

  it("ne la relance pas une seconde fois à l'heure prévue", async () => {
    const world = start({ sceneAudio: "sound" });
    WaitingRoom.armSessionStart();

    await WaitingRoom.openDoor();
    await reachSessionTime();
    expect(world.played).toHaveLength(1);
  });
});
