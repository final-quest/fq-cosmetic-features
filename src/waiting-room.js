import {MODULE_ID, SETTINGS} from "./constants.js";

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
        const raw = game.world?.nextSession;
        if (!raw) return null;
        const date = new Date(raw);
        return Number.isNaN(date.getTime()) ? null : date;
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

        game.settings.register(MODULE_ID, SETTINGS.doorOpenedFor, {
            scope: "world",
            config: false,
            type: String,
            default: "",
            onChange: stamp => {
                if (stamp === (game.world?.nextSession ?? "")) WaitingRoom.close();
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

        if (game.settings.get(MODULE_ID, SETTINGS.doorOpenedFor) === game.world.nextSession) return;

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
            return;
        }

        const element = this.#build();
        this.#element = element;
        document.body.append(element);
        this.#paintCountdown();
        this.#paintGuests();

        // La liste se tient à jour d'elle-même : quelqu'un arrive, se renomme,
        // change d'avatar.
        for (const hook of ["userConnected", "updateUser"]) {
            this.#hooks.push([hook, Hooks.on(hook, () => this.#paintGuests())]);
        }

        // Le voile arrête les clics, mais pas les raccourcis clavier de Foundry,
        // qui ouvriraient des fenêtres derrière lui. On les retient en amont de
        // `document`, sans jamais toucher au comportement du navigateur : F5 et
        // les outils de développement restent intacts.
        this.#keyGuard = event => event.stopPropagation();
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
        await game.settings.set(MODULE_ID, SETTINGS.doorOpenedFor, game.world?.nextSession ?? "", {diff: false});
        ui.notifications.info(game.i18n.localize("FQCOSM.waitingRoom.doorOpened"));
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
