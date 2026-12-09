# Cime Rush — Course de VTT de descente

Jeu web 2D (canvas) en français : course de VTT de descente arcade, solo ou
à plusieurs. Un seul fichier de jeu (`public/index.html`, aucune dépendance
externe) + un petit serveur Node pour le mode en ligne.
Adapté du prototype Unity « Cime Rush » (Geek / JP Digital Solutions).

## Structure du projet

```
cime-rush/
├─ server.js          serveur Express + WebSocket (en ligne, classements)
├─ package.json
├─ render.yaml        configuration Render
├─ README.md
└─ public/
   ├─ index.html      tout le jeu
   └─ geek.jpg        (à ajouter) ta photo de signature, petite et ronde
```

Si `public/geek.jpg` est absent, un rond « G » s'affiche à la place.

## Jouer en local

```bash
npm install
npm start
```

Ouvre http://localhost:3000 — **en paysage** : en portrait, le jeu affiche
« Tourne ton téléphone » et se met en pause.

## Ce qui est dans le jeu

- **Modes** : Solo (contre 3 IA = les 3 coureurs non choisis), Contre-la-montre
  (même piste à chaque fois + fantôme de ton vrai meilleur passage), Freeride
  (libre, sans chrono), 2 joueurs en local (écran partagé, chacun sa caméra,
  son HUD et ses commandes), En ligne (2 à 8 joueurs).
- **4 coureurs** (Jacques, John, Geek, Robert — stats 1 à 5 qui modifient
  vraiment la course), **3 vélos**, **8 couleurs**, pièces, casques et tenues
  (visibles sur le coureur).
- **6 pistes** : Forêt Verte (2000 m), Montagne Rocheuse (3000 m), Canyon
  Extrême (4000 m), Col Blanc (3500 m), Cratère Rouge (4500 m), Station Verte
  (3800 m). Chacune : 3 tremplins, 8 à 10 checkpoints, un raccourci risqué sur
  la **ligne haute** (surface propre, bordé d'obstacles), brouillard sur la
  montagne et le col. Une course dure environ 1 à 3 minutes.
- **3 lignes de piste** : les obstacles (arbres, rochers, troncs) sont affichés
  sur leur ligne ; change de ligne pour les éviter. Aucun obstacle juste après
  un tremplin (zone de réception).
- **Figures** : 360 (100 pts), tailwhip (120), backflip (150), combo ×3. Il faut
  finir la figure avant la réception ; réception propre = score validé, +25 de
  boost par figure, +10 de boost, 2 s de bonus de vitesse. Le stat « figures »
  rend les rotations plus rapides.
- **Boost** : jauge 0–100, +2/s en trajectoire propre, coût 30/s, +35 % de
  vitesse max, caméra qui s'écarte.
- **Chutes** : « Aïe ! », 3 s perdues (6 s sur le raccourci en bois), retour au
  dernier checkpoint, boost divisé par 2, 1 s d'invincibilité.
- **Collisions légères** entre coureurs (rebond, jamais de blocage).
- **IA** : 3 niveaux (réglages), évite les obstacles avec de petites erreurs,
  tente des figures, peut chuter, effet « élastique » discret.
- **Progression** : XP (niveaux 1–20), étoiles par piste, 3 coupes, 6 succès,
  défi du jour. Sauvegarde locale (localStorage).
- **Sons WebAudio** générés (aucun fichier) et musique rock/électro.

## Commandes

- **Tactile** : joystick en bas à gauche (glisse à gauche/droite ou haut/bas
  pour changer de ligne), boutons Boost / Saut / Frein en bas à droite, swipe
  sur l'écran pour les figures (← → = 360, ↓ = backflip, ↑ = tailwhip).
  Inclinaison possible en solo (Réglages) : la position tenue au « GO » sert de
  centre ; un réglage permet d'inverser le sens.
- **Clavier, Joueur 1** : ← → ligne, ↓ frein, Espace saut, Maj boost,
  1 / 2 / 3 = 360 / backflip / tailwhip (en solo, A D S W marchent aussi).
- **Joueur 2 (duo)** : A / D ligne, S frein, W saut, E boost, 4 / 5 / 6 = figures
  (en tactile, chaque joueur a ses commandes dans sa moitié d'écran).
- Échap ou P : pause.

## En ligne

Crée une course (code de 4 à 6 caractères, 2 à 8 joueurs) ou rejoins-en une.
Lobby avec liste des joueurs, bouton Prêt, vote de piste (le vote de l'hôte
décide), départ synchronisé (même tracé pour tous, seed partagée). Positions
synchronisées 10 fois/s. Un joueur déconnecté en course devient une IA « (IA) ».
Après la course : retour au salon et revanche (hôte). Classements global et
amis en mémoire du serveur, meilleurs temps par piste. Le serveur plafonne la
vitesse annoncée et n'accepte qu'un résultat par joueur et par course.

## Compteur de visites (privé)

Le serveur compte les visites (cookie anonyme `crv`, `stats.json`).
Lecture réservée à la clé `STATS_KEY` (variable d'environnement Render,
**jamais dans le code**) : `/api/stats?key=TA_CLE`. Sans clé ou mauvaise
clé : 403. Aucun affichage public du compteur dans le jeu.

## Déploiement

### 1. GitHub

```bash
cd cime-rush
git init && git add .
git commit -m "Cime Rush v1.1"
git branch -M main
git remote add origin https://github.com/Jacques-Geek/cime-rush.git
git push -u origin main
```

### 2. Render — Web Service gratuit

1. https://dashboard.render.com → **New + → Web Service**, dépôt `cime-rush`.
2. **Build Command** : `npm install` — **Start Command** : `npm start`.
3. **Environment** : ajoute `STATS_KEY` (valeur secrète au choix).
4. Déploie. Lien : **https://cime-rush.onrender.com**

Le plan gratuit s'endort après ~15 min sans visite : la première ouverture
peut prendre ~30 s.
