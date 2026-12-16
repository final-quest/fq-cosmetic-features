/**
 * Harnais Foundry : pose les globals dont le module a besoin (`game`, `Hooks`,
 * `CONST`, `ui`, `foundry`) sans charger Foundry, et les retire ensuite. Chaque
 * test décrit le monde qui l'intéresse ; tout le reste a un défaut sûr.
 */

/** Identifiant du module, répété ici pour que le harnais reste autonome. */
const MODULE_ID = "fq-cosmetic-features";

/**
 * Construit un utilisateur tel que `game.users` l'expose.
 *
 * @param {object} options
 * @returns {object} un utilisateur mockable
 */
export function makeUser({
  id,
  name,
  role = 1,
  active = false,
  isGM = false,
  avatar = `icons/${id}.webp`,
  color = "#aabbcc",
} = {}) {
  return { id, name, role, active, isGM, avatar, color: { css: color } };
}

/**
 * Le casting par défaut : le MJ et un joueur à la table, deux joueurs attendus,
 * et un compte désactivé (rôle NONE) qui ne doit jamais apparaître.
 *
 * Présents triés : Lyrkhan, Pakhur. Absents : Amseht, Sefu.
 *
 * @returns {Array<object>}
 */
export function makeDefaultUsers() {
  return [
    makeUser({ id: "gm", name: "Lyrkhan", role: 4, active: true, isGM: true }),
    makeUser({ id: "p1", name: "Pakhur", active: true, avatar: "" }),
    makeUser({ id: "p2", name: "Amseht" }),
    makeUser({ id: "p3", name: "Sefu" }),
    makeUser({ id: "off", name: "Compte désactivé", role: 0 }),
  ];
}

/**
 * Installe les globals Foundry.
 *
 * @param {object}       [options]
 * @param {Array<object>}[options.users]       - La table. Défaut : `makeDefaultUsers()`.
 * @param {boolean}      [options.isGM]        - Ce client est-il celui du MJ ?
 * @param {Date|string}  [options.nextSession] - L'heure de la prochaine séance.
 * @param {string}       [options.title]       - Le titre du monde.
 * @param {string}       [options.background]  - L'image de fond du monde.
 *
 * @returns {object} des sondes sur le monde installé
 */
/** Une collection à la façon de Foundry : itérable, et interrogeable par id. */
function makeCollection(documents) {
  documents.get = (id) => documents.find((document) => document.id === id) ?? undefined;
  return documents;
}

export function installFoundry({
  users = makeDefaultUsers(),
  isGM = false,
  nextSession = null,
  title = "Les Chroniques d'Eizh",
  background = null,
  character = null,
  cards = [],
  cardEngine = true,
  journals = [],
  packs = [],
  sceneAudio = null,
  playlists = [],
  audioLocked = false,
  volume = 0.5,
} = {}) {
  const notifications = [];
  const opened = [];
  const played = [];
  const hooks = new Map();
  let nextHookId = 1;

  // La façade de fq-card-engine, quand ce module est de la partie.
  if (cardEngine) {
    globalThis.FqCardEngineModule = {
      openSpellbook: () => opened.push({ spellbook: true }),
    };
  }

  globalThis.CONST = {
    USER_ROLES: { NONE: 0, PLAYER: 1, TRUSTED: 2, ASSISTANT: 3, GAMEMASTER: 4 },
    DEFAULT_TOKEN: "icons/svg/mystery-man.svg",
  };

  globalThis.Hooks = {
    on(name, fn) {
      const id = nextHookId++;
      hooks.set(id, { name, fn });
      return id;
    },
    off(_name, id) {
      hooks.delete(id);
    },
    once(name, fn) {
      const id = nextHookId++;
      hooks.set(id, { name, fn, once: true });
      return id;
    },
    callAll(name, ...args) {
      for (const [id, hook] of [...hooks.entries()]) {
        if (hook.name !== name) continue;
        if (hook.once) hooks.delete(id);
        hook.fn(...args);
      }
    },
  };

  globalThis.ui = {
    notifications: {
      info: (message) => notifications.push({ level: "info", message }),
      warn: (message) => notifications.push({ level: "warn", message }),
    },
    journal: { renderPopout: () => opened.push({ journal: true }) },
  };

  globalThis.foundry = {
    utils: { getRoute: (path) => `/${path}` },
    // Les réglages à choix multiples s'appuient sur les DataField de Foundry.
    data: {
      fields: {
        SetField: class SetField {
          constructor(element, options = {}) {
            this.element = element;
            Object.assign(this, options);
          }
        },
        StringField: class StringField {
          constructor(options = {}) {
            Object.assign(this, options);
          }
        },
      },
    },
  };

  const registered = new Map();
  const values = new Map();

  // La scène active et son audio, dans les trois cas que le code distingue :
  // un son désigné, une playlist entière, ou rien à jouer. Le son désigné note
  // à part l'écriture directe dont il est la cible, pour que les deux chemins
  // qui le lancent se distinguent dans le journal.
  const designated = { update: async () => played.push({ soundUpdate: true }) };
  const scenes = {
    sound: {
      playlist: {
        id: "pl",
        playAll: async () => played.push({ playlist: true }),
        playSound: async (sound) => played.push({ sound: sound === designated, playing: true }),
      },
      playlistSound: designated,
    },
    playlist: {
      playlist: { id: "pl", playAll: async () => played.push({ playlist: true }) },
      playlistSound: null,
    },
    silent: { playlist: null, playlistSound: null },
  };

  globalThis.game = {
    modules: new Map([[MODULE_ID, {}]]),
    // L'API audio : son contexte reste verrouillé tant que l'utilisateur n'a
    // pas fait un geste dans la page, et `unlock` est la promesse qui le dit.
    audio: { locked: audioLocked, unlock: Promise.resolve() },
    user: {
      id: "self",
      isGM,
      character: character
        ? { name: character, sheet: { render: (options) => opened.push({ sheet: character, options }) } }
        : null,
    },
    users,
    cards: cards.map((type, index) => ({
      id: `c${index}`,
      // fq-card-engine reconnaît une bibliothèque à ces trois marques.
      ownership: { self: 3 },
      system: { fq: { type, owner: "self" } },
      sheet: { render: (options) => opened.push({ cards: type, options }) },
    })),
    journal: journals.map((entry, index) => {
      const plain = typeof entry === "boolean";
      const visible = plain ? entry : entry.visible !== false;
      const name = plain ? `Note ${index + 1}` : entry.name;
      // Une entrée porte une page lisible par défaut ; `pages: 0` reproduit
      // celles que des modules posent dans le monde pour y ranger des données.
      const pageCount = plain ? 1 : (entry.pages ?? 1);
      const pagesVisible = plain ? true : entry.pagesVisible !== false;
      return {
        id: `j${index}`,
        name,
        visible,
        // Une entrée du monde tient son dossier en document, qui tient le sien.
        folder: plain ? null : (entry.folder ?? null),
        pages: Array.from({ length: pageCount }, (_, page) => ({
          id: `j${index}p${page}`,
          visible: pagesVisible,
        })),
        sheet: { render: (options) => opened.push({ journal: name, options }) },
      };
    }),
    packs: packs.map((pack, p) => {
      // Une entrée peut n'être qu'un nom, ou porter son dossier : l'index d'un
      // compendium n'en retient que l'identifiant. Les dossiers eux-mêmes
      // arrivent avec le monde, et se consultent sans rien attendre.
      const entries = (pack.entries ?? [])
        .map((entry) => (typeof entry === "string" ? { name: entry } : entry));
      const folders = makeCollection((pack.folders ?? []).map((folder) => ({ ...folder })));

      return {
        collection: pack.collection ?? `test.pack${p}`,
        documentName: pack.documentName ?? "JournalEntry",
        title: pack.title,
        visible: pack.visible !== false,
        folders,
        getIndex: async () => entries.map((entry, e) => ({
          _id: `p${p}e${e}`,
          name: entry.name,
          folder: entry.folder ?? null,
        })),
        getDocument: async (id) => ({
          name: entries[Number(id.split("e")[1])]?.name,
          sheet: { render: (options) => opened.push({ pack: pack.title, id, options }) },
        }),
      };
    }),
    scenes: { active: sceneAudio ? scenes[sceneAudio] : null },
    // `played` tient un journal ordonné : on y lit que l'arrêt précède bien
    // la lecture. La collection est itérable et interrogeable par id, comme
    // celle de Foundry.
    playlists: makeCollection(playlists.map((playlist) => {
      // Lire et écrire `playing`, comme Foundry : sans cela une séquence de
      // bascules mentirait, chaque playlist gardant son état de départ.
      const document = {
        id: playlist.id,
        name: playlist.name ?? playlist.id,
        playing: playlist.playing ?? false,
        // Un son se décrit par un booléen — il joue ou non — ou par un objet,
        // quand le test regarde ce que le lecteur en affiche : son nom, et la
        // lecture en cours côté navigateur (`sound`).
        sounds: (playlist.sounds ?? []).map((entry, index) => {
          const plain = typeof entry === "boolean";
          return {
            id: `${playlist.id}s${index}`,
            name: plain ? `Son ${index + 1}` : (entry.name ?? `Son ${index + 1}`),
            playing: plain ? entry : (entry.playing ?? false),
            sound: plain ? null : (entry.sound ?? null),
          };
        }),
      };
      document.playAll = async () => {
        document.playing = true;
        played.push({ playlist: document.id });
      };
      document.stopAll = async () => {
        document.playing = false;
        for (const sound of document.sounds) sound.playing = false;
        played.push({ stopped: document.id });
      };
      return document;
    })),
    world: {
      title,
      background,
      nextSession: nextSession instanceof Date ? nextSession.toISOString() : nextSession,
    },
    i18n: {
      lang: "fr",
      localize: (key) => key,
      format: (key, data) => `${key}:${JSON.stringify(data)}`,
    },
    settings: {
      register(scope, key, config) {
        registered.set(`${scope}.${key}`, config);
        values.set(`${scope}.${key}`, config.default);
      },
      get(scope, key) {
        const id = `${scope}.${key}`;
        // Foundry lève sur un réglage qui n'a pas été enregistré. Le harnais en
        // fait autant, sinon le code ne serait jamais éprouvé contre ce cas.
        if (!registered.has(id)) throw new Error(`${id} is not a registered game setting`);
        return values.get(id);
      },
      async set(scope, key, value) {
        values.set(`${scope}.${key}`, value);
        await registered.get(`${scope}.${key}`)?.onChange?.(value);
        return value;
      },
    },
  };

  // Foundry enregistre lui-même le volume de la musique, de portée client :
  // chaque joueur règle le sien, et la table n'en entend rien.
  game.settings.register("core", "globalPlaylistVolume", {
    scope: "client",
    config: false,
    default: volume,
  });

  return {
    notifications,
    /** Ce que le joueur a ouvert depuis le voile. */
    opened,
    /** Ce qui a été mis en lecture. */
    played,
    /** La déclaration d'un réglage du module, telle qu'elle a été enregistrée. */
    settingOf: (key) => registered.get(`${MODULE_ID}.${key}`),
    /** La valeur courante d'un réglage du module. */
    valueOf: (key) => values.get(`${MODULE_ID}.${key}`),
    /** Combien de hooks sont posés en ce moment. */
    hookCount: () => hooks.size,
    /** Déclenche un hook, comme Foundry le ferait. */
    fire: (name, ...args) => globalThis.Hooks.callAll(name, ...args),
  };
}

/** Retire les globals et vide le DOM. */
export function teardownFoundry() {
  document.body.replaceChildren();
  delete globalThis.game;
  delete globalThis.FqCardEngineModule;
  delete globalThis.Hooks;
  delete globalThis.CONST;
  delete globalThis.ui;
  delete globalThis.foundry;
}

/** Une date à N minutes d'ici. */
export function inMinutes(minutes) {
  return new Date(Date.now() + minutes * 60000);
}
