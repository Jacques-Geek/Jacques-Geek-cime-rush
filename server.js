// Cime Rush — serveur multijoueur (Express + WebSocket)
// Solo : le jeu tourne côté client. En ligne : salles en mémoire sur ce
// serveur. Aucune base de données, aucune inscription.
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const app = express();
const PORT = process.env.PORT || 3000;

const TRACK_LENGTHS = { foret: 2000, montagne: 3000, canyon: 4000, neige: 3500, volcan: 4500, station: 3800 };
const COUNTDOWN_MS = 3000;       // compte à rebours côté client
const MAX_SPEED_MPS = 55;        // vitesse max plausible (boost, pièces et bonus de réception compris)
const AFTER_FIRST_MS = 45000;    // la course se termine 45 s après le premier arrivé
const HEARTBEAT_MS = 25000;      // ping WebSocket (évite les coupures du proxy Render)
const PLACE_POINTS = { 1: 100, 2: 70, 3: 50, 4: 30, 5: 20, 6: 15, 7: 10, 8: 5 };

// ---------- Compteur de visites PRIVE ----------
// Un cookie anonyme (crv) distingue un nouveau visiteur d'un rechargement.
// Sauvegarde dans stats.json. Lecture réservée à celui qui connaît
// STATS_KEY (variable d'environnement Render, jamais dans le code) :
// /api/stats?key=TA_CLE — sans clé ou mauvaise clé = 403.
// AUCUN affichage public du compteur dans le jeu.
const STATS_FILE = path.join(__dirname, 'stats.json');
let stats = { visits: 0, visitors: 0 };
try { const saved = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8')); stats.visits = saved.visits || 0; stats.visitors = saved.visitors || 0; } catch {}
function saveStats() { try { fs.writeFileSync(STATS_FILE, JSON.stringify(stats)); } catch {} }
const STATS_KEY = process.env.STATS_KEY || '';

const rooms = new Map();   // code -> room
const clients = new Map(); // ws -> { playerId, code }

function newId() { return Math.random().toString(36).slice(2, 10); }

app.get('/', (req, res, next) => {
  stats.visits += 1;
  const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=').map(decodeURIComponent)).filter((p) => p[0]));
  if (!cookies.crv) { stats.visitors += 1; res.cookie('crv', newId(), { maxAge: 365 * 24 * 60 * 60 * 1000, httpOnly: true }); }
  saveStats();
  next();
});
app.get('/api/stats', (req, res) => {
  if (!STATS_KEY || req.query.key !== STATS_KEY) return res.status(403).json({ error: 'Accès refusé.' });
  res.json({ visits: stats.visits, visitors: stats.visitors, rooms: rooms.size, playersOnline: [...clients.values()].length });
});
app.use(express.json({ limit: '2kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (req, res) => res.json({ ok: true, rooms: rooms.size }));
app.get('/api/rooms', (req, res) => {
  res.json([...rooms.values()].filter((r) => r.status === 'waiting').map((r) => ({
    code: r.code, status: r.status, maxPlayers: r.maxPlayers, players: r.players.length,
  })));
});

// ---------- Classements en mémoire (global + amis) ----------
// points en ligne cumulés, meilleur temps par piste (en millisecondes).
// Un joueur = un id persistant côté client (localStorage), pas de compte.
const leaderboard = new Map(); // playerId -> { pseudo, points, wins }
const bestTimes = {};          // trackId -> [{ pseudo, time(ms) }] trié
const friends = new Map();     // playerId -> Set(friendId)
function recordResult(playerId, pseudo, place, points, time, trackId) {
  const entry = leaderboard.get(playerId) || { pseudo, points: 0, wins: 0 };
  entry.pseudo = pseudo; entry.points += points; if (place === 1) entry.wins += 1;
  leaderboard.set(playerId, entry);
  if (time && trackId) {
    const list = bestTimes[trackId] || [];
    list.push({ pseudo, time }); list.sort((a, b) => a.time - b.time);
    bestTimes[trackId] = list.slice(0, 10);
  }
}
app.get('/api/leaderboard', (req, res) => {
  const global = [...leaderboard.entries()]
    .map(([id, e]) => ({ playerId: id, pseudo: e.pseudo, points: e.points, wins: e.wins }))
    .sort((a, b) => b.points - a.points).slice(0, 10);
  const pid = String(req.query.playerId || '').slice(0, 32);
  const fset = friends.get(pid) || new Set();
  const fr = [...fset].map((id) => leaderboard.get(id)).filter(Boolean)
    .map((e) => ({ pseudo: e.pseudo, points: e.points, wins: e.wins }))
    .sort((a, b) => b.points - a.points);
  res.json({ global, friends: fr, bestTimes });
});
app.post('/api/friend', (req, res) => {
  const playerId = String((req.body && req.body.playerId) || '').slice(0, 32);
  const friendId = String((req.body && req.body.friendId) || '').slice(0, 32);
  if (!playerId || !friendId) return res.status(400).json({ error: 'Identifiants manquants.' });
  if (!friends.has(playerId)) friends.set(playerId, new Set());
  friends.get(playerId).add(friendId);
  res.json({ ok: true });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 4096 });

const COLORS = ['#FF6B1A', '#FFC93C', '#2E8B57', '#4A6FA5', '#D7263D', '#7B2CBF', '#F5F5F0', '#1A1A1A'];
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode() {
  let code;
  do {
    const len = 4 + Math.floor(Math.random() * 3); // 4 à 6 lettres
    code = Array.from({ length: len }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
  } while (rooms.has(code));
  return code;
}
function freshPlayer(id, pseudo, color) {
  return { id, pseudo, color, ready: false, distance: 0, checkpoint: 0, score: 0,
    finished: false, finishTime: null, isAI: false, aiSpeed: 0, vote: null, resultSent: false };
}
function publicRoom(room) {
  return {
    code: room.code, status: room.status, maxPlayers: room.maxPlayers,
    hostId: room.hostId, trackId: room.trackId, votes: room.votes,
    players: room.players.map((p) => ({
      id: p.id, pseudo: p.pseudo, color: p.color, ready: p.ready, isHost: p.id === room.hostId,
      distance: p.distance, checkpoint: p.checkpoint, score: p.score,
      finished: p.finished, finishTime: p.finishTime, isAI: p.isAI,
    })),
  };
}
function broadcast(room, msg) {
  const data = JSON.stringify(msg);
  for (const [ws, info] of clients) {
    if (info.code === room.code && ws.readyState === 1) ws.send(data);
  }
}
function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function clearTimers(room) {
  if (room.endTimer) { clearTimeout(room.endTimer); room.endTimer = null; }
  if (room.aiTimer) { clearInterval(room.aiTimer); room.aiTimer = null; }
}
function deleteRoom(room) { clearTimers(room); rooms.delete(room.code); }
function cleanupRoom(room) { if (room.players.length === 0) deleteRoom(room); }
function finishRace(room) {
  if (room.status !== 'racing') return;
  clearTimers(room);
  for (const p of room.players) if (!p.finished) { p.finished = true; p.finishTime = null; }
  room.status = 'finished';
  broadcast(room, { type: 'raceFinished', room: publicRoom(room) });
  // plus aucun humain connecté : on ferme la salle
  if (![...clients.values()].some((c) => c.code === room.code)) deleteRoom(room);
}
function checkFinish(room) {
  if (room.status !== 'racing') return;
  if (room.players.length > 0 && room.players.every((p) => p.finished)) finishRace(room);
}
// IA de remplacement : un joueur déconnecté en course devient une IA qui
// continue la descente à vitesse plausible, classée avec la mention (IA).
function startAiSimulation(room) {
  if (room.aiTimer) return;
  room.aiTimer = setInterval(() => {
    if (room.status !== 'racing') return;
    const L = TRACK_LENGTHS[room.trackId] || 3000;
    let changed = false;
    for (const p of room.players) {
      if (!p.isAI || p.finished) continue;
      p.distance = Math.min(L, p.distance + p.aiSpeed);
      p.checkpoint = Math.min(10, Math.floor(p.distance / (L / 9)));
      changed = true;
      if (p.distance >= L) { p.finished = true; p.finishTime = Date.now() - room.startedAt; }
    }
    if (changed) { broadcast(room, { type: 'roomUpdate', room: publicRoom(room) }); checkFinish(room); }
  }, 500);
  room.aiTimer.unref && room.aiTimer.unref();
}
function removePlayer(ws) {
  const info = clients.get(ws);
  if (!info) return;
  clients.delete(ws);
  const room = rooms.get(info.code);
  if (!room) return;
  const p = room.players.find((x) => x.id === info.playerId);
  if (!p) return;
  if (room.status === 'racing') {
    // Déconnexion en course : le joueur devient une IA.
    p.isAI = true; p.ready = false;
    const L = TRACK_LENGTHS[room.trackId] || 3000;
    p.aiSpeed = (L / (110 + Math.random() * 50)) / 2; // m par 500 ms (≈ 1 min 50 à 2 min 40 pour la piste)
    // plus aucun humain : on laisse l'IA finir pour fermer proprement, sinon on supprime la salle
    if (![...clients.values()].some((c) => c.code === room.code)) { deleteRoom(room); return; }
    startAiSimulation(room);
    broadcast(room, { type: 'roomUpdate', room: publicRoom(room) });
    return;
  }
  room.players = room.players.filter((x) => x.id !== info.playerId);
  if (room.hostId === info.playerId && room.players.length > 0) room.hostId = room.players[0].id;
  broadcast(room, { type: 'roomUpdate', room: publicRoom(room) });
  cleanupRoom(room);
}
function startRaceRoom(room) {
  clearTimers(room);
  room.status = 'racing';
  room.seed = 1 + Math.floor(Math.random() * 4294967295); // même tracé pour tous (jamais 0)
  room.startedAt = Date.now() + COUNTDOWN_MS;
  for (const p of room.players) { p.distance = 0; p.checkpoint = 0; p.score = 0; p.finished = false; p.finishTime = null; p.ready = false; p.resultSent = false; }
  broadcast(room, { type: 'raceStarted', room: publicRoom(room), seed: room.seed, startedAt: room.startedAt });
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return send(ws, { type: 'error', message: 'Message invalide.' }); }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'ping') return send(ws, { type: 'pong' });

    if (msg.type === 'createRoom') {
      removePlayer(ws);
      const pseudo = String(msg.pseudo || 'Pilote').trim().slice(0, 20) || 'Pilote';
      const maxPlayers = [2, 3, 4, 5, 6, 7, 8].includes(Number(msg.maxPlayers)) ? Number(msg.maxPlayers) : 4;
      const code = newCode();
      const playerId = newId();
      const room = {
        code, hostId: playerId, maxPlayers, status: 'waiting', createdAt: Date.now(),
        seed: 0, startedAt: 0, endTimer: null, aiTimer: null, trackId: 'foret', votes: {},
        players: [freshPlayer(playerId, pseudo, COLORS[0])],
      };
      rooms.set(code, room);
      clients.set(ws, { playerId, code });
      return send(ws, { type: 'roomCreated', code, playerId, room: publicRoom(room) });
    }

    if (msg.type === 'joinRoom') {
      const code = String(msg.code || '').trim().toUpperCase();
      const pseudo = String(msg.pseudo || 'Pilote').trim().slice(0, 20) || 'Pilote';
      const room = rooms.get(code);
      if (!room) return send(ws, { type: 'error', message: 'Code inconnu. Vérifie le code donné par l’hôte.' });
      if (room.status !== 'waiting') return send(ws, { type: 'error', message: 'Cette course a déjà commencé.' });
      if (room.players.length >= room.maxPlayers) return send(ws, { type: 'error', message: 'Cette course est complète.' });
      if (room.players.some((p) => p.pseudo.toLowerCase() === pseudo.toLowerCase())) {
        return send(ws, { type: 'error', message: 'Ce pseudo est déjà pris dans cette course.' });
      }
      removePlayer(ws); // on ne quitte l'ancien salon qu'une fois le nouveau validé
      const playerId = newId();
      const used = new Set(room.players.map((p) => p.color));
      const color = COLORS.find((c) => !used.has(c)) || COLORS[room.players.length % COLORS.length];
      room.players.push(freshPlayer(playerId, pseudo, color));
      clients.set(ws, { playerId, code });
      send(ws, { type: 'roomJoined', code, playerId, room: publicRoom(room) });
      return broadcast(room, { type: 'roomUpdate', room: publicRoom(room) });
    }

    if (msg.type === 'ready') {
      const info = clients.get(ws);
      const room = info && rooms.get(info.code);
      if (!room || room.status !== 'waiting') return;
      const p = room.players.find((x) => x.id === info.playerId);
      if (p) p.ready = !!msg.ready;
      broadcast(room, { type: 'roomUpdate', room: publicRoom(room) });
      // Départ automatique quand tout le monde est prêt (2 joueurs minimum)
      if (room.players.length >= 2 && room.players.every((x) => x.ready)) return startRaceRoom(room);
      return;
    }

    if (msg.type === 'voteTrack') {
      const info = clients.get(ws);
      const room = info && rooms.get(info.code);
      if (!room || room.status !== 'waiting') return;
      const trackId = String(msg.trackId || '');
      if (!TRACK_LENGTHS[trackId]) return;
      const p = room.players.find((x) => x.id === info.playerId);
      if (!p) return;
      if (p.vote) room.votes[p.vote] = Math.max(0, (room.votes[p.vote] || 0) - 1);
      p.vote = trackId;
      room.votes[trackId] = (room.votes[trackId] || 0) + 1;
      // Le vote de l'hôte choisit la piste ; sinon la piste la plus votée.
      if (info.playerId === room.hostId) room.trackId = trackId;
      else {
        const top = Object.entries(room.votes).sort((a, b) => b[1] - a[1])[0];
        if (top && top[1] > 0) room.trackId = top[0];
      }
      return broadcast(room, { type: 'roomUpdate', room: publicRoom(room) });
    }

    if (msg.type === 'startRace') {
      const info = clients.get(ws);
      const room = info && rooms.get(info.code);
      if (!room) return send(ws, { type: 'error', message: 'Tu n’es dans aucune course.' });
      if (room.hostId !== info.playerId) return send(ws, { type: 'error', message: 'Seul l’hôte peut lancer la course.' });
      if (room.status !== 'waiting') return send(ws, { type: 'error', message: 'La course est déjà lancée.' });
      if (room.players.length < 2) return send(ws, { type: 'error', message: 'Il faut au moins 2 joueurs pour lancer la course.' });
      return startRaceRoom(room);
    }

    if (msg.type === 'progress') {
      const info = clients.get(ws);
      const room = info && rooms.get(info.code);
      if (!room || room.status !== 'racing') return;
      const p = room.players.find((x) => x.id === info.playerId);
      if (!p || p.finished || p.isAI) return;
      const L = TRACK_LENGTHS[room.trackId] || 3000;
      const now = Date.now();
      const elapsed = Math.max(0, (now - room.startedAt) / 1000);
      const maxDist = Math.min(L, elapsed * MAX_SPEED_MPS + 120);
      const claimed = Math.min(Math.max(0, Number(msg.distance) || 0), maxDist);
      // la distance peut reculer (retour au checkpoint après une chute) : on garde la valeur annoncée
      p.distance = claimed;
      p.checkpoint = Math.min(Math.max(0, Number(msg.checkpoint) || 0), 10);
      p.score = Math.max(p.score, Math.min(Math.max(0, Number(msg.score) || 0), 600 * elapsed + 300));
      if (msg.finished && p.distance >= L - 5) {
        p.finished = true;
        p.distance = L;
        p.finishTime = now - room.startedAt;
        if (!room.endTimer) room.endTimer = setTimeout(() => finishRace(room), AFTER_FIRST_MS);
      }
      broadcast(room, { type: 'roomUpdate', room: publicRoom(room) });
      return checkFinish(room);
    }

    if (msg.type === 'raceResult') {
      const info = clients.get(ws);
      const room = info && rooms.get(info.code);
      if (!room) return;
      const me = room.players.find((x) => x.id === info.playerId);
      if (!me || me.resultSent) return; // un seul résultat par course et par joueur
      const place = Number(msg.place);
      if (![1, 2, 3, 4, 5, 6, 7, 8].includes(place)) return;
      const points = Math.min(Math.max(0, Number(msg.points) || 0), (PLACE_POINTS[place] || 0) + 1500);
      const time = Number(msg.time) || 0; // millisecondes
      const trackId = String(msg.trackId || '');
      const minTime = ((TRACK_LENGTHS[trackId] || 3000) / MAX_SPEED_MPS) * 1000;
      const okTime = !time || time >= minTime;
      const pid = String(msg.playerId || info.playerId).slice(0, 32);
      me.resultSent = true;
      if (okTime) recordResult(pid, me.pseudo, place, points, time || null, trackId);
      return;
    }

    if (msg.type === 'rematch') {
      const info = clients.get(ws);
      const room = info && rooms.get(info.code);
      if (!room) return send(ws, { type: 'error', message: 'Tu n’es dans aucune course.' });
      if (room.hostId !== info.playerId) return send(ws, { type: 'error', message: 'Seul l’hôte peut lancer une revanche.' });
      clearTimers(room);
      room.status = 'waiting';
      room.players = room.players.filter((p) => !p.isAI);
      for (const p of room.players) { p.distance = 0; p.checkpoint = 0; p.score = 0; p.finished = false; p.finishTime = null; p.ready = false; p.vote = null; p.resultSent = false; }
      room.votes = {};
      return broadcast(room, { type: 'rematch', room: publicRoom(room) });
    }

    if (msg.type === 'leaveRoom') {
      removePlayer(ws);
      return send(ws, { type: 'left' });
    }

    return send(ws, { type: 'error', message: 'Action inconnue.' });
  });

  ws.on('close', () => removePlayer(ws));
  ws.on('error', () => removePlayer(ws));
});

// Heartbeat : ping toutes les 25 s ; une connexion qui ne répond pas est fermée.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, HEARTBEAT_MS).unref();

// Nettoyage : les salles de plus de 2 h sont supprimées.
setInterval(() => {
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    if (now - room.createdAt > 2 * 60 * 60 * 1000) deleteRoom(room);
  }
}, 15 * 60 * 1000).unref();

server.listen(PORT, () => {
  console.log(`Cime Rush — en écoute sur le port ${PORT}`);
});
