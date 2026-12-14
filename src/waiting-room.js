import {DECK_TYPE, MODULE_ID, SETTINGS, SPELLBOOK_TYPE} from "./constants.js";

/** Avatar de repli, quand l'utilisateur n'en a pas. */
const DEFAULT_AVATAR = "icons/svg/mystery-man.svg";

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

  /** Le panneau des notes est-il déplié ? @type {boolean} */
  static #notesOpen = false;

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
    if (game.user?.isGM) return game.world?.nextSession ?? "";
    return this.#announced() || (game.world?.nextSession ?? "");
  }

  /**
   * L'heure que le MJ a annoncée, si elle l'a été.
   *
   * @returns {string}
   */
  static #announced() {
    try {
      return game.settings.get(MODULE_ID, SETTINGS.announcedSession) || "";
    } catch {
      // Les réglages ne sont posés qu'à l'`init`.
      return "";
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
      onChange: enabled => {
        if (!enabled) WaitingRoom.close();
      }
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

    game.settings.register(MODULE_ID, SETTINGS.announcedSession, {
      scope: "world",
      config: false,
      type: String,
      default: "",
      onChange: () => WaitingRoom.onSessionMoved()
    });

    game.settings.register(MODULE_ID, SETTINGS.doorOpenedFor, {
      scope: "world",
      config: false,
      type: String,
      default: "",
      onChange: stamp => {
        if (stamp === WaitingRoom.stamp) WaitingRoom.close();
      }
    });
  }

  /**
   * Décide, à la connexion, si ce client doit patienter. Le MJ n'est jamais
   * retenu : il reçoit seulement un rappel que ses joueurs, eux, le sont.
   *
   * @returns {void}
   */
  static autoShow() {
    if (!game.settings.get(MODULE_ID, SETTINGS.waitingRoom)) return;

    const next = this.nextSession;
    if (!next || next.getTime() <= Date.now()) return;

    if (game.user.isGM) {
      ui.notifications.info(game.i18n.format("FQCOSM.waitingRoom.gmNotice", {
        when: this.#formatDate(next)
      }));
      return;
    }

    if (this.#doorIsOpen()) return;

    this.show({until: next});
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

    if (this.#element) {
      this.#paintCountdown();
      this.#paintGuests();
      this.#paintActions();
      return;
    }

    const element = this.#build();
    this.#element = element;
    document.body.append(element);
    this.#paintCountdown();
    this.#paintGuests();
    this.#paintActions();

    // La liste se tient à jour d'elle-même : quelqu'un arrive, se renomme,
    // change d'avatar.
    for (const hook of ["userConnected", "updateUser"]) {
      this.#hooks.push([hook, Hooks.on(hook, () => this.#paintGuests())]);
    }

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
    this.#notesOpen = false;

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
    await game.settings.set(MODULE_ID, SETTINGS.doorOpenedFor, game.world?.nextSession ?? "", {diff: false});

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
    this.#notesOpen = false;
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
      onChange: () => WaitingRoom.armSessionStart()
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
    this.#disarmSessionStart();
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
   * Lance la musique de la scène active, par le même chemin que Foundry quand
   * une scène est activée : le son désigné s'il y en a un, la playlist entière
   * sinon. Sans scène active, sans playlist, ou chez un joueur, ne fait rien.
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

    if (playlistSound) await playlistSound.update({playing: true});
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
    for (const playlist of game.playlists ?? []) {
      if (keep && (playlist.id === keep.id)) continue;

      // Une playlist peut être à l'arrêt alors qu'un de ses sons joue encore.
      const sounding = playlist.playing
        || [...(playlist.sounds ?? [])].some(sound => sound.playing);
      if (sounding) await playlist.stopAll();
    }
  }

  /** Désarme le minuteur de début de séance. @returns {void} */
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
    return game.settings.get(MODULE_ID, SETTINGS.doorOpenedFor) === this.stamp;
  }

  /**
   * Le MJ vient d'annoncer une autre heure : chez les joueurs déjà connectés,
   * le voile revient si la séance est repoussée, et se lève si elle est
   * désormais passée. Le MJ, lui, ne patiente pas.
   *
   * @returns {void}
   */
  static onSessionMoved() {
    if (game.user.isGM) return;
    if (!game.settings.get(MODULE_ID, SETTINGS.waitingRoom)) return;

    const next = this.nextSession;
    if (!next || (next.getTime() <= Date.now()) || this.#doorIsOpen()) {
      this.close();
      return;
    }

    this.show({until: next});
  }

  /**
   * Porte l'heure de la séance à la connaissance des joueurs. Un réglage du
   * monde est le seul chemin : ce module n'ouvre pas de socket.
   *
   * @returns {Promise<void>}
   */
  static async announceSession() {
    if (!game.user.isGM) return;
    await game.settings.set(MODULE_ID, SETTINGS.announcedSession, game.world?.nextSession ?? "");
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
   * @param {object} [options]
   * @param {boolean} [options.initial] - À la connexion : une séance déjà
   *   commencée garde alors l'ambiance que le MJ lui a donnée.
   *
   * @returns {Promise<void>}
   */
  static async checkSession({initial = false} = {}) {
    this.armSessionStart();
    if (!game.user.isGM) return;

    await this.announceSession();

    const waiting = this.isWaiting;
    if (this.#waitingState === waiting) return;
    this.#waitingState = waiting;

    if (waiting) await this.startWaitingMusic();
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
    try {
      const id = game.settings.get(MODULE_ID, SETTINGS.waitingRoomPlaylist);
      return id ? (game.playlists?.get(id) ?? null) : null;
    } catch {
      // Le réglage n'est posé qu'au `setup`.
      return null;
    }
  }

  /**
   * Arrête le minuteur et la veille : plus rien n'attend la séance.
   *
   * @returns {void}
   */
  static disarmSessionStart() {
    this.#disarmSessionStart();
    if (this.#sessionWatch !== null) {
      window.clearInterval(this.#sessionWatch);
      this.#sessionWatch = null;
    }
    this.#armedFor = null;
    this.#waitingState = null;
  }

  static #disarmSessionStart() {
    if (this.#sessionTimer === null) return;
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
            </section>`;

    element.querySelector(".fq-wr-title").textContent = game.world?.title ?? "";
    element.querySelector(".fq-wr-lead").textContent = game.i18n.localize("FQCOSM.waitingRoom.lead");
    element.querySelector(".fq-wr-table-label").textContent = game.i18n.localize("FQCOSM.waitingRoom.table");
    element.querySelector(".fq-wr-footer").textContent = game.i18n.localize("FQCOSM.waitingRoom.footer");

    // Le décor de la page de connexion, repris derrière le voile.
    const background = game.world?.background;
    if (background) {
      const src = /^https?:\/\//.test(background)
        ? background
        : foundry.utils.getRoute(background);
      element.querySelector(".fq-wr-backdrop").style.backgroundImage = `url("${encodeURI(src)}")`;
    }

    return element;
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

    const total = Math.max(0, Math.floor((this.#target.getTime() - Date.now()) / 1000));
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;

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
      avatar.src = user.avatar || DEFAULT_AVATAR;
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
    return [...(game.cards ?? [])].find(cards =>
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
    return [...(game.journal ?? [])]
      .filter(entry => entry.visible && this.#isReadable(entry));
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
    return [...(entry.pages ?? [])].some(page => page.visible);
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
    return [...(game.packs ?? [])].filter(pack => pack.documentName === "JournalEntry");
  }

  /**
   * Les compendiums que le MJ a retenus, par identifiant.
   *
   * @returns {Set<string>}
   */
  static #chosenPacks() {
    try {
      return new Set(game.settings.get(MODULE_ID, SETTINGS.notesPacks) ?? []);
    } catch {
      // Le réglage n'est posé qu'au `setup` : avant lui, rien n'est retenu.
      return new Set();
    }
  }

  /**
   * Déplie ou replie le panneau des notes. Les index des compendiums ne sont
   * lus qu'à la première ouverture.
   *
   * @returns {Promise<void>}
   */
  static async toggleNotes() {
    const panel = this.#element?.querySelector(".fq-wr-notes");
    if (!panel) return;

    this.#notesOpen = !this.#notesOpen;
    panel.hidden = !this.#notesOpen;
    if (this.#notesOpen) await this.#paintNotes(panel);
  }

  /**
   * Remplit le panneau : les entrées du monde d'abord, puis chaque compendium
   * sous son propre titre. Chaque entrée ouvre sa fiche, qui s'affiche par-
   * dessus le voile.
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
          open: () => entry.sheet?.render({force: true})
        }))
      });
    }

    for (const pack of this.#journalPacks()) {
      const index = await pack.getIndex();
      const entries = [...index].map(entry => ({
        name: entry.name,
        open: async () => (await pack.getDocument(entry._id))?.sheet?.render({force: true})
      }));
      if (entries.length) groups.push({title: pack.title, entries});
    }

    // Le voile a pu se lever pendant la lecture des index.
    if (!this.#element?.contains(panel)) return;

    panel.replaceChildren(...groups.map(group => {
      const section = document.createElement("section");
      section.className = "fq-wr-notes-group";

      const heading = document.createElement("h3");
      heading.className = "fq-wr-notes-title";
      heading.textContent = group.title;

      const list = document.createElement("ul");
      list.className = "fq-wr-notes-list";
      list.append(...group.entries
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(entry => {
          const item = document.createElement("li");
          const button = document.createElement("button");
          button.type = "button";
          button.className = "fq-wr-note";
          button.textContent = entry.name;
          button.addEventListener("click", entry.open);
          item.append(button);
          return item;
        }));

      section.append(heading, list);
      return section;
    }));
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
}
