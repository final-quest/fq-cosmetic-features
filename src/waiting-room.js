import {DECK_TYPE, MODULE_ID, SETTINGS, SPELLBOOK_TYPE} from "./constants.js";

/**
 * La salle d'attente : un voile plein écran qui tient les joueurs à la porte
 * jusqu'à l'heure de la séance, en leur montrant qui est déjà arrivé.
 *
 * L'heure de la séance n'est pas un réglage du module : c'est `nextSession`,
 * le champ que Foundry porte déjà sur le monde (Paramètres → Configuration du
 * monde). Le MJ change la date là, la salle d'attente suit.
 *
 * Le MJ n'est jamais retenu. Il peut ouvrir la porte en avance par
 * `openDoor()` : la valeur du réglage `doorOpenedFor` change, et son `onChange`
 * est rejoué par Foundry sur chaque client connecté, ce qui ferme le voile chez
 * tout le monde sans qu'un socket soit nécessaire.
 */
export class WaitingRoom {
  /** Le voile, tant qu'il est à l'écran. @type {HTMLElement|null} */
  static #element = null;

  /** Le `setInterval` qui bat la seconde. @type {number|null} */
  static #ticker = null;

  /** L'heure que ce client attend. @type {Date|null} */
  static #target = null;

  /** Les hooks posés le temps de l'attente. @type {Array<[string, number]>} */
  static #hooks = [];

  /** Le garde qui retient le clavier. @type {((event: KeyboardEvent) => void)|null} */
  static #keyGuard = null;

  /** Le repère du MJ, tant qu'il est à l'écran. @type {HTMLElement|null} */
  static #badge = null;

  /** La seconde qui bat pour le repère. @type {number|null} */
  static #badgeTicker = null;

  /** Le minuteur du MJ jusqu'au début de la séance. @type {number|null} */
  static #sessionTimer = null;

  /** La veille du MJ sur l'heure de la séance. @type {number|null} */
  static #sessionWatch = null;

  /** L'heure pour laquelle le MJ a armé, même sans minuteur. @type {number|null} */
  static #armedFor = null;

  /** La table attend-elle ? `null` tant que le MJ ne l'a pas constaté. @type {boolean|null} */
  static #waitingState = null;

  /** Tous les combien le MJ relit l'heure de la séance. @type {number} */
  static #WATCH_INTERVAL = 30000;

  /** Le volume de la musique quand Foundry n'en dit rien. @type {number} */
  static #DEFAULT_VOLUME = 0.5;

  /** Le volume d'avant la coupure, pour le rétablir. @type {number} */
  static #mutedFrom = this.#DEFAULT_VOLUME;

  /**
   * Le voile est-il à l'écran ?
   *
   * @returns {boolean}
   */
  static get isOpen() {
    return !!this.#element;
  }

  /**
   * L'heure de la prochaine séance, telle que le monde la porte.
   *
   * @returns {Date|null} La date, ou `null` si le monde n'en annonce aucune.
   */
  static get nextSession() {
    const raw = this.stamp;
    if (!raw) return null;
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  /**
   * L'heure de la séance telle qu'elle vaut pour ce client, en ISO.
   *
   * Changer la configuration du monde n'envoie rien aux autres clients : le
   * serveur répond au seul MJ, qui met son `game.world` à jour dans son coin.
   * Les joueurs en restent donc à la valeur de leur chargement, et c'est le MJ
   * qui leur annonce la nouvelle par un réglage du monde.
   *
   * @type {string}
   */
  static get stamp() {
    if (game.user?.isGM) return this.#worldStamp;
    return this.#setting(SETTINGS.announcedSession, "") || this.#worldStamp;
  }

  /**
   * L'heure que le monde porte, telle que le serveur l'a donnée à ce client.
   *
   * @type {string}
   */
  static get #worldStamp() {
    return game.world?.nextSession ?? "";
  }

  /**
   * Un réglage du module, à l'abri de l'ordre de chargement : Foundry lève sur
   * un réglage qui n'est pas encore enregistré, et les nôtres ne le sont qu'à
   * l'`init` ou au `setup`.
   *
   * @param {string} key      - La clé du réglage.
   * @param {*}      fallback - Ce qu'il vaut avant d'exister.
   *
   * @returns {*}
   */
  static #setting(key, fallback) {
    try {
      return game.settings.get(MODULE_ID, key) ?? fallback;
    } catch {
      return fallback;
    }
  }

  /**
   * Enregistre les réglages du module. À appeler au hook `init`.
   *
   * - `waitingRoom` : l'interrupteur de la fonctionnalité, actif par défaut.
   * - `doorOpenedFor` : l'heure de séance pour laquelle le MJ a déjà ouvert la
   *   porte. Hors écran de configuration. Comparée à `nextSession`, elle se
   *   périme d'elle-même dès que le MJ programme la séance suivante.
   *
   * @returns {void}
   */
  static registerSettings() {
    game.settings.register(MODULE_ID, SETTINGS.waitingRoom, {
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      name: "FQCOSM.settings.waitingRoom.name",
      hint: "FQCOSM.settings.waitingRoom.hint",
      // Décocher lève le voile, cocher le repose : la bascule vaut dans les
      // deux sens, et pour les joueurs déjà connectés.
      onChange: () => WaitingRoom.checkSession()
    });

    game.settings.register(MODULE_ID, SETTINGS.waitingRoomAccess, {
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      name: "FQCOSM.settings.waitingRoomAccess.name",
      hint: "FQCOSM.settings.waitingRoomAccess.hint",
      onChange: () => WaitingRoom.refreshActions()
    });

    game.settings.register(MODULE_ID, SETTINGS.sessionMusic, {
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      name: "FQCOSM.settings.sessionMusic.name",
      hint: "FQCOSM.settings.sessionMusic.hint",
      onChange: () => WaitingRoom.armSessionStart()
    });

    game.settings.register(MODULE_ID, SETTINGS.gmCountdown, {
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      name: "FQCOSM.settings.gmCountdown.name",
      hint: "FQCOSM.settings.gmCountdown.hint",
      onChange: () => WaitingRoom.checkSession()
    });

    game.settings.register(MODULE_ID, SETTINGS.nowPlaying, {
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      name: "FQCOSM.settings.nowPlaying.name",
      hint: "FQCOSM.settings.nowPlaying.hint",
      // Le lecteur paraît et s'efface sans toucher au reste du voile : il
      // suffit de le repeindre.
      onChange: () => WaitingRoom.refreshNowPlaying()
    });

    game.settings.register(MODULE_ID, SETTINGS.announcedSession, {
      scope: "world",
      config: false,
      type: String,
      default: "",
      // L'annonce est faite pour les autres : le MJ en est la source, et se
      // rappeler ici sur sa propre écriture tournerait en rond.
      onChange: () => {
        if (!game.user?.isGM) WaitingRoom.checkSession();
      }
    });

    game.settings.register(MODULE_ID, SETTINGS.doorOpenedFor, {
      scope: "world",
      config: false,
      type: String,
      default: "",
      onChange: () => WaitingRoom.checkSession()
    });
  }

  /**
   * Pose le voile.
   *
   * @param {object} [options]
   * @param {Date}   [options.until] - L'heure attendue. Par défaut celle du
   *                                   monde, ou dans une heure à défaut : de
   *                                   quoi regarder l'écran sans programmer
   *                                   de séance.
   *
   * @returns {void}
   */
  static show({until} = {}) {
    const target = until instanceof Date && !Number.isNaN(until.getTime())
      ? until
      : this.nextSession ?? new Date(Date.now() + 3600000);
    this.#target = target;

    if (!this.#element) this.#mount();
    this.#paintCountdown();
    this.#paintGuests();
    this.#paintActions();
    this.#paintNowPlaying();
  }

  /**
   * Pose le voile dans la page et tout ce qui le tient en vie : la liste qui
   * se met à jour, le garde du clavier, la seconde qui bat.
   *
   * @returns {void}
   */
  static #mount() {
    const element = this.#build();
    this.#element = element;
    document.body.append(element);

    // La liste se tient à jour d'elle-même : quelqu'un arrive, se renomme,
    // change d'avatar.
    for (const hook of ["userConnected", "updateUser"]) {
      this.#hooks.push([hook, Hooks.on(hook, () => this.#paintGuests())]);
    }

    // Le lecteur suit lui aussi : qu'un son démarre, s'arrête ou laisse la
    // place au suivant, c'est une mise à jour de document, que le serveur
    // porte à chaque client. Rien à interroger, rien à sonder.
    for (const hook of ["updatePlaylist", "deletePlaylist",
      "createPlaylistSound", "updatePlaylistSound", "deletePlaylistSound"]) {
      this.#hooks.push([hook, Hooks.on(hook, () => this.#paintNowPlaying())]);
    }

    // Le volume est celui de Foundry : changé ailleurs, le curseur suit.
    this.#hooks.push(["globalPlaylistVolumeChanged",
      Hooks.on("globalPlaylistVolumeChanged", () => this.#paintVolume())]);

    // Un navigateur ne joue rien avant un premier geste de l'utilisateur. Tant
    // qu'il se tait, le lecteur le dit plutôt que de laisser croire au silence
    // de la table ; au premier clic, il se repeint.
    game.audio?.unlock?.then(() => this.#paintNowPlaying());

    // Le voile arrête les clics, mais pas les raccourcis clavier de Foundry,
    // qui ouvriraient des fenêtres derrière lui. On les retient en amont de
    // `document`, sans jamais toucher au comportement du navigateur : F5 et
    // les outils de développement restent intacts.
    this.#keyGuard = event => {
      // Ce qui part d'une fenêtre Foundry la regarde : une fiche ouverte depuis
      // le voile doit rester utilisable, barre de recherche comprise.
      if (event.target?.closest?.(".application, .app, dialog")) return;
      event.stopPropagation();
    };
    window.addEventListener("keydown", this.#keyGuard, {capture: true});

    this.#ticker = window.setInterval(() => this.#tick(), 1000);
    requestAnimationFrame(() => element.classList.add("fq-wr-visible"));
  }

  /**
   * Retire le voile et tout ce qu'il a posé.
   *
   * @param {object}  [options]
   * @param {boolean} [options.animate=true] - Fondre la sortie.
   *
   * @returns {void}
   */
  static close({animate = true} = {}) {
    const element = this.#element;
    if (!element) return;

    this.#element = null;
    this.#target = null;

    if (this.#ticker) {
      window.clearInterval(this.#ticker);
      this.#ticker = null;
    }
    for (const [hook, id] of this.#hooks) Hooks.off(hook, id);
    this.#hooks = [];
    if (this.#keyGuard) {
      window.removeEventListener("keydown", this.#keyGuard, {capture: true});
      this.#keyGuard = null;
    }

    if (!animate) {
      element.remove();
      return;
    }
    element.classList.remove("fq-wr-visible");
    element.addEventListener("transitionend", () => element.remove(), {once: true});
    // Filet : si la transition n'a pas lieu (onglet en arrière-plan,
    // animations désactivées), le voile part quand même.
    window.setTimeout(() => element.remove(), 1500);
  }

  /**
   * Ouvre la porte à tout le monde, sans attendre l'heure.
   *
   * Point d'entrée des macros :
   * `game.modules.get("fq-cosmetic-features").api.waitingRoom.openDoor()`
   *
   * @returns {Promise<void>}
   */
  static async openDoor() {
    if (!game.user.isGM) {
      ui.notifications.warn(game.i18n.localize("FQCOSM.waitingRoom.gmOnly"));
      return;
    }
    // `diff: false` : sans lui, rouvrir la porte pour la même séance ne
    // modifierait pas le document et aucun client ne serait rappelé.
    await game.settings.set(MODULE_ID, SETTINGS.doorOpenedFor, this.#worldStamp, {diff: false});

    // La séance commence maintenant : l'attente tombe, et avec elle le
    // minuteur et l'ambiance qui l'accompagnait.
    await this.checkSession();

    ui.notifications.info(game.i18n.localize("FQCOSM.waitingRoom.doorOpened"));
  }

  /**
   * Repeint la barre d'accès du voile, s'il est à l'écran. Appelée quand le MJ
   * bascule le réglage en cours de séance.
   *
   * @returns {void}
   */
  static refreshActions() {
    // Le panneau se replie : ce qu'il montre dépend des réglages qui viennent
    // de changer, et il se rouvrira à jour.
    const panel = this.#element?.querySelector(".fq-wr-notes");
    if (panel) {
      panel.hidden = true;
      panel.replaceChildren();
    }

    this.#paintActions();
  }

  /**
   * Pose les réglages dont les choix sont des documents du monde : les
   * compendiums versés aux notes, et la playlist de la salle d'attente. À
   * appeler au hook `setup` — ni `game.packs` ni `game.playlists` n'existent
   * encore à l'`init`.
   *
   * @returns {void}
   */
  static registerWorldSettings() {
    const fields = foundry.data.fields;
    const choices = {};
    for (const pack of this.#allJournalPacks()) choices[pack.collection] = pack.title;

    game.settings.register(MODULE_ID, SETTINGS.notesPacks, {
      name: "FQCOSM.settings.notesPacks.name",
      hint: "FQCOSM.settings.notesPacks.hint",
      scope: "world",
      config: true,
      // Un SetField dont l'élément porte des choix : Foundry en fait une liste
      // à choix multiples dans la fenêtre des réglages.
      type: new fields.SetField(new fields.StringField({choices}), {initial: []}),
      default: [],
      onChange: () => WaitingRoom.refreshActions()
    });

    const playlists = {"": game.i18n.localize("FQCOSM.settings.waitingRoomPlaylist.none")};
    for (const playlist of game.playlists ?? []) playlists[playlist.id] = playlist.name;

    game.settings.register(MODULE_ID, SETTINGS.waitingRoomPlaylist, {
      name: "FQCOSM.settings.waitingRoomPlaylist.name",
      hint: "FQCOSM.settings.waitingRoomPlaylist.hint",
      scope: "world",
      config: true,
      type: String,
      choices: playlists,
      default: "",
      // Changer de playlist en pleine attente doit s'entendre aussitôt :
      // réarmer le minuteur n'y suffirait pas.
      onChange: () => {
        if (WaitingRoom.isWaiting) WaitingRoom.startWaitingMusic();
      }
    });
  }

  /**
   * Côté MJ : arme le début de la séance. À l'heure dite, la musique de la
   * scène active démarre pour toute la table. Indépendant du voile — le MJ ne
   * patiente pas, mais c'est lui qui a la main sur les playlists.
   *
   * @returns {void}
   */
  static armSessionStart() {
    this.#clearSessionTimer();
    if (!game.user.isGM) return;

    const next = this.nextSession;
    // Retenue même quand aucun minuteur ne suit : c'est à cette valeur que la
    // veille compare pour savoir si le MJ a déplacé la séance depuis.
    this.#armedFor = next?.getTime() ?? null;
    // La veille tourne pour tout MJ : elle sert aussi à rendre la main à
    // l'ambiance d'attente, que la musique de séance soit demandée ou non.
    this.#watchSessionDate();

    // Porte ouverte : la séance a commencé, plus rien à attendre.
    if (this.#doorIsOpen()) return;
    if (!game.settings.get(MODULE_ID, SETTINGS.sessionMusic)) return;
    if (!next) return;

    const delay = this.#armedFor - Date.now();
    // Au-delà de ~24,8 jours, le délai déborde l'entier signé de setTimeout,
    // qui se déclencherait alors sur-le-champ. Une séance si lointaine attendra
    // la prochaine connexion du MJ.
    if (delay <= 0 || delay > 2147483647) return;

    this.#sessionTimer = window.setTimeout(() => {
      this.#sessionTimer = null;
      this.checkSession();
    }, delay);
  }

  /**
   * Lance la musique de la scène active : le son qu'elle désigne s'il y en a
   * un, sa playlist entière sinon. Sans scène active, sans playlist, ou chez un
   * joueur, ne fait rien.
   *
   * Le son désigné est lancé PAR SA PLAYLIST, et non par une écriture directe
   * sur le son. Chez un client dont l'audio dort encore — personne n'a touché
   * sa page depuis le chargement — la mise à jour d'un son de playlist le fait
   * tenter de se créer séance tenante, ce que Foundry refuse en levant une
   * erreur, qui interrompt au passage le traitement de la mise à jour reçue.
   * La playlist, elle, ne synchronise ses sons qu'une fois l'audio déverrouillé
   * (cf. `Playlist#_onUpdate`) : la musique attend alors le premier geste de ce
   * client au lieu de lui coûter une erreur. Foundry ne désignant un son que
   * dans la playlist de la scène, l'un ne va jamais sans l'autre.
   *
   * @returns {Promise<void>}
   */
  static async startSessionMusic() {
    if (!game.user.isGM) return;
    if (!game.settings.get(MODULE_ID, SETTINGS.sessionMusic)) return;

    const {playlist, playlistSound} = game.scenes?.active ?? {};
    if (!playlist && !playlistSound) {
      // Le silence ne doit pas passer pour une panne : ou bien la scène active
      // n'a pas de musique, ou bien aucune scène n'est activée. Rien à jouer
      // veut dire rien à couper non plus : la table garde son ambiance.
      ui.notifications.info(game.i18n.localize("FQCOSM.waitingRoom.noSessionMusic"));
      return;
    }

    // La séance part d'un silence : ce qui traînait d'une autre ambiance
    // s'arrête. La playlist de la scène est épargnée — l'arrêter pour la
    // relancer aussitôt ne ferait qu'un hoquet.
    await this.#stopOtherMusic(playlist);

    if (playlistSound) await playlist.playSound(playlistSound);
    else await playlist.playAll();
  }

  /**
   * Arrête toute musique en cours, hors la playlist épargnée.
   *
   * @param {object} [keep] - La playlist à laisser tranquille.
   *
   * @returns {Promise<void>}
   */
  static async #stopOtherMusic(keep) {
    const sounding = (game.playlists ?? []).filter(playlist => {
      if (keep && (playlist.id === keep.id)) return false;
      // Une playlist peut être à l'arrêt alors qu'un de ses sons joue encore.
      return playlist.playing || (playlist.sounds ?? []).some(sound => sound.playing);
    });

    // Rien ne lie ces arrêts les uns aux autres : les enchaîner ne ferait
    // qu'allonger le silence d'autant d'allers-retours.
    await Promise.all(sounding.map(playlist => playlist.stopAll()));
  }

  /**
   * Foundry n'annonce par aucun hook que l'heure de la séance a changé dans la
   * configuration du monde. Le MJ la relit donc de loin en loin : sans cela,
   * une heure posée ou déplacée après le chargement n'armerait jamais rien.
   *
   * @returns {void}
   */
  static #watchSessionDate() {
    if (this.#sessionWatch !== null) return;

    this.#sessionWatch = window.setInterval(() => {
      const next = this.nextSession?.getTime() ?? null;
      if (next === this.#armedFor) return;

      // La séance a bougé : filet, pour l'heure changée autrement que par la
      // fenêtre de configuration.
      this.checkSession();
    }, this.#WATCH_INTERVAL);
  }

  /**
   * La porte a-t-elle été ouverte pour la séance en cours d'attente ?
   *
   * @returns {boolean}
   */
  static #doorIsOpen() {
    return this.#setting(SETTINGS.doorOpenedFor, "") === this.stamp;
  }

  /**
   * Porte l'heure de la séance à la connaissance des joueurs. Un réglage du
   * monde est le seul chemin : ce module n'ouvre pas de socket.
   *
   * @returns {Promise<void>}
   */
  static async announceSession() {
    if (!game.user.isGM) return;
    await game.settings.set(MODULE_ID, SETTINGS.announcedSession, this.#worldStamp);
  }

  /**
   * La table est-elle en attente ? Une séance à venir, et la porte encore
   * fermée.
   *
   * @type {boolean}
   */
  static get isWaiting() {
    const next = this.nextSession;
    return Boolean(next && (next.getTime() > Date.now()) && !this.#doorIsOpen());
  }

  /**
   * Fait le point : réarme, porte l'heure aux joueurs, et change d'ambiance
   * quand la table passe de l'attente à la séance ou l'inverse. C'est le seul
   * chemin — connexion, fenêtre de configuration refermée, veille, échéance et
   * ouverture de porte y mènent tous.
   *
   * @param {object}  [options]
   * @param {boolean} [options.initial] - L'appel vient de la connexion. Une
   *   séance déjà commencée garde alors l'ambiance que le MJ lui a donnée, et
   *   c'est le seul moment où il est prévenu que ses joueurs patientent.
   *
   * @returns {Promise<void>}
   */
  static async checkSession({initial = false} = {}) {
    this.armSessionStart();

    const waiting = this.isWaiting;
    const enabled = this.#setting(SETTINGS.waitingRoom, true);

    // Le voile suit l'attente, dans un sens comme dans l'autre. Le MJ n'est
    // jamais retenu — et s'il se l'est posé à la main, il le perd dès que la
    // table cesse d'attendre.
    if (waiting && enabled && !game.user.isGM) this.show({until: this.nextSession});
    else this.close();

    // Le MJ ne voit pas le voile : le repère est tout ce qui lui dit l'heure.
    this.#syncBadge();

    if (!game.user.isGM) return;

    // Le MJ ne patiente pas, mais c'est lui qui porte l'heure aux autres et
    // qui a la main sur les playlists. L'état est noté avant le moindre
    // `await` : d'autres réglages rappellent ce même point par leur
    // `onChange`, et un passage réentrant ne doit rien rejouer.
    const changed = this.#waitingState !== waiting;
    this.#waitingState = waiting;

    if (initial && waiting && enabled) {
      ui.notifications.info(game.i18n.format("FQCOSM.waitingRoom.gmNotice", {
        when: this.#formatDate(this.nextSession)
      }));
    }

    await this.announceSession();
    if (!changed) return;

    if (waiting) await this.startWaitingMusic();
    // Se connecter alors que la séance a déjà commencé ne relance rien : un
    // rechargement ne doit pas écraser ce que le MJ écoute.
    else if (!initial) await this.startSessionMusic();
  }

  /**
   * Remet l'ambiance de la salle d'attente, le reste coupé comme au début de
   * la séance. Sans playlist choisie, le module ne touche à rien.
   *
   * @returns {Promise<void>}
   */
  static async startWaitingMusic() {
    if (!game.user.isGM) return;

    const playlist = this.#waitingPlaylist();
    if (!playlist) return;

    await this.#stopOtherMusic(playlist);
    if (!playlist.playing) await playlist.playAll();
  }

  /**
   * La playlist que le MJ a choisie pour l'attente.
   *
   * @returns {object|null}
   */
  static #waitingPlaylist() {
    const id = this.#setting(SETTINGS.waitingRoomPlaylist, "");
    return id ? (game.playlists?.get(id) ?? null) : null;
  }

  /**
   * Arrête le minuteur et la veille : plus rien n'attend la séance.
   *
   * @returns {void}
   */
  static disarmSessionStart() {
    this.#clearBadge();
    this.#clearSessionTimer();
    window.clearInterval(this.#sessionWatch);
    this.#sessionWatch = null;
    this.#armedFor = null;
    this.#waitingState = null;
  }

  /**
   * Oublie le seul minuteur, la veille restant en place.
   *
   * @returns {void}
   */
  static #clearSessionTimer() {
    window.clearTimeout(this.#sessionTimer);
    this.#sessionTimer = null;
  }

  /* -------------------------------------------- */
  /*  Rendu                                       */
  /* -------------------------------------------- */

  /**
   * Construit le voile. Le texte qui vient des données (titre du monde, noms)
   * est posé en `textContent`, jamais en HTML.
   *
   * @returns {HTMLElement}
   */
  static #build() {
    const element = document.createElement("div");
    element.id = "fq-waiting-room";
    element.className = "fq-waiting-room";
    element.innerHTML = `
            <div class="fq-wr-backdrop"></div>
            <section class="fq-wr-panel" role="dialog" aria-modal="true" aria-labelledby="fq-wr-title">
                <header class="fq-wr-header">
                    <h1 class="fq-wr-title" id="fq-wr-title"></h1>
                    <p class="fq-wr-lead"></p>
                </header>
                <div class="fq-wr-countdown"></div>
                <p class="fq-wr-when"></p>
                <section class="fq-wr-table">
                    <h2 class="fq-wr-table-title">
                        <span class="fq-wr-table-label"></span>
                        <span class="fq-wr-table-count"></span>
                    </h2>
                    <ul class="fq-wr-guests"></ul>
                </section>
                <nav class="fq-wr-actions"></nav>
                <section class="fq-wr-notes" hidden></section>
                <footer class="fq-wr-footer"></footer>
            </section>
            <aside class="fq-wr-music" hidden>
                <div class="fq-wr-music-row">
                    <span class="fq-wr-music-bars" aria-hidden="true"><i></i><i></i><i></i></span>
                    <span class="fq-wr-music-now">
                        <span class="fq-wr-music-track"></span>
                        <span class="fq-wr-music-source"></span>
                    </span>
                </div>
                <div class="fq-wr-music-progress" hidden>
                    <div class="fq-wr-music-elapsed"></div>
                </div>
                <div class="fq-wr-music-sound">
                    <button type="button" class="fq-wr-music-mute">
                        <i class="fa-solid fa-volume-high" aria-hidden="true"></i>
                    </button>
                    <input type="range" class="fq-wr-music-volume" min="0" max="1" step="0.05">
                </div>
            </aside>`;

    element.querySelector(".fq-wr-title").textContent = game.world?.title ?? "";
    element.querySelector(".fq-wr-lead").textContent = game.i18n.localize("FQCOSM.waitingRoom.lead");
    element.querySelector(".fq-wr-table-label").textContent = game.i18n.localize("FQCOSM.waitingRoom.table");
    element.querySelector(".fq-wr-footer").textContent = game.i18n.localize("FQCOSM.waitingRoom.footer");

    // Le lecteur : le voile cache le répertoire des playlists, et le joueur n'y
    // aurait de toute façon pas la main. Ces deux commandes-ci ne valent que
    // pour son casque — le réglage de volume de Foundry est propre à chaque
    // client, et la table n'en entend rien.
    const music = element.querySelector(".fq-wr-music");
    music.setAttribute("aria-label", game.i18n.localize("FQCOSM.waitingRoom.nowPlaying"));

    const volume = element.querySelector(".fq-wr-music-volume");
    volume.setAttribute("aria-label", game.i18n.localize("FQCOSM.waitingRoom.volume"));
    volume.addEventListener("input", event => this.#setMusicVolume(event.target.value));

    element.querySelector(".fq-wr-music-mute")
      .addEventListener("click", () => this.#toggleMute());

    // Le décor de la page de connexion, repris derrière le voile.
    const background = game.world?.background;
    if (background) {
      const src = /^https?:\/\//.test(background)
        ? background
        : foundry.utils.getRoute(background);
      element.querySelector(".fq-wr-backdrop").style.backgroundImage = `url("${this.#encodePath(src)}")`;
    }

    return element;
  }

  /**
   * Prépare un chemin pour une url() CSS, sans l'échapper deux fois.
   *
   * Foundry rend déjà échappés les chemins de son sélecteur de fichiers : une
   * image nommée « Monde de Eizh.jpg » y arrive en « Monde%20de%20Eizh.jpg ».
   * La repasser à encodeURI donnerait « %2520 », et le serveur refuserait la
   * requête. On ne touche donc qu'aux chemins encore bruts.
   *
   * @param {string} path - Le chemin tel que le monde le donne.
   *
   * @returns {string}
   */
  static #encodePath(path) {
    return /%[0-9A-Fa-f]{2}/.test(path) ? path : encodeURI(path);
  }

  /**
   * Bat la seconde : repeint le décompte, et ouvre la porte à zéro.
   *
   * @returns {void}
   */
  static #tick() {
    if (!this.#element || !this.#target) return;
    if (this.#target.getTime() - Date.now() <= 0) {
      this.close();
      return;
    }
    this.#paintCountdown();
    this.#paintProgress();
  }

  /**
   * Repeint le décompte. Les jours ne s'affichent que s'il en reste, et les
   * heures que si la séance n'est pas dans l'heure.
   *
   * @returns {void}
   */
  static #paintCountdown() {
    const countdown = this.#element?.querySelector(".fq-wr-countdown");
    if (!countdown || !this.#target) return;

    const {days, hours, minutes, seconds} = this.#split(this.#target);

    const units = [];
    if (days > 0) units.push([String(days), "days"]);
    if (days > 0 || hours > 0) units.push([String(hours).padStart(2, "0"), "hours"]);
    units.push([String(minutes).padStart(2, "0"), "minutes"]);
    units.push([String(seconds).padStart(2, "0"), "seconds"]);

    countdown.replaceChildren(...units.map(([value, unit]) => {
      const cell = document.createElement("span");
      cell.className = "fq-wr-unit";

      const figure = document.createElement("span");
      figure.className = "fq-wr-value";
      figure.textContent = value;

      const label = document.createElement("span");
      label.className = "fq-wr-unit-label";
      label.textContent = game.i18n.localize(`FQCOSM.waitingRoom.units.${unit}`);

      cell.append(figure, label);
      return cell;
    }));

    const when = this.#element.querySelector(".fq-wr-when");
    if (when) when.textContent = this.#formatDate(this.#target);
  }

  /**
   * Repeint la table : qui est déjà là, qui manque encore. Les présents
   * d'abord, puis l'ordre alphabétique.
   *
   * @returns {void}
   */
  static #paintGuests() {
    const list = this.#element?.querySelector(".fq-wr-guests");
    if (!list) return;

    const users = game.users
      .filter(user => user.role > CONST.USER_ROLES.NONE)
      .sort((a, b) => (Number(b.active) - Number(a.active)) || a.name.localeCompare(b.name));

    list.replaceChildren(...users.map(user => {
      const item = document.createElement("li");
      item.className = user.active ? "fq-wr-guest fq-wr-here" : "fq-wr-guest";
      item.dataset.userId = user.id;
      item.setAttribute("aria-label", game.i18n.format(
        user.active ? "FQCOSM.waitingRoom.present" : "FQCOSM.waitingRoom.absent",
        {name: user.name}
      ));

      const avatar = document.createElement("img");
      avatar.className = "fq-wr-avatar";
      avatar.src = user.avatar || CONST.DEFAULT_TOKEN;
      avatar.alt = "";
      const color = user.color?.css ?? user.color;
      if (color) avatar.style.borderColor = String(color);

      const name = document.createElement("span");
      name.className = "fq-wr-guest-name";
      name.textContent = user.name;

      item.append(avatar, name);

      if (user.isGM) {
        const crown = document.createElement("i");
        crown.className = "fa-solid fa-crown fq-wr-crown";
        crown.setAttribute("aria-hidden", "true");
        item.append(crown);
      }

      return item;
    }));

    const count = this.#element.querySelector(".fq-wr-table-count");
    if (count) count.textContent = `${users.filter(user => user.active).length} / ${users.length}`;
  }

  /**
   * Repeint la barre d'accès : ce que le joueur peut consulter en patientant.
   * Chaque bouton n'apparaît que s'il mène quelque part.
   *
   * @returns {void}
   */
  static #paintActions() {
    const actions = this.#element?.querySelector(".fq-wr-actions");
    if (!actions) return;

    actions.replaceChildren();
    if (!game.settings.get(MODULE_ID, SETTINGS.waitingRoomAccess)) return;

    // La fiche du personnage assigné à cet utilisateur.
    const character = game.user.character;
    if (character) {
      actions.append(this.#actionButton("fa-id-badge", "FQCOSM.waitingRoom.openSheet",
        () => character.sheet?.render({force: true})));
    }

    // Les notes, dépliées dans le voile. Le répertoire de Foundry ne montrerait
    // que les entrées du monde : l'essentiel des notes d'une campagne vit dans
    // des compendiums, qu'il faut donc réunir ici avec elles.
    if (this.#hasNotes()) {
      actions.append(this.#actionButton("fa-book-open", "FQCOSM.waitingRoom.openNotes",
        () => this.toggleNotes()));
    }

    // La bibliothèque de cartes, quand fq-card-engine en tient une pour ce
    // joueur.
    if (this.#hasSpellbook()) {
      actions.append(this.#actionButton("fa-wand-sparkles", "FQCOSM.waitingRoom.openSpellbook",
        () => this.openSpellbook()));
    }
  }

  /**
   * Le document `Cards` d'un type FQ donné appartenant à ce joueur. Même
   * critère que fq-card-engine : propriétaire dans l'ownership, et un
   * `system.fq` qui porte le type et le propriétaire.
   *
   * @param {string} type - Le type FQ cherché.
   *
   * @returns {object|null}
   */
  static #fqCards(type) {
    return (game.cards ?? []).find(cards =>
      (cards.ownership?.[game.user.id] === 3)
      && (cards.system?.fq?.type === type)
      && (cards.system?.fq?.owner === game.user.id)) ?? null;
  }

  /**
   * Ce joueur a-t-il une bibliothèque à ouvrir ? La fenêtre de fq-card-engine
   * réclame aussi son deck : sans lui elle s'en tient à un avertissement, et
   * un bouton qui ne mène qu'à cela ne vaut pas mieux qu'un bouton absent.
   *
   * @returns {boolean}
   */
  static #hasSpellbook() {
    return Boolean(this.#fqCards(SPELLBOOK_TYPE) && this.#fqCards(DECK_TYPE));
  }

  /**
   * Ouvre la bibliothèque par la façade de fq-card-engine : c'est le geste que
   * le joueur connaît déjà. Sans elle, la fiche du document reste lisible.
   *
   * @returns {void}
   */
  static openSpellbook() {
    const engine = globalThis.FqCardEngineModule;
    if (typeof engine?.openSpellbook === "function") {
      engine.openSpellbook();
      return;
    }

    this.#fqCards(SPELLBOOK_TYPE)?.sheet?.render({force: true});
  }

  /**
   * Un bouton de la barre d'accès.
   *
   * @param {string}   icon    - La classe Font Awesome de l'icône.
   * @param {string}   key     - La clé de traduction du libellé.
   * @param {Function} onClick - Ce que le bouton ouvre.
   *
   * @returns {HTMLButtonElement}
   */
  static #actionButton(icon, key, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "fq-wr-action";

    const glyph = document.createElement("i");
    glyph.className = "fa-solid " + icon;
    glyph.setAttribute("aria-hidden", "true");

    const label = document.createElement("span");
    label.textContent = game.i18n.localize(key);

    button.append(glyph, label);
    button.addEventListener("click", onClick);
    return button;
  }

  /**
   * Y a-t-il quelque chose à lire ? Une entrée du monde visible, ou un
   * compendium de journaux ouvert à cet utilisateur.
   *
   * @returns {boolean}
   */
  static #hasNotes() {
    if (this.#worldEntries().length) return true;
    return this.#journalPacks().length > 0;
  }

  /**
   * Les entrées du monde que ce joueur peut lire.
   *
   * @returns {Array<object>}
   */
  static #worldEntries() {
    return (game.journal ?? []).filter(entry => entry.visible && this.#isReadable(entry));
  }

  /**
   * L'entrée a-t-elle une page que ce joueur peut lire ? Des modules rangent
   * leurs données dans une entrée du monde — Sequencer y met sa base d'effets,
   * ouverte à tous — puis la retirent du répertoire de Foundry par un hook de
   * rendu, que ce panneau ne traverse pas. Une entrée sans page lisible n'a de
   * toute façon rien à offrir.
   *
   * @param {object} entry - L'entrée de journal à examiner.
   *
   * @returns {boolean}
   */
  static #isReadable(entry) {
    return (entry.pages ?? []).some(page => page.visible);
  }

  /**
   * Les compendiums de journaux que cet utilisateur peut consulter.
   *
   * @returns {Array<object>}
   */
  static #journalPacks() {
    // Deux conditions, et la seconde n'est pas de confort : même si le MJ
    // retient un compendium par mégarde, les permissions de celui-ci décident
    // de ce que ce joueur-ci peut en voir.
    const chosen = this.#chosenPacks();
    return this.#allJournalPacks()
      .filter(pack => pack.visible && chosen.has(pack.collection));
  }

  /**
   * Tous les compendiums de journaux, choisis ou non : ce sont eux qui ont une
   * case dans les réglages.
   *
   * @returns {Array<object>}
   */
  static #allJournalPacks() {
    return (game.packs ?? []).filter(pack => pack.documentName === "JournalEntry");
  }

  /**
   * Les compendiums que le MJ a retenus, par identifiant.
   *
   * @returns {Set<string>}
   */
  static #chosenPacks() {
    return new Set(this.#setting(SETTINGS.notesPacks, []));
  }

  /**
   * Déplie ou replie le panneau des notes, qui est lui-même la mémoire de son
   * état. Il se remplit à chaque ouverture : le cache de Foundry sert les
   * index déjà lus, et le contenu suit les réglages du MJ.
   *
   * @returns {Promise<void>}
   */
  static async toggleNotes() {
    const panel = this.#element?.querySelector(".fq-wr-notes");
    if (!panel) return;

    panel.hidden = !panel.hidden;
    if (!panel.hidden) await this.#paintNotes(panel);
  }

  /**
   * Remplit le panneau : les entrées du monde d'abord, puis chaque compendium
   * sous son propre titre, et dans chacun les dossiers tels que le MJ les a
   * rangés. Chaque entrée ouvre sa fiche, qui s'affiche par-dessus le voile.
   *
   * @param {HTMLElement} panel - Le panneau à remplir.
   *
   * @returns {Promise<void>}
   */
  static async #paintNotes(panel) {
    const groups = [];

    const worldEntries = this.#worldEntries();
    if (worldEntries.length) {
      groups.push({
        title: game.i18n.localize("FQCOSM.waitingRoom.notesWorld"),
        entries: worldEntries.map(entry => ({
          name: entry.name,
          path: this.#folderPath(entry.folder),
          open: () => entry.sheet?.render({force: true})
        }))
      });
    }

    // Les compendiums ne s'attendent pas les uns les autres.
    const packs = this.#journalPacks();
    const indexes = await Promise.all(packs.map(pack => pack.getIndex()));
    packs.forEach((pack, rank) => {
      const entries = indexes[rank].map(entry => ({
        name: entry.name,
        // L'index ne retient du dossier que son identifiant ; les dossiers
        // eux-mêmes sont arrivés avec le monde, et n'ont rien à attendre.
        path: this.#folderPath(entry.folder, id => pack.folders?.get?.(id)),
        open: async () => (await pack.getDocument(entry._id))?.sheet?.render({force: true})
      }));
      if (entries.length) groups.push({title: pack.title, entries});
    });

    // Le voile a pu se lever pendant la lecture des index.
    if (!this.#element?.contains(panel)) return;

    panel.replaceChildren(...groups.map(group => {
      const section = document.createElement("section");
      section.className = "fq-wr-notes-group";

      const heading = document.createElement("h3");
      heading.className = "fq-wr-notes-title";
      heading.textContent = group.title;

      section.append(heading, this.#notesBranch(this.#notesTree(group.entries)));
      return section;
    }));
  }

  /**
   * Le chemin de dossiers d'une entrée, de la racine jusqu'à elle.
   *
   * Foundry parle ici deux langues : une entrée du monde tient son dossier en
   * document, l'index d'un compendium n'en garde que l'identifiant. On accepte
   * l'une comme l'autre, et `resolve` traduit les identifiants.
   *
   * @param {object|string|null} folder    - Le dossier de l'entrée, ou son identifiant.
   * @param {Function}           [resolve] - De quoi retrouver un dossier par son identifiant.
   *
   * @returns {Array<{id: string, name: string}>}
   */
  static #folderPath(folder, resolve = () => null) {
    const path = [];
    const seen = new Set();
    let current = typeof folder === "string" ? resolve(folder) : folder;

    // Un dossier mal rangé pourrait se tenir pour son propre aïeul : on ne
    // repasse jamais deux fois au même endroit.
    while (current?.id && !seen.has(current.id)) {
      seen.add(current.id);
      path.unshift({id: current.id, name: current.name ?? ""});
      current = typeof current.folder === "string" ? resolve(current.folder) : current.folder;
    }

    return path;
  }

  /**
   * Range des entrées dans l'arbre de leurs dossiers : chaque nœud garde ses
   * sous-dossiers par identifiant, et les entrées qui s'arrêtent là. Deux
   * dossiers de même nom restent donc deux dossiers.
   *
   * @param {Array<object>} entries - Les entrées, chacune avec son chemin.
   *
   * @returns {{name: string, folders: Map<string, object>, entries: Array<object>}}
   */
  static #notesTree(entries) {
    const root = {name: "", folders: new Map(), entries: []};

    for (const entry of entries) {
      const node = entry.path.reduce((parent, folder) => {
        if (!parent.folders.has(folder.id)) {
          parent.folders.set(folder.id, {name: folder.name, folders: new Map(), entries: []});
        }
        return parent.folders.get(folder.id);
      }, root);
      node.entries.push(entry);
    }

    return root;
  }

  /**
   * Une branche de l'arbre : ses dossiers d'abord, comme dans le répertoire de
   * Foundry, puis ses entrées, les uns et les autres par ordre alphabétique.
   * Un dossier est un `<details>` ouvert : il se replie d'un clic, et le
   * panneau n'a rien à retenir de cet état.
   *
   * @param {object} node - Le nœud à écrire.
   *
   * @returns {HTMLUListElement}
   */
  static #notesBranch(node) {
    const list = document.createElement("ul");
    list.className = "fq-wr-notes-list";
    const byName = (a, b) => a.name.localeCompare(b.name);

    list.append(...[...node.folders.values()].sort(byName).map(folder => {
      const item = document.createElement("li");
      item.className = "fq-wr-folder";

      const box = document.createElement("details");
      box.open = true;

      const summary = document.createElement("summary");
      summary.className = "fq-wr-folder-name";
      summary.textContent = folder.name;

      box.append(summary, this.#notesBranch(folder));
      item.append(box);
      return item;
    }));

    list.append(...[...node.entries].sort(byName).map(entry => {
      const item = document.createElement("li");

      const button = document.createElement("button");
      button.type = "button";
      button.className = "fq-wr-note";
      button.textContent = entry.name;
      button.addEventListener("click", entry.open);

      item.append(button);
      return item;
    }));

    return list;
  }

  /* -------------------------------------------- */
  /*  Ce que la table écoute                      */
  /* -------------------------------------------- */

  /**
   * Repeint le lecteur, s'il est à l'écran. Appelée quand le MJ bascule le
   * réglage en pleine attente.
   *
   * @returns {void}
   */
  static refreshNowPlaying() {
    this.#paintNowPlaying();
  }

  /**
   * Repeint le lecteur : le titre en cours, d'où il vient, et l'état du son.
   * Rien ne joue, ou le MJ n'en veut pas : la bande s'efface, sans laisser de
   * gouttière derrière elle.
   *
   * @returns {void}
   */
  static #paintNowPlaying() {
    const music = this.#element?.querySelector(".fq-wr-music");
    if (!music) return;

    const current = this.#setting(SETTINGS.nowPlaying, true) ? this.#playingSound() : null;
    music.hidden = !current;
    if (!current) return;

    music.querySelector(".fq-wr-music-track").textContent = current.sound.name ?? "";

    // Le navigateur attend un geste avant de jouer quoi que ce soit : le
    // joueur n'entend rien, et doit savoir que cela ne vient pas de la table.
    const locked = Boolean(game.audio?.locked);
    music.querySelector(".fq-wr-music-source").textContent = locked
      ? game.i18n.localize("FQCOSM.waitingRoom.audioLocked")
      : (current.playlist.name ?? "");

    this.#paintVolume();
    this.#paintProgress();
  }

  /**
   * Écrit l'état du son dans le lecteur : le curseur à sa place, l'icône selon
   * que le joueur s'entend ou non, et les barres figées quand il n'y a rien à
   * entendre.
   *
   * @returns {void}
   */
  static #paintVolume() {
    const music = this.#element?.querySelector(".fq-wr-music");
    if (!music) return;

    const volume = this.#musicVolume;
    const silent = (volume <= 0) || Boolean(game.audio?.locked);

    const slider = music.querySelector(".fq-wr-music-volume");
    if (slider) slider.value = String(volume);

    const button = music.querySelector(".fq-wr-music-mute");
    if (button) {
      const label = game.i18n.localize(volume > 0
        ? "FQCOSM.waitingRoom.mute"
        : "FQCOSM.waitingRoom.unmute");
      button.title = label;
      button.setAttribute("aria-label", label);
      button.querySelector("i").className = volume > 0
        ? "fa-solid fa-volume-high"
        : "fa-solid fa-volume-xmark";
    }

    music.classList.toggle("fq-wr-music-silent", silent);
  }

  /**
   * Avance la ligne du temps écoulé. La durée d'un son n'est connue qu'une fois
   * chargé, et le temps courant n'existe que pendant la lecture : tant que l'un
   * des deux manque, la ligne reste absente plutôt que figée à zéro.
   *
   * @returns {void}
   */
  static #paintProgress() {
    const music = this.#element?.querySelector(".fq-wr-music");
    if (!music || music.hidden) return;

    const line = music.querySelector(".fq-wr-music-progress");
    const elapsed = music.querySelector(".fq-wr-music-elapsed");
    if (!line || !elapsed) return;

    const sound = this.#playingSound()?.sound?.sound;
    const duration = sound?.duration;
    const time = sound?.currentTime;
    const known = Number.isFinite(duration) && (duration > 0) && Number.isFinite(time);

    line.hidden = !known;
    elapsed.style.width = known ? `${Math.min(100, (time / duration) * 100)}%` : "0%";
  }

  /**
   * Le son qui joue en ce moment, et la playlist dont il vient. L'ambiance de
   * l'attente passe devant : c'est elle que le voile accompagne, même si le MJ
   * laisse autre chose tourner à côté.
   *
   * @returns {{playlist: object, sound: object}|null}
   */
  static #playingSound() {
    const waiting = this.#waitingPlaylist();
    const playlists = [...(game.playlists ?? [])]
      .sort((a, b) => Number(b.id === waiting?.id) - Number(a.id === waiting?.id));

    for (const playlist of playlists) {
      const sound = (playlist.sounds ?? []).find(entry => entry.playing);
      if (sound) return {playlist, sound};
    }
    return null;
  }

  /**
   * Le volume de la musique sur ce client. C'est le réglage de Foundry
   * lui-même, de portée client : le joueur règle son casque, pas la table.
   *
   * @returns {number}
   */
  static get #musicVolume() {
    try {
      return game.settings.get("core", "globalPlaylistVolume") ?? this.#DEFAULT_VOLUME;
    } catch {
      return this.#DEFAULT_VOLUME;
    }
  }

  /**
   * Règle le volume de la musique sur ce client.
   *
   * @param {number|string} value - La valeur du curseur, entre 0 et 1.
   *
   * @returns {Promise<void>}
   */
  static async #setMusicVolume(value) {
    const volume = Math.min(1, Math.max(0, Number(value) || 0));
    try {
      await game.settings.set("core", "globalPlaylistVolume", volume);
    } catch {
      // Le réglage de Foundry n'existe pas : rien à régler, rien à signaler.
    }
    // Filet : Foundry émet bien son hook, mais le curseur ne doit pas dépendre
    // de lui pour refléter le geste qui vient d'être fait.
    this.#paintVolume();
  }

  /**
   * Coupe le son, ou le rétablit où il était. Une coupure n'efface pas le
   * volume choisi : le bouton le rend tel quel.
   *
   * @returns {Promise<void>}
   */
  static async #toggleMute() {
    const volume = this.#musicVolume;
    if (volume > 0) {
      this.#mutedFrom = volume;
      await this.#setMusicVolume(0);
      return;
    }
    await this.#setMusicVolume(this.#mutedFrom || this.#DEFAULT_VOLUME);
  }

  /**
   * Le temps qui reste avant une heure, découpé.
   *
   * @param {Date} target - L'heure visée.
   *
   * @returns {{days: number, hours: number, minutes: number, seconds: number}}
   */
  static #split(target) {
    const total = Math.max(0, Math.floor((target.getTime() - Date.now()) / 1000));
    return {
      days: Math.floor(total / 86400),
      hours: Math.floor((total % 86400) / 3600),
      minutes: Math.floor((total % 3600) / 60),
      seconds: total % 60
    };
  }

  /**
   * Met une date dans la langue de l'utilisateur, sans les secondes.
   *
   * @param {Date} date - La date à écrire.
   *
   * @returns {string}
   */
  static #formatDate(date) {
    return date.toLocaleString(game.i18n.lang, {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  /* -------------------------------------------- */
  /*  Le repère du MJ                             */
  /* -------------------------------------------- */

  /**
   * Pose ou retire le repère du MJ : l'heure de la séance dans un coin, en
   * tout petit. Il ne retient rien et n'intercepte aucun clic — le MJ garde
   * Foundry entier sous les doigts.
   *
   * @returns {void}
   */
  static #syncBadge() {
    const wanted = Boolean(game.user?.isGM)
      && this.isWaiting
      && this.#setting(SETTINGS.gmCountdown, true);

    if (!wanted) {
      this.#clearBadge();
      return;
    }

    if (!this.#badge) {
      const badge = document.createElement("div");
      badge.id = "fq-session-badge";
      badge.className = "fq-session-badge";

      const glyph = document.createElement("i");
      glyph.className = "fa-solid fa-hourglass-half";
      glyph.setAttribute("aria-hidden", "true");

      const value = document.createElement("span");
      value.className = "fq-session-value";

      badge.append(glyph, value);
      document.body.append(badge);

      this.#badge = badge;
      this.#badgeTicker = window.setInterval(() => this.#tickBadge(), 1000);
    }

    this.#paintBadge();
  }

  /**
   * Retire le repère et la seconde qui le tenait.
   *
   * @returns {void}
   */
  static #clearBadge() {
    window.clearInterval(this.#badgeTicker);
    this.#badgeTicker = null;
    this.#badge?.remove();
    this.#badge = null;
  }

  /**
   * Bat la seconde du repère, et rend la main au point de décision à l'heure
   * dite : sans minuteur de musique, c'est lui qui s'aperçoit de l'échéance.
   *
   * @returns {void}
   */
  static #tickBadge() {
    const next = this.nextSession;
    if (next && ((next.getTime() - Date.now()) > 0)) {
      this.#paintBadge();
      return;
    }
    this.checkSession();
  }

  /**
   * Écrit le temps qui reste dans le repère.
   *
   * @returns {void}
   */
  static #paintBadge() {
    const next = this.nextSession;
    if (!this.#badge || !next) return;

    const value = this.#badge.querySelector(".fq-session-value");
    if (value) value.textContent = this.#compact(next);
    this.#badge.title = game.i18n.format("FQCOSM.waitingRoom.gmBadge", {
      when: this.#formatDate(next)
    });
  }

  /**
   * Le temps restant en quelques caractères : les jours tant qu'il en reste,
   * les secondes dès que la séance est dans l'heure.
   *
   * @param {Date} target - L'heure visée.
   *
   * @returns {string}
   */
  static #compact(target) {
    const {days, hours, minutes, seconds} = this.#split(target);
    const pad = number => String(number).padStart(2, "0");

    if (days > 0) {
      const unit = game.i18n.localize("FQCOSM.waitingRoom.badgeDays");
      return `${days}${unit} ${pad(hours)}:${pad(minutes)}`;
    }
    if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
    return `${pad(minutes)}:${pad(seconds)}`;
  }
}
