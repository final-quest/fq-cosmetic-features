import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WaitingRoom } from "../src/waiting-room.js";
import { inMinutes, installFoundry, makeUser, teardownFoundry } from "./fixtures/foundry.js";

const veil = () => document.getElementById("fq-waiting-room");
const textOf = (selector) => veil()?.querySelector(selector)?.textContent;
const guests = () => [...(veil()?.querySelectorAll(".fq-wr-guest") ?? [])];

afterEach(() => {
  WaitingRoom.close({ animate: false });
  teardownFoundry();
  vi.useRealTimers();
});

describe("le voile", () => {
  beforeEach(() => {
    installFoundry({ nextSession: inMinutes(45), background: "worlds/eizh/porte.webp" });
    WaitingRoom.registerSettings();
    WaitingRoom.show();
  });

  it("annonce le monde et ce qu'on y attend", () => {
    expect(textOf(".fq-wr-title")).toBe("Les Chroniques d'Eizh");
    expect(textOf(".fq-wr-lead")).toBe("FQCOSM.waitingRoom.lead");
    expect(textOf(".fq-wr-footer")).toBe("FQCOSM.waitingRoom.footer");
  });

  it("reprend le décor du monde, en passant par la route de Foundry", () => {
    const backdrop = veil().querySelector(".fq-wr-backdrop");
    expect(backdrop.style.backgroundImage).toContain("/worlds/eizh/porte.webp");
  });

  it("se déclare comme un dialogue modal pour les lecteurs d'écran", () => {
    const panel = veil().querySelector(".fq-wr-panel");
    expect(panel.getAttribute("role")).toBe("dialog");
    expect(panel.getAttribute("aria-modal")).toBe("true");
  });

  it("appelé deux fois, ne pose qu'un seul voile", () => {
    WaitingRoom.show();
    expect(document.querySelectorAll("#fq-waiting-room")).toHaveLength(1);
  });
});

describe("sans décor", () => {
  it("laisse le fond nu quand le monde n'a pas d'image", () => {
    installFoundry({ nextSession: inMinutes(45), background: null });
    WaitingRoom.registerSettings();
    WaitingRoom.show();
    expect(veil().querySelector(".fq-wr-backdrop").style.backgroundImage).toBe("");
  });
});

describe("un décor au nom à espaces", () => {
  const backdrop = () => veil().querySelector(".fq-wr-backdrop").style.backgroundImage;

  it("laisse tel quel le chemin que Foundry a déjà échappé", () => {
    installFoundry({ nextSession: inMinutes(45), background: "worlds/eizh/Monde%20de%20Eizh.jpg" });
    WaitingRoom.registerSettings();
    WaitingRoom.show();
    expect(backdrop()).toContain("/worlds/eizh/Monde%20de%20Eizh.jpg");
    expect(backdrop()).not.toContain("%2520");
  });

  it("échappe le chemin resté brut", () => {
    installFoundry({ nextSession: inMinutes(45), background: "worlds/eizh/Monde de Eizh.jpg" });
    WaitingRoom.registerSettings();
    WaitingRoom.show();
    expect(backdrop()).toContain("/worlds/eizh/Monde%20de%20Eizh.jpg");
  });
});

describe("la table", () => {
  beforeEach(() => {
    installFoundry({ nextSession: inMinutes(45) });
    WaitingRoom.registerSettings();
    WaitingRoom.show();
  });

  it("écarte les comptes désactivés", () => {
    expect(guests()).toHaveLength(4);
  });

  it("met les présents en tête, puis l'ordre alphabétique", () => {
    expect(guests().map((g) => g.querySelector(".fq-wr-guest-name").textContent))
      .toEqual(["Lyrkhan", "Pakhur", "Amseht", "Sefu"]);
  });

  it("marque d'une classe ceux qui sont arrivés", () => {
    expect(guests().map((g) => g.classList.contains("fq-wr-here")))
      .toEqual([true, true, false, false]);
  });

  it("compte les présents sur le total attendu", () => {
    expect(textOf(".fq-wr-table-count")).toBe("2 / 4");
  });

  it("couronne le MJ, et lui seul", () => {
    expect(guests().filter((g) => g.querySelector(".fq-wr-crown"))).toHaveLength(1);
    expect(guests()[0].querySelector(".fq-wr-guest-name").textContent).toBe("Lyrkhan");
  });

  it("donne un avatar de repli à qui n'en a pas", () => {
    const pakhur = guests()[1].querySelector(".fq-wr-avatar");
    expect(pakhur.getAttribute("src")).toBe("icons/svg/mystery-man.svg");
  });

  it("suit les arrivées", () => {
    const world = installFoundry({ nextSession: inMinutes(45) });
    // Le monde est neuf : ses réglages aussi, comme à chaque `init` de Foundry.
    WaitingRoom.registerSettings();
    WaitingRoom.close({ animate: false });
    WaitingRoom.show();
    expect(textOf(".fq-wr-table-count")).toBe("2 / 4");

    game.users.find((user) => user.name === "Amseht").active = true;
    world.fire("userConnected");
    expect(textOf(".fq-wr-table-count")).toBe("3 / 4");
    expect(guests().map((g) => g.querySelector(".fq-wr-guest-name").textContent))
      .toEqual(["Amseht", "Lyrkhan", "Pakhur", "Sefu"]);
  });

  it("pose les noms en texte, jamais en HTML", () => {
    WaitingRoom.close({ animate: false });
    installFoundry({
      nextSession: inMinutes(45),
      users: [makeUser({ id: "x", name: "<img src=x onerror=alert(1)>", active: true })],
    });
    WaitingRoom.registerSettings();
    WaitingRoom.show();

    // Un seul `img` : l'avatar. Le nom reste du texte.
    expect(veil().querySelectorAll("img")).toHaveLength(1);
    expect(textOf(".fq-wr-guest-name")).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("le décompte", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T19:00:00.000Z"));
  });

  /** Les valeurs du décompte, de la plus grande unité à la plus petite. */
  const figures = () => [...veil().querySelectorAll(".fq-wr-value")].map((v) => v.textContent);

  it("s'en tient aux minutes et aux secondes dans l'heure qui précède", () => {
    installFoundry({ nextSession: inMinutes(45) });
    WaitingRoom.registerSettings();
    WaitingRoom.show();
    expect(figures()).toEqual(["45", "00"]);
  });

  it("ajoute les heures au-delà", () => {
    installFoundry({ nextSession: inMinutes(150) });
    WaitingRoom.registerSettings();
    WaitingRoom.show();
    expect(figures()).toEqual(["02", "30", "00"]);
  });

  it("ajoute les jours pour une séance lointaine", () => {
    installFoundry({ nextSession: inMinutes(3 * 1440 + 60) });
    WaitingRoom.registerSettings();
    WaitingRoom.show();
    expect(figures()).toEqual(["3", "01", "00", "00"]);
  });

  it("décroît de seconde en seconde", () => {
    installFoundry({ nextSession: inMinutes(45) });
    WaitingRoom.registerSettings();
    WaitingRoom.show();
    vi.advanceTimersByTime(3000);
    expect(figures()).toEqual(["44", "57"]);
  });

  it("se lève de lui-même à l'heure dite", () => {
    installFoundry({ nextSession: new Date(Date.now() + 5000) });
    WaitingRoom.registerSettings();
    WaitingRoom.show();
    expect(WaitingRoom.isOpen).toBe(true);

    vi.advanceTimersByTime(6000);
    expect(WaitingRoom.isOpen).toBe(false);

    // Le filet de sortie retire le voile même sans transition CSS.
    vi.advanceTimersByTime(1600);
    expect(veil()).toBeNull();
  });
});

describe("ce que le voile retient", () => {
  it("arrête les raccourcis clavier de Foundry, puis les relâche", () => {
    installFoundry({ nextSession: inMinutes(45) });
    WaitingRoom.registerSettings();

    const seen = [];
    document.addEventListener("keydown", () => seen.push("foundry"));
    const press = () =>
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true }));

    press();
    expect(seen).toEqual(["foundry"]);

    WaitingRoom.show();
    press();
    expect(seen).toEqual(["foundry"]);

    WaitingRoom.close({ animate: false });
    press();
    expect(seen).toEqual(["foundry", "foundry"]);
  });

  it("retire ses hooks en partant", () => {
    const world = installFoundry({ nextSession: inMinutes(45) });
    WaitingRoom.registerSettings();
    expect(world.hookCount()).toBe(0);

    WaitingRoom.show();
    expect(world.hookCount()).toBeGreaterThan(0);

    WaitingRoom.close({ animate: false });
    expect(world.hookCount()).toBe(0);
  });
});
