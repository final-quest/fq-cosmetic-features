import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODULE_ID, SETTINGS } from "../src/constants.js";
import { WaitingRoom } from "../src/waiting-room.js";
import { inMinutes, installFoundry, teardownFoundry } from "./fixtures/foundry.js";

/** Installe un monde et enregistre les réglages, comme le hook `init` le ferait. */
function start(options) {
  const world = installFoundry({ isGM: true, nextSession: inMinutes(30), ...options });
  WaitingRoom.registerSettings();
  WaitingRoom.registerWorldSettings();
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
  WaitingRoom.disarmSessionStart();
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

  it("lance ce son par sa playlist, jamais en écrivant sur le son", async () => {
    const world = start({ sceneAudio: "sound" });
    WaitingRoom.armSessionStart();
    await reachSessionTime();

    // Écrire sur le son casse les clients dont l'audio dort encore : Foundry
    // ne garde la synchronisation que du côté playlist.
    expect(world.played).not.toContainEqual({ soundUpdate: true });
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

describe("la veille sur l'heure de la séance", () => {
  // Foundry n'annonce par aucun hook un changement dans la configuration du
  // monde : sans cette veille, une heure posée après coup ne lancerait rien.
  const watchTick = () => vi.advanceTimersByTimeAsync(31000);

  it("arme quand le MJ pose une heure après le chargement", async () => {
    const world = start({ nextSession: null, sceneAudio: "sound" });
    WaitingRoom.armSessionStart();

    game.world.nextSession = inMinutes(10).toISOString();
    await watchTick();
    await vi.advanceTimersByTimeAsync(11 * 60000);

    expect(world.played).toEqual([{ sound: true, playing: true }]);
  });

  it("suit la séance quand le MJ la déplace", async () => {
    const world = start({ nextSession: inMinutes(120), sceneAudio: "playlist" });
    WaitingRoom.armSessionStart();

    game.world.nextSession = inMinutes(5).toISOString();
    await watchTick();
    await vi.advanceTimersByTimeAsync(6 * 60000);

    expect(world.played).toEqual([{ playlist: true }]);
  });

  it("ne relance rien tant que l'heure ne bouge pas", async () => {
    const world = start({ sceneAudio: "sound" });
    WaitingRoom.armSessionStart();

    await reachSessionTime();
    expect(world.played).toHaveLength(1);

    // La veille continue de tourner après l'heure dite, sans rejouer.
    await vi.advanceTimersByTimeAsync(5 * 60000);
    expect(world.played).toHaveLength(1);
  });

  it("s'arrête avec le minuteur", async () => {
    const world = start({ sceneAudio: "sound" });
    WaitingRoom.armSessionStart();
    WaitingRoom.disarmSessionStart();

    game.world.nextSession = inMinutes(2).toISOString();
    await vi.advanceTimersByTimeAsync(5 * 60000);

    expect(world.played).toEqual([]);
  });
});

describe("quand il n'y a rien à jouer", () => {
  it("le dit au MJ plutôt que de rester muet", async () => {
    // Aucune scène activée, ou une scène sans playlist : le silence ne doit
    // pas se confondre avec une panne.
    const world = start({ sceneAudio: null });
    WaitingRoom.armSessionStart();
    await reachSessionTime();

    expect(world.played).toEqual([]);
    expect(world.notifications).toEqual([
      { level: "info", message: "FQCOSM.waitingRoom.noSessionMusic" },
    ]);
  });
});

describe("avant de lancer la musique de la scène", () => {
  it("coupe les autres ambiances, puis joue", async () => {
    const world = start({
      sceneAudio: "sound",
      playlists: [
        { id: "taverne", playing: true },
        { id: "pluie", playing: true },
      ],
    });
    WaitingRoom.armSessionStart();
    await reachSessionTime();

    // Le journal est ordonné : les arrêts viennent d'abord.
    expect(world.played).toEqual([
      { stopped: "taverne" },
      { stopped: "pluie" },
      { sound: true, playing: true },
    ]);
  });

  it("épargne la playlist de la scène, pour ne pas la faire hoqueter", async () => {
    const world = start({
      sceneAudio: "playlist",
      playlists: [
        { id: "pl", playing: true },
        { id: "taverne", playing: true },
      ],
    });
    WaitingRoom.armSessionStart();
    await reachSessionTime();

    expect(world.played).toEqual([{ stopped: "taverne" }, { playlist: true }]);
  });

  it("laisse tranquille ce qui ne joue pas", async () => {
    const world = start({
      sceneAudio: "sound",
      playlists: [{ id: "taverne", playing: false }],
    });
    WaitingRoom.armSessionStart();
    await reachSessionTime();

    expect(world.played).toEqual([{ sound: true, playing: true }]);
  });

  it("coupe une playlist à l'arrêt dont un son joue encore", async () => {
    const world = start({
      sceneAudio: "sound",
      playlists: [{ id: "taverne", playing: false, sounds: [false, true] }],
    });
    WaitingRoom.armSessionStart();
    await reachSessionTime();

    expect(world.played).toEqual([{ stopped: "taverne" }, { sound: true, playing: true }]);
  });

  it("ne coupe rien quand la scène n'a aucune musique", async () => {
    // Rien à jouer ne veut pas dire faire taire la table.
    const world = start({
      sceneAudio: null,
      playlists: [{ id: "taverne", playing: true }],
    });
    WaitingRoom.armSessionStart();
    await reachSessionTime();

    expect(world.played).toEqual([]);
    expect(world.notifications).toEqual([
      { level: "info", message: "FQCOSM.waitingRoom.noSessionMusic" },
    ]);
  });
});

describe("l'ambiance de la salle d'attente", () => {
  const watchTick = () => vi.advanceTimersByTimeAsync(31000);

  /** Choisit la playlist d'attente, comme le MJ le ferait dans les réglages. */
  const choose = (id) => game.settings.set(MODULE_ID, SETTINGS.waitingRoomPlaylist, id);

  it("se choisit parmi les playlists du monde, aucune par défaut", () => {
    const world = start({ playlists: [{ id: "attente", name: "Avant la séance" }] });

    const setting = world.settingOf(SETTINGS.waitingRoomPlaylist);
    expect(setting.default).toBe("");
    expect(setting.config).toBe(true);
    expect(setting.scope).toBe("world");
    expect(setting.choices).toEqual({
      "": "FQCOSM.settings.waitingRoomPlaylist.none",
      attente: "Avant la séance",
    });
  });

  it("reprend la main quand la séance repart vers le futur", async () => {
    const world = start({
      playlists: [{ id: "attente", name: "Avant" }, { id: "taverne", playing: true }],
    });
    await choose("attente");
    WaitingRoom.armSessionStart();

    game.world.nextSession = inMinutes(90).toISOString();
    await watchTick();

    expect(world.played).toEqual([{ stopped: "taverne" }, { playlist: "attente" }]);
  });

  it("ne relance pas l'ambiance qui tourne déjà", async () => {
    const world = start({
      playlists: [
        { id: "attente", name: "Avant", playing: true },
        { id: "taverne", playing: true },
      ],
    });
    await choose("attente");
    WaitingRoom.armSessionStart();

    game.world.nextSession = inMinutes(90).toISOString();
    await watchTick();

    expect(world.played).toEqual([{ stopped: "taverne" }]);
  });

  it("ne touche à rien tant qu'aucune playlist n'est choisie", async () => {
    const world = start({ playlists: [{ id: "taverne", playing: true }] });
    WaitingRoom.armSessionStart();

    game.world.nextSession = inMinutes(90).toISOString();
    await watchTick();

    expect(world.played).toEqual([]);
  });

  it("changer de playlist en pleine attente la lance aussitôt", async () => {
    const world = start({
      playlists: [{ id: "attente", name: "Avant" }, { id: "taverne", playing: true }],
    });
    await WaitingRoom.checkSession({ initial: true });
    world.played.length = 0;

    await choose("attente");
    await vi.advanceTimersByTimeAsync(0);

    expect(world.played).toEqual([{ stopped: "taverne" }, { playlist: "attente" }]);
  });

  it("ne revient pas à l'attente pour une séance déplacée dans le passé", async () => {
    const world = start({
      playlists: [{ id: "attente", name: "Avant" }, { id: "taverne", playing: true }],
    });
    // Choisir la playlist en pleine attente la lance aussitôt : ce n'est pas
    // ce que ce test observe. Le réglage n'attend pas la musique, d'où le
    // temps laissé aux promesses avant d'oublier ce qui a joué.
    await choose("attente");
    await vi.advanceTimersByTimeAsync(0);
    world.played.length = 0;
    WaitingRoom.armSessionStart();

    game.world.nextSession = new Date(Date.now() - 60000).toISOString();
    await watchTick();

    expect(world.played).toEqual([]);
  });

  it("veille même quand la musique de séance est éteinte", async () => {
    // Les deux réglages sont indépendants : couper la musique de scène ne doit
    // pas emporter le retour à l'ambiance d'attente.
    const world = start({
      playlists: [{ id: "attente", name: "Avant" }, { id: "taverne", playing: true }],
    });
    await choose("attente");
    await game.settings.set(MODULE_ID, SETTINGS.sessionMusic, false);

    game.world.nextSession = inMinutes(90).toISOString();
    await watchTick();

    expect(world.played).toEqual([{ stopped: "taverne" }, { playlist: "attente" }]);
  });
});

describe("le point sur la séance", () => {
  /** Choisit la playlist d'attente, comme le MJ le ferait dans les réglages. */
  const choose = (id) => game.settings.set(MODULE_ID, SETTINGS.waitingRoomPlaylist, id);

  const ambiences = [
    { id: "attente", name: "Avant la séance" },
    { id: "taverne", playing: true },
  ];

  it("lance l'ambiance d'attente à la connexion", async () => {
    const world = start({ playlists: ambiences });
    await choose("attente");

    await WaitingRoom.checkSession({ initial: true });
    expect(world.played).toEqual([{ stopped: "taverne" }, { playlist: "attente" }]);
  });

  it("ne touche à rien en se connectant pendant la séance", async () => {
    // Un simple rechargement du MJ en pleine partie ne doit pas relancer la
    // musique de la scène par-dessus ce qu'il a mis.
    const world = start({
      nextSession: new Date(Date.now() - 60000),
      sceneAudio: "sound",
      playlists: ambiences,
    });
    await choose("attente");

    await WaitingRoom.checkSession({ initial: true });
    expect(world.played).toEqual([]);
  });

  it("bascule sur la scène dès la fenêtre de configuration refermée", async () => {
    const world = start({ sceneAudio: "sound", playlists: ambiences });
    await choose("attente");
    await WaitingRoom.checkSession({ initial: true });
    world.played.length = 0;

    // Le MJ avance l'heure à maintenant, puis referme la fenêtre : pas besoin
    // d'attendre la veille.
    game.world.nextSession = new Date(Date.now() - 1000).toISOString();
    await WaitingRoom.checkSession();

    expect(world.played).toEqual([{ stopped: "attente" }, { sound: true, playing: true }]);
  });

  it("revient à l'attente quand l'heure est repoussée", async () => {
    const world = start({
      nextSession: new Date(Date.now() - 60000),
      sceneAudio: "sound",
      playlists: ambiences,
    });
    await choose("attente");
    await WaitingRoom.checkSession({ initial: true });
    world.played.length = 0;

    game.world.nextSession = inMinutes(90).toISOString();
    await WaitingRoom.checkSession();

    expect(world.played).toEqual([{ stopped: "taverne" }, { playlist: "attente" }]);
  });

  it("ne rejoue rien tant que l'état ne change pas", async () => {
    const world = start({ playlists: ambiences });
    await choose("attente");
    await WaitingRoom.checkSession({ initial: true });
    world.played.length = 0;

    await WaitingRoom.checkSession();
    await WaitingRoom.checkSession();
    expect(world.played).toEqual([]);
  });

  it("tient la porte ouverte pour une fin d'attente", async () => {
    const world = start({ sceneAudio: "sound", playlists: ambiences });
    await choose("attente");
    await WaitingRoom.checkSession({ initial: true });
    world.played.length = 0;

    // La séance reste à l'heure prévue, mais le MJ ouvre la porte.
    await WaitingRoom.openDoor();
    expect(world.played).toEqual([{ stopped: "attente" }, { sound: true, playing: true }]);
  });
});
