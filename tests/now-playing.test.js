import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULE_ID, SETTINGS } from "../src/constants.js";
import { WaitingRoom } from "../src/waiting-room.js";
import { inMinutes, installFoundry, teardownFoundry } from "./fixtures/foundry.js";

const music = () => document.querySelector(".fq-wr-music");
const textOf = (selector) => music()?.querySelector(selector)?.textContent;
const slider = () => music()?.querySelector(".fq-wr-music-volume");
const muteButton = () => music()?.querySelector(".fq-wr-music-mute");
const progress = () => music()?.querySelector(".fq-wr-music-progress");
const elapsed = () => music()?.querySelector(".fq-wr-music-elapsed");
const trackOf = () => textOf(".fq-wr-music-track");

/** Le volume de la musique, tel que ce client l'entend. */
const volumeOf = () => game.settings.get("core", "globalPlaylistVolume");

/**
 * Pose le voile sur un monde donné, réglages enregistrés comme aux hooks
 * `init` et `setup`.
 *
 * @param {object} [options] - Ce que `installFoundry` attend.
 *
 * @returns {object} les sondes sur le monde installé
 */
function start(options) {
  const world = installFoundry({ nextSession: inMinutes(45), ...options });
  WaitingRoom.registerSettings();
  WaitingRoom.registerWorldSettings();
  WaitingRoom.show();
  return world;
}

/** Une playlist dont un seul titre joue. */
const playing = (name, extra = {}) => ({
  id: "amb",
  name: "Ambiances",
  playing: true,
  sounds: [{ name, playing: true, ...extra }],
});

/** Laisse filer les microtâches : les commandes du lecteur sont asynchrones. */
async function flush() {
  for (let round = 0; round < 4; round++) await Promise.resolve();
}

afterEach(() => {
  WaitingRoom.close({ animate: false });
  teardownFoundry();
  vi.useRealTimers();
});

describe("réglage du lecteur", () => {
  it("est proposé et actif par défaut", () => {
    const world = start({});
    const setting = world.settingOf(SETTINGS.nowPlaying);
    expect(setting.default).toBe(true);
    expect(setting.config).toBe(true);
    expect(setting.scope).toBe("world");
  });
});

describe("ce que le lecteur annonce", () => {
  it("reste absent tant que rien ne joue", () => {
    start({ playlists: [{ id: "amb", sounds: [false, false] }] });
    expect(music().hidden).toBe(true);
  });

  it("reste absent quand le monde n'a aucune playlist", () => {
    start({});
    expect(music().hidden).toBe(true);
  });

  it("annonce le titre en cours et la playlist dont il vient", () => {
    start({ playlists: [playing("Feu de bois")] });
    expect(music().hidden).toBe(false);
    expect(trackOf()).toBe("Feu de bois");
    expect(textOf(".fq-wr-music-source")).toBe("Ambiances");
  });

  it("met l'ambiance de l'attente devant une autre playlist qui tourne", async () => {
    start({
      playlists: [
        { id: "autre", name: "Combat", playing: true, sounds: [{ name: "Charge", playing: true }] },
        { id: "att", name: "Taverne", playing: true, sounds: [{ name: "Luth", playing: true }] },
      ],
    });

    await game.settings.set(MODULE_ID, SETTINGS.waitingRoomPlaylist, "att");
    WaitingRoom.refreshNowPlaying();

    expect(trackOf()).toBe("Luth");
  });

  it("suit l'enchaînement des titres", () => {
    const world = start({
      playlists: [{
        id: "amb",
        name: "Ambiances",
        playing: true,
        sounds: [{ name: "Feu de bois", playing: true }, { name: "Pluie", playing: false }],
      }],
    });
    expect(trackOf()).toBe("Feu de bois");

    // Le son suivant prend la main : deux mises à jour de document, que le
    // serveur porte à chaque client.
    const sounds = game.playlists.get("amb").sounds;
    sounds[0].playing = false;
    sounds[1].playing = true;
    world.fire("updatePlaylistSound");

    expect(trackOf()).toBe("Pluie");
  });

  it("s'efface quand le dernier titre s'arrête", () => {
    const world = start({ playlists: [playing("Feu de bois")] });
    game.playlists.get("amb").sounds[0].playing = false;
    world.fire("updatePlaylistSound");
    expect(music().hidden).toBe(true);
  });

  it("s'efface quand le MJ éteint le réglage, et revient s'il le rallume", async () => {
    start({ playlists: [playing("Feu de bois")] });
    expect(music().hidden).toBe(false);

    await game.settings.set(MODULE_ID, SETTINGS.nowPlaying, false);
    expect(music().hidden).toBe(true);

    await game.settings.set(MODULE_ID, SETTINGS.nowPlaying, true);
    expect(music().hidden).toBe(false);
    expect(trackOf()).toBe("Feu de bois");
  });

  it("se tient à part, hors du panneau d'attente, mais dans le voile", () => {
    start({ playlists: [playing("Feu de bois")] });
    expect(music().closest(".fq-wr-panel")).toBeNull();
    // Enfant du voile : il s'en va avec lui, sans rien à défaire.
    expect(document.getElementById("fq-waiting-room").contains(music())).toBe(true);
  });

  it("se déclare aux lecteurs d'écran", () => {
    start({ playlists: [playing("Feu de bois")] });
    expect(music().getAttribute("aria-label")).toBe("FQCOSM.waitingRoom.nowPlaying");
    expect(slider().getAttribute("aria-label")).toBe("FQCOSM.waitingRoom.volume");
  });
});

describe("le volume", () => {
  it("montre celui de ce client", () => {
    start({ playlists: [playing("Feu de bois")], volume: 0.35 });
    expect(slider().value).toBe("0.35");
  });

  it("se règle au curseur, sans rien envoyer à la table", async () => {
    const world = start({ playlists: [playing("Feu de bois")], volume: 0.35 });

    slider().value = "0.2";
    slider().dispatchEvent(new Event("input"));
    await flush();

    expect(volumeOf()).toBe(0.2);
    // Les playlists du monde n'ont pas bougé : le joueur règle son casque.
    expect(world.played).toEqual([]);
  });

  it("ne sort jamais de l'intervalle de Foundry", async () => {
    start({ playlists: [playing("Feu de bois")], volume: 0.35 });

    slider().value = "5";
    slider().dispatchEvent(new Event("input"));
    await flush();

    expect(volumeOf()).toBe(1);
  });

  it("se coupe au bouton, et se rétablit où il était", async () => {
    start({ playlists: [playing("Feu de bois")], volume: 0.35 });

    muteButton().click();
    await flush();
    expect(volumeOf()).toBe(0);
    expect(slider().value).toBe("0");
    expect(muteButton().querySelector("i").className).toContain("fa-volume-xmark");
    expect(muteButton().getAttribute("aria-label")).toBe("FQCOSM.waitingRoom.unmute");

    muteButton().click();
    await flush();
    expect(volumeOf()).toBe(0.35);
    expect(muteButton().querySelector("i").className).toContain("fa-volume-high");
    expect(muteButton().getAttribute("aria-label")).toBe("FQCOSM.waitingRoom.mute");
  });

  it("fige l'égaliseur quand le joueur n'entend plus rien", async () => {
    start({ playlists: [playing("Feu de bois")], volume: 0.35 });
    expect(music().classList.contains("fq-wr-music-silent")).toBe(false);

    muteButton().click();
    await flush();
    expect(music().classList.contains("fq-wr-music-silent")).toBe(true);
  });
});

describe("le navigateur qui attend un geste", () => {
  it("le dit, plutôt que de laisser croire au silence de la table", () => {
    start({ playlists: [playing("Feu de bois")], audioLocked: true });
    expect(trackOf()).toBe("Feu de bois");
    expect(textOf(".fq-wr-music-source")).toBe("FQCOSM.waitingRoom.audioLocked");
    expect(music().classList.contains("fq-wr-music-silent")).toBe(true);
  });

  it("repeint le lecteur dès que le geste est venu", async () => {
    start({ playlists: [playing("Feu de bois")], audioLocked: true });

    // `game.audio.unlock` tenue, le voile se repeint de lui-même.
    game.audio.locked = false;
    await flush();

    expect(textOf(".fq-wr-music-source")).toBe("Ambiances");
  });
});

describe("le temps écoulé", () => {
  it("se trace quand la durée du son est connue", () => {
    start({ playlists: [playing("Feu de bois", { sound: { duration: 120, currentTime: 30 } })] });
    expect(progress().hidden).toBe(false);
    expect(elapsed().style.width).toBe("25%");
  });

  it("reste absent tant que la durée est inconnue", () => {
    start({ playlists: [playing("Feu de bois", { sound: { duration: undefined, currentTime: 3 } })] });
    expect(progress().hidden).toBe(true);
  });

  it("reste absent quand le son ne joue pas encore sur ce client", () => {
    start({ playlists: [playing("Feu de bois")] });
    expect(progress().hidden).toBe(true);
  });

  it("avance avec la seconde du voile", async () => {
    vi.useFakeTimers();
    const sound = { duration: 100, currentTime: 10 };
    start({ playlists: [playing("Feu de bois", { sound })] });
    expect(elapsed().style.width).toBe("10%");

    sound.currentTime = 40;
    await vi.advanceTimersByTimeAsync(1000);

    expect(elapsed().style.width).toBe("40%");
  });
});
