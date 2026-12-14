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
  WaitingRoom.checkSession({initial: true});

  // Changer l'heure de la séance n'émet aucun hook : la fermeture de la
  // fenêtre de configuration est le premier moment sûr pour s'en apercevoir,
  // le client du MJ ayant alors reçu la réponse du serveur.
  Hooks.on("closeWorldConfig", () => WaitingRoom.checkSession());
});
