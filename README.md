# Bot Pop Sauce — Userscript PopSauce (jklm.fun)

Bot Pop Sauce open-source sous forme de userscript Tampermonkey pour le jeu **PopSauce** sur [jklm.fun](https://jklm.fun). Il répond automatiquement aux questions texte et image, s'appuie sur une base locale (SHA-1 pour les images, énoncé pour le texte) et peut interroger une IA (Gemini par défaut, Claude en option), sans serveur Node.

Inspiré de [CocoHfl/popsauce-bot](https://github.com/CocoHfl/popsauce-bot), qui n'est plus à jour.

> **Avertissement :** projet à but éducatif. Un bot peut enfreindre les conditions d'utilisation de jklm.fun. Utilise-le dans un salon privé, avec des joueurs prévenus.

## Fonctionnement

1. Le script se branche sur le socket du jeu et reçoit chaque question (`startChallenge`) au moment où le serveur l'envoie.
2. **Question déjà vue** : il prend la réponse dans sa base locale (moins de 0,1 s).
3. **Question inconnue** : il interroge une IA (Gemini par défaut, Claude en option). Les images sont envoyées à l'IA.
4. Il envoie la réponse après un délai réglable (2,5 s ± 0,5 s par défaut).
5. À la fin de chaque question (`endChallenge`), il enregistre la bonne réponse. La base grossit à chaque partie, même quand le bot est en pause.

Les questions image sont identifiées par l'empreinte SHA-1 de l'image et les questions texte par leur énoncé.

## Installation

1. Installe l'extension **Tampermonkey** (Chrome, Brave, Edge, Firefox).
2. Sur Chrome ou Brave : ouvre `chrome://extensions` (ou `brave://extensions`), active le **Mode développeur**, puis dans les **Détails** de Tampermonkey, active **Autoriser les scripts utilisateur**.
3. Ouvre le tableau de bord Tampermonkey, crée un nouveau script, colle le contenu de [`popsauce-bot.user.js`](popsauce-bot.user.js) et enregistre.
4. Rejoins un salon PopSauce sur jklm.fun et clique sur **Rejoindre la partie**.

Un panneau apparaît en haut à droite du jeu. La console (F12, contexte `popsauce/`) affiche `[Bot] PopSauce bot prêt.`

## Clé API (facultative)

Sans clé, le bot répond uniquement aux questions déjà présentes dans sa base.

**Gemini (offre gratuite) :**
1. Va sur [aistudio.google.com](https://aistudio.google.com), puis **Get API key** et **Create API key**.
2. Dans le jeu, clique sur **Clé API** dans le panneau et colle la clé.

La clé reste dans le stockage local du navigateur. Elle n'est jamais écrite dans le script : ne la colle pas dans le code si tu partages ton fichier.

Pour utiliser Claude à la place, mets `fournisseur: 'anthropic'` dans `CONFIG` et colle une clé de [console.anthropic.com](https://console.anthropic.com).

## Remplir la base sans jouer

Le bot apprend aussi quand tu regardes une partie en spectateur :
1. Ouvre un salon PopSauce **sans rejoindre la partie**.
2. Clique sur **Pause** dans le panneau.
3. Laisse l'onglet ouvert : le compteur « base » augmente à chaque question.

## Panneau

| Bouton | Rôle |
|---|---|
| Pause / Activer | Arrête ou relance les réponses (l'apprentissage continue) |
| Clé API | Enregistre ou retire la clé de l'IA |
| Export CSV | Journal : question, réponse du bot, bonne réponse, origine (base/api), temps, résultat |
| Sauver base | Télécharge la base en JSON |
| Charger base | Importe une base JSON (fusionnée avec l'existante) |
| Vider journal | Efface le journal |

La base est stockée par serveur JKLM (`phoenix.jklm.fun`, `falcon.jklm.fun`…). Utilise **Sauver base** / **Charger base** pour la passer d'un serveur à l'autre.

## Réglages

En haut du script, dans `CONFIG` :

| Réglage | Défaut | Effet |
|---|---|---|
| `delaiCibleMs` | `2500` | Temps de réponse visé (ms) |
| `variationMs` | `500` | Variation aléatoire autour du délai |
| `utiliserAPI` | `true` | `false` = base locale uniquement |
| `fournisseur` | `'gemini'` | `'gemini'` ou `'anthropic'` |
| `modeleGemini` | `'gemini-flash-lite-latest'` | Modèle Gemini utilisé |
| `modeleAnthropic` | `'claude-haiku-5-5'` | Modèle Claude utilisé |

## Dépannage

| Symptôme | Cause probable |
|---|---|
| Pas de panneau, rien dans la console | Le script n'est pas injecté : vérifie « Autoriser les scripts utilisateur » |
| `Socket du jeu introuvable` | Le script ne tourne pas dans le cadre du jeu |
| `aucune clé API enregistrée` | Clique sur **Clé API** |
| `Erreur Gemini : ... model not found` | Change `modeleGemini` pour un modèle listé dans AI Studio |
| Erreur `Content Security Policy` | La page bloque l'appel à l'IA |

## Messages du jeu utilisés

| Événement socket | Usage |
|---|---|
| `startChallenge(challenge)` | Nouvelle question : `prompt`, `text` ou `image { type, data }` |
| `endChallenge(result)` | Fin de question : `result.source` contient la bonne réponse |
| `setPlayerState` | Détection d'une bonne réponse |
| `emit('submitGuess', texte)` | Envoi d'une réponse |

## FAQ

### Comment fonctionne ce bot Pop Sauce sur jklm.fun ?
Il s'injecte via Tampermonkey, écoute `startChallenge` sur le socket, vérifie d'abord la base locale puis interroge Gemini ou Claude si besoin, et envoie la réponse via `submitGuess`.

### Peut-on utiliser le bot Pop Sauce sans clé API ?
Oui : en mode base locale uniquement (`utiliserAPI: false` ou sans clé enregistrée), il répond aux questions déjà mémorisées et continue d'apprendre en mode spectateur.
