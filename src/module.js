import {MODULE_ID} from "./constants.js";
import {WaitingRoom} from "./waiting-room.js";

Hooks.once("init", () => {
  WaitingRoom.registerSettings();
});

/**
 * API publique du module : les macros s'exécutent sans `import` et passent par
 * ici. `game.modules.get("fq-cosmetic-features").api.waitingRoom.openDoor()`
 * ouvre la porte à tout le monde avant l'heure.
 */
Hooks.once("setup", () => {
  // Les compendiums n'existent qu'à partir d'ici : leurs cases à cocher ne
  // peuvent pas être posées à l'`init`.
  WaitingRoom.registerWorldSettings();

  const module = game.modules.get(MODULE_ID);
  if (module) module.api = {waitingRoom: WaitingRoom};
});

Hooks.once("ready", () => {
  WaitingRoom.autoShow();
  WaitingRoom.armSessionStart();
});
