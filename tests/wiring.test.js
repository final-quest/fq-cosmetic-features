import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULE_ID, SETTINGS } from "../src/constants.js";
import { inMinutes, installFoundry, teardownFoundry } from "./fixtures/foundry.js";

const ambiences = [
  { id: "attente", name: "Avant la séance" },
  { id: "taverne", playing: true },
];

/** Le module tel que Foundry le charge, jusqu'au `setup` : au test de jouer `ready`. */
async function boot(options = {}) {
  const world = installFoundry({ isGM: true, sceneAudio: "sound", playlists: ambiences, ...options });
  // Le module pose ses hooks à l'import ; il lui faut un Foundry déjà debout.
  vi.resetModules();
  await import("../src/module.js");

  world.fire("init");
  world.fire("setup");
  return world;
}

/** Laisse filer les promesses que les hooks n'attendent pas. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** La classe telle que ce chargement-ci l'a posée dans l'API du module. */
const api = () => game.modules.get(MODULE_ID).api.waitingRoom;

afterEach(() => {
  if (globalThis.game) {
    api()?.close({ animate: false });
    api()?.disarmSessionStart();
  }
  teardownFoundry();
});

describe("le câblage du module", () => {
  it("expose la salle d'attente au `setup`", async () => {
    await boot();
    expect(typeof api().checkSession).toBe("function");
  });

  it("fait le point à la connexion, et lance l'ambiance d'attente", async () => {
    const world = await boot({ nextSession: inMinutes(30) });
    await game.settings.set(MODULE_ID, SETTINGS.waitingRoomPlaylist, "attente");

    world.fire("ready");
    await flush();

    expect(world.played).toEqual([{ stopped: "taverne" }, { playlist: "attente" }]);
  });

  it("refait le point quand la fenêtre de configuration se referme", async () => {
    const world = await boot({ nextSession: inMinutes(30) });
    await game.settings.set(MODULE_ID, SETTINGS.waitingRoomPlaylist, "attente");
    world.fire("ready");
    await flush();
    world.played.length = 0;

    // Le MJ avance l'heure et valide : la bascule ne doit pas attendre la veille.
    game.world.nextSession = new Date(Date.now() - 1000).toISOString();
    world.fire("closeWorldConfig");
    await flush();

    expect(world.played).toEqual([{ stopped: "attente" }, { sound: true, playing: true }]);
  });

  it("repasse à l'attente quand l'heure est repoussée depuis cette fenêtre", async () => {
    const world = await boot({ nextSession: new Date(Date.now() - 60000) });
    await game.settings.set(MODULE_ID, SETTINGS.waitingRoomPlaylist, "attente");
    world.fire("ready");
    await flush();
    world.played.length = 0;

    game.world.nextSession = inMinutes(120).toISOString();
    world.fire("closeWorldConfig");
    await flush();

    expect(world.played).toEqual([{ stopped: "taverne" }, { playlist: "attente" }]);
  });
});
