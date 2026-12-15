import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODULE_ID, SETTINGS } from "../src/constants.js";
import { WaitingRoom } from "../src/waiting-room.js";
import { inMinutes, installFoundry, teardownFoundry } from "./fixtures/foundry.js";

const veil = () => document.getElementById("fq-waiting-room");
const countdown = () =>
  [...document.querySelectorAll(".fq-wr-value")].map((cell) => cell.textContent);

/** Installe un monde et enregistre les réglages, comme le hook `init` le ferait. */
function start(options = {}) {
  const world = installFoundry({ nextSession: inMinutes(30), ...options });
  WaitingRoom.registerSettings();
  return world;
}

/** Le MJ annonce une heure : le réglage du monde la porte jusqu'aux joueurs. */
const announce = (date) =>
  game.settings.set(MODULE_ID, SETTINGS.announcedSession, date ? date.toISOString() : "");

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

describe("la séance déplacée, chez un joueur déjà connecté", () => {
  it("remet le voile quand elle repart vers le futur", async () => {
    // Séance passée au chargement : rien ne s'affiche.
    start({ isGM: false, nextSession: new Date(Date.now() - 60000) });
    await WaitingRoom.checkSession({ initial: true });
    expect(veil()).toBeNull();

    await announce(inMinutes(45));
    expect(veil()).not.toBeNull();
  });

  it("compte jusqu'à la nouvelle heure, que son game.world ignore", async () => {
    // Le serveur ne répond qu'au MJ : chez le joueur, game.world garde l'heure
    // de son chargement. C'est l'annonce qui fait foi.
    start({ isGM: false, nextSession: inMinutes(30) });
    await WaitingRoom.checkSession({ initial: true });
    expect(countdown()).toEqual(["30", "00"]);

    await announce(inMinutes(45));
    expect(countdown()).toEqual(["45", "00"]);
  });

  it("lève le voile quand elle est désormais passée", async () => {
    start({ isGM: false });
    WaitingRoom.show();
    expect(veil()).not.toBeNull();

    await announce(new Date(Date.now() - 1000));
    // Le voile se lève en fondu : jsdom ne joue pas la transition, le filet
    // du module la remplace.
    await vi.advanceTimersByTimeAsync(2000);
    expect(veil()).toBeNull();
  });

  it("laisse la porte ouverte prévaloir", async () => {
    const later = inMinutes(45);
    start({ isGM: false });
    await game.settings.set(MODULE_ID, SETTINGS.doorOpenedFor, later.toISOString());

    await announce(later);
    // La porte s'ouvre sur un voile déjà posé : sa sortie est fondue, et jsdom
    // ne joue pas la transition qui le retirerait.
    await vi.advanceTimersByTimeAsync(2000);
    expect(veil()).toBeNull();
  });

  it("ne pose rien si la salle d'attente est éteinte", async () => {
    start({ isGM: false });
    await game.settings.set(MODULE_ID, SETTINGS.waitingRoom, false);

    await announce(inMinutes(45));
    expect(veil()).toBeNull();
  });

  it("ne pose rien chez le MJ, qui ne patiente pas", async () => {
    start({ isGM: true });

    await announce(inMinutes(45));
    expect(veil()).toBeNull();
  });
});

describe("l'annonce", () => {
  it("part du MJ dès que sa veille voit l'heure bouger", async () => {
    const world = start({ isGM: true });
    WaitingRoom.armSessionStart();

    game.world.nextSession = inMinutes(90).toISOString();
    await vi.advanceTimersByTimeAsync(31000);

    expect(world.valueOf(SETTINGS.announcedSession)).toBe(game.world.nextSession);
  });

  it("ne part pas d'un joueur", async () => {
    const world = start({ isGM: false });
    await WaitingRoom.announceSession();

    expect(world.valueOf(SETTINGS.announcedSession)).toBe("");
  });
});
