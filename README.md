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

### Consulter sa fiche, ses notes et sa bibliothèque

Patienter ne veut pas dire fixer un compte à rebours. Jusqu'à trois boutons :
**Ma fiche**, qui ouvre la fiche du personnage assigné, **Notes**, qui déplie
la liste de tout ce que ce joueur peut lire, et **Bibliothèque**, qui ouvre sa
bibliothèque de cartes. Chacun n'apparaît que s'il mène quelque part.

Les notes montrent d'emblée les entrées de journal **du monde** que ce joueur
peut lire. Les compendiums s'y ajoutent **au choix du MJ** : le réglage
*Compendiums de journaux dans les notes* est une liste à choix multiples, vide
au départ, qui propose tous les compendiums de journaux du monde. C'est la
différence avec le répertoire de Foundry, qui ne montre jamais que le monde,
alors que l'essentiel des notes d'une campagne vit en compendium.

Retenir un compendium n'ouvre rien de force : ses propres permissions décident
ensuite de ce que chaque joueur y voit, et un compendium fermé aux joueurs le
reste.
La bibliothèque est celle de [fq-card-engine](https://github.com/final-quest/fq-card-engine) :
le document `Cards` dont `system.fq` porte le type `SPELLBOOK` et désigne ce
joueur. Ce module n'en dépend pas — il reconnaît le document à ces marques et
s'efface s'il n'y en a pas. Le bouton passe par la façade du moteur, le geste
que le joueur connaît, et retombe sur la fiche du document si elle manque. Il
réclame aussi le deck du joueur, sans lequel la fenêtre du grimoire ne
s'ouvrirait pas.

Les entrées du monde **sans page lisible** sont écartées. Des modules en posent
une pour y ranger leurs données — Sequencer y garde sa base d'effets sous le
nom `sequencerDatabase`, ouverte à tous — et la cachent du répertoire de
Foundry par un hook de rendu, que ce panneau ne traverse pas.

Les fiches ouvertes depuis le voile s'affichent par-dessus lui et restent
utilisables jusqu'au début de la séance.

Réglage : **Consulter sa fiche et ses journaux pendant l'attente**, actif par
défaut.

### Déplacer la séance

Changer l'heure dans la configuration du monde n'envoie rien aux autres
clients : le serveur répond au seul MJ, dont le navigateur met `game.world` à
jour dans son coin. Les joueurs déjà connectés en resteraient à l'heure de
leur chargement.

Le MJ la leur annonce donc par un réglage du monde, dès que sa veille voit
l'heure bouger. Chez eux, le voile revient avec le bon compte à rebours si la
séance est repoussée, et se lève si elle est désormais passée.

Tout passe par un seul point de décision, `checkSession()`, où mènent la
connexion, la fermeture de la fenêtre de configuration du monde, la veille,
l'échéance du minuteur, l'ouverture de la porte et le moindre réglage qui
change. Le voile, le repère du MJ et l'ambiance s'y décident ensemble, dans un
sens comme dans l'autre : éteindre la salle d'attente lève le voile, la
rallumer le repose chez qui patiente encore.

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

### Le repère du MJ

Le MJ n'est jamais retenu : il n'a donc pas de compte à rebours sous les
yeux. Le réglage **Montrer au MJ le temps qui reste** en pose un dans le coin
inférieur gauche de son écran, en tout petit — une icône, quelques chiffres.

Il n'intercepte aucun clic (`pointer-events: none`) : Foundry reste entier
dessous. Il s'efface de lui-même à l'heure dite, dès que la porte est
ouverte en avance, ou si le MJ éteint le réglage.

C'est aussi un filet : quand la musique de séance est coupée, aucun minuteur
n'attend l'heure, et c'est la seconde du repère qui s'aperçoit de
l'échéance.

## Musique de début de séance

À l'heure dite — ou dès que le MJ ouvre la porte en avance — la musique de la
scène active démarre : le son que la scène désigne s'il y en a un, sa playlist
entière sinon. C'est le client du MJ qui lance la lecture, par le même chemin
que Foundry lors de l'activation d'une scène, afin que toute la table l'entende
ensemble ; les joueurs n'ont pas la main sur les playlists du monde.

Toutes les autres ambiances s'arrêtent d'abord : la séance part d'un silence.
La playlist de la scène est épargnée, pour qu'elle ne hoquette pas, et si la
scène n'a aucune musique rien n'est coupé — la table garde ce qu'elle écoute.

Le MJ relit l'heure de la séance toutes les trente secondes. Foundry n'annonce
par aucun hook qu'elle a changé dans la configuration du monde : sans cette
veille, une heure posée ou déplacée après le chargement n'armerait jamais rien.

Si la scène active n'a pas de musique — ou si aucune scène n'est activée —, le
MJ en est averti, plutôt que de se demander ce qui a échoué. Pour éprouver la
lecture sans attendre l'heure :

```js
game.modules.get("fq-cosmetic-features").api.waitingRoom.startSessionMusic();
```

Réglage : **Lancer la musique de la scène au début de la séance**, actif par
défaut.

## Ambiance de la salle d'attente

Le réglage **Playlist de la salle d'attente** désigne ce qui accompagne
l'attente. Elle prend la main — les autres ambiances coupées, de la même
façon qu'au début de la séance — dès que le MJ repousse la prochaine séance
vers le futur. Le mouvement est le même dans les deux sens : l'heure arrive,
la scène prend la main ; l'heure recule, l'attente la reprend.

Rien ne bouge tant qu'aucune playlist n'est choisie, ni quand la séance est
déplacée vers une date passée. Ce réglage est indépendant de la musique de
séance : couper l'une ne désarme pas l'autre. En changer en pleine attente se
fait entendre aussitôt : la nouvelle playlist prend la place de l'ancienne.
Le point est fait à la connexion, à la fermeture de la fenêtre de
configuration du monde — le premier moment où le client du MJ connaît la
nouvelle heure — et toutes les trente secondes en filet. À chaque passage de
l'attente à la séance, ou l'inverse, l'ambiance change en conséquence.

Une exception volontaire : se connecter pendant une séance déjà commencée ne
relance pas la musique de la scène. Un simple rechargement ne doit pas
écraser ce que le MJ a mis.

## Compatibilité

Foundry VTT v14. Aucune dépendance : le module ne suppose ni système de jeu ni
autre module.

## Développement

```
npm install
npm test        # Vitest — 132 vérifications
npm run lint    # ESLint
```

Les tests ne lancent ni Foundry ni serveur : `tests/fixtures/foundry.js` monte
un harnais minimal (`game`, `Hooks`, `CONST`, `ui`, `foundry`) sur un DOM jsdom,
et chaque suite décrit le monde qui l'intéresse — une séance programmée, une
table à moitié arrivée, une porte déjà ouverte.

## Licence

MIT — voir [LICENSE](LICENSE).
