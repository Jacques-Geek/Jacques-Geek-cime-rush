# Cime Rush — Course de VTT de descente

Jeu web 2D (canvas) en français, basé sur les documents des étapes 1 à 7 du
prototype Unity « Cime Rush » (Geek / JP Digital Solutions), adapté pour le
web : un seul fichier `public/index.html`, sans dépendance externe.

## Jouer en local

```bash
npm install
npm start
```

Puis ouvre http://localhost:3000 — **en paysage** : en portrait, le jeu
affiche « Tourne ton téléphone » et ne démarre pas.

## Ce qui est dans le jeu

- **Modes** : Solo (contre 3 IA), Contre-la-montre (avec fantôme du meilleur
  temps), Freeride (libre, sans chrono), 2 joueurs en local (écran partagé,
  chacun sa caméra et son HUD), En ligne (2 à 8 joueurs, via ce serveur).
- **4 coureurs** (Jacques, John, Geek, Robert — stats 1 à 5 qui modifient
  vraiment la course), **3 vélos** (Débutant, Sprint, Tout-terrain),
  **8 couleurs** (dont 4 à acheter).
- **6 pistes** : Forêt Verte (2000 m), Montagne Rocheuse (3000 m),
  Canyon Extrême (4000 m), Col Blanc (neige), Cratère Rouge (volcan),
  Station Verte (été). Chacune : raccourci risqué, 3 zones de sauts,
  8 à 10 checkpoints, surface propre (neige ×0,60 d'adhérence, sable ×0,90
  de vitesse, bois ×1,02). Déblocage au podium de la précédente.
- **Figures** : 360 (100 pts), tailwhip (120), backflip (150), combo ×3.
  Réception propre (±25° + bonus de stabilité) = score validé + boost.
- **Boost** : jauge 0–100, +25 par figure, +10 par réception propre,
  +2/s en trajectoire propre, coût 30/s, +35 % de vitesse max.
- **Chutes** : « Aïe ! », 1 s de pause, retour au dernier checkpoint,
  boost divisé par 2, 1 s d'invincibilité.
- **Progression** : XP (niveaux 1–20, 100×N XP par niveau), étoiles par
  piste, 3 coupes (300 ¤ chacune), 6 succès, défi du jour (selon la date).
  Sauvegarde locale (localStorage).
- **Garage / Boutique** : vélos, couleurs, pièces (roues, fourche, freins —
  3 niveaux, effets réels), casques et tenues.
- **Sons WebAudio** : aucun fichier son — pédalage, saut, figure,
  réception, chute, boost, compte à rebours, musique rock/électro générée
  en boucle. Volumes séparés (musique / effets / général).
- **Signature** : photo de Geek en haut à gauche de l'écran d'accueil,
  petite et ronde, avec « JP Digital Solutions » juste en dessous.

## Commandes

- **Clavier (Joueur 1)** : ← → ligne, ↓ frein, Espace saut, Maj boost,
  1 / 2 / 3 = 360 / backflip / tailwhip.
- **Joueur 2 (duo)** : A / D ligne, S frein, W saut, E boost,
  4 / 5 / 6 = figures.
- **Tactile** : joystick en bas à gauche, boutons Boost / Saut / Frein
  en bas à droite, swipe sur la moitié droite pour les figures
  (← → = 360, ↓ = backflip, ↑ = tailwhip). Inclinaison possible en solo
  (réglages).

## En ligne

Crée une course (code à 4–6 lettres) ou rejoins-en une avec le code.
Lobby avec liste des joueurs, bouton Prêt, vote de piste (le vote de
l'hôte choisit la piste), départ synchronisé (même tracé pour tous,
seed partagée). Positions synchronisées 10 fois/s. Un joueur qui se
déconnecte en course devient une IA, classée avec la mention « (IA) ».
Classements global et amis en mémoire (`/api/leaderboard`), meilleurs
temps par piste.

## Compteur de visites (privé)

Le serveur compte les visites (cookie anonyme `crv`, `stats.json`).
Lecture réservée à la clé `STATS_KEY` (variable d'environnement Render,
**jamais dans le code**) : `/api/stats?key=TA_CLE`. Sans clé ou mauvaise
clé : 403. Aucun affichage public du compteur dans le jeu.

## Déploiement

### 1. GitHub — créer le dépôt

```bash
cd cime-rush
git init
git add .
git commit -m "Cime Rush v1 — jeu web + serveur multijoueur"
git branch -M main
git remote add origin https://github.com/Jacques-Geek/cime-rush.git
git push -u origin main
```

### 2. Render — Web Service gratuit

1. Sur https://dashboard.render.com → **New + → Web Service**.
2. Connecte le dépôt `Jacques-Geek/cime-rush`.
3. **Build Command** : `npm install` — **Start Command** : `npm start`.
4. Dans **Environment**, ajoute `STATS_KEY` avec une valeur secrète
   (ex. générée au hasard) — c'est la clé du compteur privé.
5. Déploie. Lien attendu : **https://cime-rush.onrender.com**

Le plan gratuit s'endort après ~15 min sans visite : la première ouverture
après une pause peut prendre ~30 s (le temps que le service se réveille).
