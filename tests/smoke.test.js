import { describe, expect, it } from "vitest";
import { MODULE_ID, SETTINGS } from "../src/constants.js";
import { installFoundry, teardownFoundry } from "./fixtures/foundry.js";

describe("harnais vitest (smoke)", () => {
  it("expose le bon MODULE_ID", () => {
    expect(MODULE_ID).toBe("fq-cosmetic-features");
  });

  it("nomme les réglages du module", () => {
    expect(SETTINGS).toEqual({
      waitingRoom: "waitingRoom",
      waitingRoomAccess: "waitingRoomAccess",
      sessionMusic: "sessionMusic",
      gmCountdown: "gmCountdown",
      nowPlaying: "nowPlaying",
      notesPacks: "notesPacks",
      waitingRoomPlaylist: "waitingRoomPlaylist",
      doorOpenedFor: "doorOpenedFor",
      announcedSession: "announcedSession",
    });
  });

  it("installFoundry() pose les globals attendus", () => {
    installFoundry();
    expect(game.world.title).toBe("Les Chroniques d'Eizh");
    expect(game.users).toHaveLength(5);
    expect(typeof Hooks.callAll).toBe("function");
    teardownFoundry();
    expect(globalThis.game).toBeUndefined();
  });
});
