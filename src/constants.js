/** Identifiant du module, tel qu'il est déclaré dans `module.json`. */
export const MODULE_ID = "fq-cosmetic-features";

/**
 * La bibliothèque de cartes d'un joueur, telle que fq-card-engine la pose :
 * un document `Cards` dont `system.fq` porte le type et le propriétaire.
 * Les valeurs sont reprises ici plutôt qu'importées — ce module ne dépend pas
 * de fq-card-engine, et le bouton ne paraît que si le document existe.
 *
 * @type {string}
 */
export const SPELLBOOK_TYPE = "SPELLBOOK";

/**
 * Le deck du joueur, que la fenêtre de la bibliothèque exige pour s'ouvrir.
 *
 * @type {string}
 */
export const DECK_TYPE = "DECK";

/** Clés des réglages du module. */
export const SETTINGS = {
  waitingRoom: "waitingRoom",
  waitingRoomAccess: "waitingRoomAccess",
  sessionMusic: "sessionMusic",
  gmCountdown: "gmCountdown",
  nowPlaying: "nowPlaying",
  notesPacks: "notesPacks",
  waitingRoomPlaylist: "waitingRoomPlaylist",
  doorOpenedFor: "doorOpenedFor",
  announcedSession: "announcedSession"
};
