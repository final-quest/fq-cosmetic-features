# FQ Cosmetic Features

Petits habillages d'interface pour les tables FQ. Un module, une option par
fonctionnalité, rien d'obligatoire : chaque chose s'éteint sans toucher au reste.

## Salle d'attente

Un joueur qui se connecte avant l'heure de la séance ne tombe pas sur la table :
il patiente derrière un voile plein écran qui décompte le temps restant et
montre qui est déjà arrivé — présents en couleur, absents en grisé, le MJ marqué
d'une couronne. Le voile se lève tout seul à l'heure dite, sans rechargement.

L'heure n'est pas un réglage du module. C'est le champ **Prochaine séance**
que Foundry porte déjà sur le monde (*Paramètres → Configuration du monde*) :

- pas de date programmée, ou heure déjà passée → personne n'est retenu ;
- le MJ n'est jamais retenu : il reçoit seulement, à sa connexion, un rappel que
  ses joueurs le sont.

Réglage : **Salle d'attente avant la séance**, actif par défaut.

### Ouvrir la porte en avance

Tout le monde est là à 20 h 45 pour une séance à 21 h ? Le MJ lève le voile chez
tous les joueurs d'un coup :

```js
game.modules.get("fq-cosmetic-features").api.waitingRoom.openDoor();
```

La porte reste ouverte jusqu'à la séance suivante : dès que le MJ programme une
nouvelle date, la salle d'attente reprend son service.

### Voir l'écran sans attendre

Pour juger de l'effet, côté MJ, sans programmer de séance :

```js
game.modules.get("fq-cosmetic-features").api.waitingRoom.show();
// puis, pour en sortir
game.modules.get("fq-cosmetic-features").api.waitingRoom.close();
```

## Compatibilité

Foundry VTT v14. Aucune dépendance : le module ne suppose ni système de jeu ni
autre module.

## Développement

```
npm install
npm test        # Vitest — 49 vérifications
npm run lint    # ESLint
```

Les tests ne lancent ni Foundry ni serveur : `tests/fixtures/foundry.js` monte
un harnais minimal (`game`, `Hooks`, `CONST`, `ui`, `foundry`) sur un DOM jsdom,
et chaque suite décrit le monde qui l'intéresse — une séance programmée, une
table à moitié arrivée, une porte déjà ouverte.

## Licence

MIT — voir [LICENSE](LICENSE).
