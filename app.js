/* =========================================================
   ShotTracker — app.js
   Vanilla JS. No frameworks. Data in IndexedDB.
   Sections:
     1. Configuration (shot types, locations, heatmap zones)
     2. IndexedDB data layer
     3. Navigation / screen routing
     4. Home + Location screens
     5. Tracking screen (the core practice loop)
     6. History screen
     7. Statistics screen
     8. Heatmap screen
     9. Service worker registration
   ========================================================= */

'use strict';

/* =========================================================
   1. CONFIGURATION
   ========================================================= */

// Each shot type and the locations it supports. Order = home screen order.
const SHOT_TYPES = [
  { id: '3PT',         emoji: '\u{1F3AF}', locations: ['Left Corner', 'Left Wing', 'Top', 'Right Wing', 'Right Corner'] },
  { id: 'Midrange',    emoji: '\u{1F3C0}', locations: ['Left Baseline', 'Left Elbow', 'Free Throw Line', 'Right Elbow', 'Right Baseline'] },
  { id: 'Free Throws', emoji: '\u{1F193}', locations: ['Free Throw'] },
  { id: 'Layups',      emoji: '\u{26F9}',  locations: ['Left', 'Center', 'Right'] },
  { id: 'Floaters',    emoji: '\u{1F30A}', locations: ['Left', 'Center', 'Right'] }
];

// Heatmap zones. `matches` lists [shotType, location] pairs that feed a zone.
// `d` is an SVG path tracing the real court region; cx/cy is the label anchor.
// `narrow` zones render the percentage only (rotated to fit the thin strip).
//
// Geometry (480x480 viewBox, basket at top):
//   basket centre  B = (240, 58)
//   key            x 188..292, baseline y=20 down to the free-throw line y=195
//   free-throw circle  centre (240,195) r=52  (small — stays well inside the arc)
//   3-point line   corner verticals at x=52 / x=428 (y 20..255),
//                  then a large arc of radius 272 about B, apex at (240, 330).
// The arc is traced as a shared polyline so the zone fills and the white court
// lines line up exactly, and the free-throw circle never crosses the arc.
const HEATMAP_ZONES = [
  // --- Paint / inside (Layups + Floaters share these zones) ---
  { id: 'paint-l', name: 'Paint Left',   short: 'L', narrow: true, matches: [['Layups', 'Left'],   ['Floaters', 'Left']],
    d: 'M188,20 L223,20 L223,195 L188,195 Z', cx: 205, cy: 107 },
  { id: 'paint-c', name: 'Paint Center', short: 'C', narrow: true, matches: [['Layups', 'Center'], ['Floaters', 'Center']],
    d: 'M223,20 L257,20 L257,195 L223,195 Z', cx: 240, cy: 107 },
  { id: 'paint-r', name: 'Paint Right',  short: 'R', narrow: true, matches: [['Layups', 'Right'],  ['Floaters', 'Right']],
    d: 'M257,20 L292,20 L292,195 L257,195 Z', cx: 275, cy: 107 },

  // --- Midrange (inside the arc, around the key) ---
  { id: 'mid-lb', name: 'Left Baseline',   short: 'L Base',  matches: [['Midrange', 'Left Baseline']],
    d: 'M52,20 L188,20 L188,130 L52,130 Z', cx: 120, cy: 78 },
  { id: 'mid-rb', name: 'Right Baseline',  short: 'R Base',  matches: [['Midrange', 'Right Baseline']],
    d: 'M292,20 L428,20 L428,130 L292,130 Z', cx: 360, cy: 78 },
  { id: 'mid-le', name: 'Left Elbow',      short: 'L Elbow', matches: [['Midrange', 'Left Elbow']],
    d: 'M52,130 L188,130 L188,324 L145,313 L110,297 L80,278 L52,255 Z', cx: 116, cy: 205 },
  { id: 'mid-re', name: 'Right Elbow',     short: 'R Elbow', matches: [['Midrange', 'Right Elbow']],
    d: 'M428,130 L292,130 L292,324 L335,313 L370,297 L400,278 L428,255 Z', cx: 364, cy: 205 },
  { id: 'mid-ft', name: 'Free Throw Line', short: 'FT',     matches: [['Midrange', 'Free Throw Line']],
    d: 'M188,195 L292,195 L292,324 L240,330 L188,324 Z', cx: 240, cy: 255 },

  // --- 3PT (outside the arc) ---
  { id: '3pt-lc', name: 'Left Corner',  short: 'L Cnr', narrow: true, rotate: true, matches: [['3PT', 'Left Corner']],
    d: 'M20,20 L52,20 L52,255 L20,255 Z', cx: 36, cy: 140 },
  { id: '3pt-rc', name: 'Right Corner', short: 'R Cnr', narrow: true, rotate: true, matches: [['3PT', 'Right Corner']],
    d: 'M428,20 L460,20 L460,255 L428,255 Z', cx: 444, cy: 140 },
  { id: '3pt-lw', name: 'Left Wing',    short: 'L Wing', matches: [['3PT', 'Left Wing']],
    d: 'M20,255 L52,255 L80,278 L110,297 L145,313 L160,318 L160,460 L20,460 Z', cx: 82, cy: 398 },
  { id: '3pt-rw', name: 'Right Wing',   short: 'R Wing', matches: [['3PT', 'Right Wing']],
    d: 'M460,255 L428,255 L400,278 L370,297 L335,313 L320,318 L320,460 L460,460 Z', cx: 398, cy: 398 },
  { id: '3pt-top', name: 'Top',         short: 'Top',   matches: [['3PT', 'Top']],
    d: 'M160,318 L185,324 L240,330 L295,324 L320,318 L320,460 L160,460 Z', cx: 240, cy: 410 }
];

// Decorative court lines, drawn on top of the coloured zones to recreate the
// reference half-court exactly. Arcs are traced as polylines that share the
// zone boundaries, so nothing looks misaligned.
const COURT_LINES =
  // outer boundary + key
  '<rect x="20" y="20" width="440" height="440" rx="4" fill="none"/>' +
  '<rect x="188" y="20" width="104" height="175" fill="none"/>' +
  // backboard + rim
  '<line x1="214" y1="44" x2="266" y2="44"/>' +
  '<line x1="240" y1="44" x2="240" y2="49"/>' +
  '<circle cx="240" cy="54" r="6" fill="none"/>' +
  // restricted-area arc under the basket
  '<path d="M214,58 L216,70 L226,79 L240,82 L254,79 L264,70 L266,58" fill="none"/>' +
  // free-throw circle: solid bottom half (away from basket)
  '<path d="M188,195 L195,221 L214,240 L240,247 L266,240 L285,221 L292,195" fill="none"/>' +
  // free-throw circle: dashed top half (inside the key)
  '<path d="M188,195 L195,169 L214,150 L240,143 L266,150 L285,169 L292,195" fill="none" stroke-dasharray="6 5"/>' +
  // 3-point line: corner verticals + the big arc (polyline matching the zones)
  '<path fill="none" d="M52,20 L52,255 L80,278 L110,297 L145,313 L185,324 L240,330 ' +
    'L295,324 L335,313 L370,297 L400,278 L428,255 L428,20"/>' +
  // half centre-circle at the bottom
  '<path d="M188,460 L195,434 L214,415 L240,408 L266,415 L285,434 L292,460" fill="none"/>';

/* =========================================================
   2. INDEXEDDB DATA LAYER
   A single object store "sessions". Each tracking run on the
   tracking screen is one session record, updated in place so
   every tap is instantly persisted.
   ========================================================= */

const DB_NAME = 'shottracker';
const DB_VERSION = 1;
const STORE = 'sessions';
let dbPromise = null;

// Open (and lazily create) the database. Returns a promise of IDBDatabase.
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        store.createIndex('dateTime', 'dateTime');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

// Insert a new session, resolving with its generated id.
async function addSession(session) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const req = tx.objectStore(STORE).add(session);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Overwrite an existing session record (used on every shot).
async function putSession(session) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const req = tx.objectStore(STORE).put(session);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Return all sessions, newest first.
async function getAllSessions() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => {
      const list = req.result || [];
      list.sort((a, b) => b.dateTime - a.dateTime); // newest first
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

/* =========================================================
   3. NAVIGATION / ROUTING
   ========================================================= */

const SCREENS = ['home', 'location', 'track', 'history', 'stats', 'heatmap'];

// Show one screen, hide the rest. Optionally refresh nav highlight.
function showScreen(name) {
  SCREENS.forEach((s) => {
    document.getElementById('screen-' + s).classList.toggle('active', s === name);
  });
  // Highlight bottom nav for the top-level destinations.
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === name);
  });
  window.scrollTo(0, 0);
}

// Wire up bottom nav buttons.
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dest = btn.dataset.nav;
    if (dest === 'history') renderHistory();
    if (dest === 'stats') renderStats();
    if (dest === 'heatmap') renderHeatmap();
    showScreen(dest);
  });
});

// Wire up every back button (data-back tells us where to go).
document.querySelectorAll('.back-btn').forEach((btn) => {
  btn.addEventListener('click', () => showScreen(btn.dataset.back));
});

/* =========================================================
   4. HOME + LOCATION SCREENS
   ========================================================= */

// Build the home screen shot-type buttons once at startup.
function renderHome() {
  const list = document.getElementById('shot-type-list');
  list.innerHTML = '';
  SHOT_TYPES.forEach((type) => {
    const btn = document.createElement('button');
    btn.className = 'big-btn';
    btn.innerHTML =
      '<span class="emoji">' + type.emoji + '</span>' +
      '<span>' + type.id + '</span>' +
      '<span class="chev">&#8250;</span>';
    btn.addEventListener('click', () => openLocations(type));
    list.appendChild(btn);
  });
}

// Show the location screen for the chosen shot type.
function openLocations(type) {
  document.getElementById('location-title').textContent = type.id;
  const list = document.getElementById('location-list');
  list.innerHTML = '';
  type.locations.forEach((loc) => {
    const btn = document.createElement('button');
    btn.className = 'big-btn';
    btn.innerHTML = '<span>' + loc + '</span><span class="chev">&#8250;</span>';
    btn.addEventListener('click', () => startTracking(type.id, loc));
    list.appendChild(btn);
  });
  showScreen('location');
}

/* =========================================================
   5. TRACKING SCREEN (core practice loop)
   ========================================================= */

// Live state for the active practice run.
let active = null;

// Build a YYYY-MM-DD string in local time.
function localDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

// Begin a new session and open the tracking screen.
async function startTracking(shotType, location) {
  const now = new Date();
  const session = {
    date: localDateStr(now),
    time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    dateTime: now.getTime(),
    shotType: shotType,
    location: location,
    makes: 0,
    attempts: 0,
    pct: 0,
    currentStreak: 0,
    longestStreak: 0
  };
  // Create the record up front so even a single tap is already saved.
  const id = await addSession(session);
  active = Object.assign({ id: id }, session);

  document.getElementById('track-shot-type').textContent = shotType;
  document.getElementById('track-location').textContent = location;
  refreshTrackUI(false);
  showScreen('track');
}

// Update the on-screen numbers from `active`.
function refreshTrackUI(animate) {
  const pct = active.attempts ? Math.round((active.makes / active.attempts) * 100) : 0;
  document.getElementById('stat-makes').textContent = active.makes;
  document.getElementById('stat-attempts').textContent = active.attempts;
  document.getElementById('stat-pct').textContent = pct + '%';
  document.getElementById('stat-streak').textContent = active.currentStreak;
  document.getElementById('stat-longest').textContent = active.longestStreak;

  if (animate) {
    pulse(document.getElementById('stat-makes'));
    pulse(document.getElementById('stat-attempts'));
  }
}

// Briefly add the "pop" animation class.
function pulse(el) {
  el.classList.remove('pop');
  // Force reflow so the animation can restart on rapid taps.
  void el.offsetWidth;
  el.classList.add('pop');
}

// Record a make or a miss. Saves instantly. No confirmation.
async function recordShot(isMake) {
  if (!active) return;
  active.attempts += 1;
  if (isMake) {
    active.makes += 1;
    active.currentStreak += 1;
    if (active.currentStreak > active.longestStreak) {
      active.longestStreak = active.currentStreak;
    }
  } else {
    active.currentStreak = 0;
  }
  active.pct = Math.round((active.makes / active.attempts) * 100);

  refreshTrackUI(true);

  // Visual flash feedback on the pressed button.
  const btn = isMake ? document.getElementById('btn-make') : document.getElementById('btn-miss');
  const cls = isMake ? 'flash-make' : 'flash-miss';
  btn.classList.remove(cls);
  void btn.offsetWidth;
  btn.classList.add(cls);

  // Persist (fire-and-forget; errors logged but never block the UI).
  putSession({
    id: active.id, date: active.date, time: active.time, dateTime: active.dateTime,
    shotType: active.shotType, location: active.location,
    makes: active.makes, attempts: active.attempts, pct: active.pct,
    currentStreak: active.currentStreak, longestStreak: active.longestStreak
  }).catch((e) => console.error('save failed', e));
}

document.getElementById('btn-make').addEventListener('click', () => recordShot(true));
document.getElementById('btn-miss').addEventListener('click', () => recordShot(false));

/* =========================================================
   6. HISTORY SCREEN
   ========================================================= */

// Pick a color for a percentage (shared by history bars + breakdowns).
function pctColor(pct, attempts) {
  if (!attempts) return 'var(--z-empty)';
  if (pct < 35) return 'var(--z-darkred)';
  if (pct < 45) return 'var(--z-orange)';
  if (pct < 55) return 'var(--z-yellow)';
  if (pct < 65) return 'var(--z-lightgreen)';
  return 'var(--z-green)';
}

// Friendly date like "Sun, Jun 14".
function prettyDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

async function renderHistory() {
  const wrap = document.getElementById('history-list');
  const sessions = await getAllSessions();
  // Only show sessions with at least one attempt (skip empty ones the user backed out of).
  const real = sessions.filter((s) => s.attempts > 0);

  if (!real.length) {
    wrap.innerHTML = '<p class="empty-note">No sessions yet.<br>Go shoot some hoops! \u{1F3C0}</p>';
    return;
  }

  wrap.innerHTML = '';
  real.forEach((s) => {
    const pct = s.attempts ? Math.round((s.makes / s.attempts) * 100) : 0;
    const card = document.createElement('div');
    card.className = 'session-card';
    card.innerHTML =
      '<div class="session-card-top">' +
        '<div><div class="session-title">' + s.shotType + '</div>' +
        '<div class="session-loc">' + s.location + '</div></div>' +
        '<div class="session-date">' + prettyDate(s.date) + '<br>' + s.time + '</div>' +
      '</div>' +
      '<div class="session-stats">' +
        '<span class="session-pct" style="color:' + pctColor(pct, s.attempts) + '">' + pct + '%</span>' +
        '<span class="session-makeline">' + s.makes + ' / ' + s.attempts + ' made</span>' +
      '</div>' +
      '<div class="bar"><div class="bar-fill" style="width:' + pct + '%;background:' + pctColor(pct, s.attempts) + '"></div></div>' +
      '<div class="session-detail"><div class="session-detail-inner">' +
        detailItem('Makes', s.makes) +
        detailItem('Attempts', s.attempts) +
        detailItem('Misses', s.attempts - s.makes) +
        detailItem('Percentage', pct + '%') +
        detailItem('Longest streak', s.longestStreak) +
        detailItem('Time', s.time) +
      '</div></div>';

    // Tap to expand/collapse the detail block.
    card.addEventListener('click', () => {
      card.querySelector('.session-detail').classList.toggle('open');
    });
    wrap.appendChild(card);
  });
}

function detailItem(label, value) {
  return '<div class="detail-item"><b>' + label + '</b>' + value + '</div>';
}

/* =========================================================
   7. STATISTICS SCREEN
   ========================================================= */

async function renderStats() {
  const root = document.getElementById('stats-content');
  const sessions = (await getAllSessions()).filter((s) => s.attempts > 0);

  if (!sessions.length) {
    root.innerHTML = '<p class="empty-note">No stats yet.<br>Track some shots to see your numbers.</p>';
    return;
  }

  // --- Overall ---
  let totalMakes = 0, totalAttempts = 0, longestEver = 0;
  sessions.forEach((s) => {
    totalMakes += s.makes;
    totalAttempts += s.attempts;
    if (s.longestStreak > longestEver) longestEver = s.longestStreak;
  });
  const overallPct = totalAttempts ? Math.round((totalMakes / totalAttempts) * 100) : 0;

  // Average percentage over the last 7 sessions (sessions are newest-first).
  const last7 = sessions.slice(0, 7);
  const avg7 = last7.length
    ? Math.round(last7.reduce((sum, s) => sum + (s.makes / s.attempts) * 100, 0) / last7.length)
    : 0;

  // --- Per category ---
  // Everything inside the arc (Midrange, Layups, Floaters) is one field-goal
  // bucket. Free throws are kept entirely separate. 3PT is its own bucket.
  const byCat = aggregate(sessions, (s) => shotCategory(s.shotType));
  // --- Per location (labelled with shot type to disambiguate) ---
  const byLoc = aggregate(sessions, (s) => s.shotType + ' • ' + s.location);

  let html = '';

  // Overall section
  html += '<div><div class="stat-section-title">Overall</div><div class="overall-grid">' +
    overallCard(totalMakes, 'Total Makes') +
    overallCard(totalAttempts, 'Total Attempts') +
    overallCard(overallPct + '%', 'Overall %') +
    overallCard(sessions.length, 'Sessions') +
    overallCard(longestEver, 'Longest Streak') +
    overallCard(avg7 + '%', 'Avg (last 7)') +
    '</div></div>';

  // By category — fixed order so it always reads 3PT, FG, Free Throws.
  const catOrder = ['3PT', 'Midrange / FG', 'Free Throws'];
  html += '<div><div class="stat-section-title">By Category</div>' +
    catOrder.filter((k) => byCat[k]).map((k) => breakdownRow(k, byCat[k])).join('') + '</div>';

  // By location
  html += '<div><div class="stat-section-title">By Location</div>' +
    Object.keys(byLoc).map((k) => breakdownRow(k, byLoc[k])).join('') + '</div>';

  root.innerHTML = html;
}

// Map a shot type to its scoring category.
// Inside-the-arc shots all count as field goals; free throws stand alone.
function shotCategory(shotType) {
  if (shotType === '3PT') return '3PT';
  if (shotType === 'Free Throws') return 'Free Throws';
  return 'Midrange / FG'; // Midrange, Layups, Floaters
}

// Group sessions by a key function, summing makes/attempts.
function aggregate(sessions, keyFn) {
  const out = {};
  sessions.forEach((s) => {
    const k = keyFn(s);
    if (!out[k]) out[k] = { makes: 0, attempts: 0 };
    out[k].makes += s.makes;
    out[k].attempts += s.attempts;
  });
  return out;
}

function overallCard(value, label) {
  return '<div class="overall-card"><div class="big">' + value + '</div><div class="lbl">' + label + '</div></div>';
}

function breakdownRow(name, agg) {
  const pct = agg.attempts ? Math.round((agg.makes / agg.attempts) * 100) : 0;
  return '<div class="breakdown-row">' +
    '<div><div class="breakdown-name">' + name + '</div>' +
    '<div class="breakdown-sub">' + agg.makes + ' / ' + agg.attempts + '</div></div>' +
    '<div class="breakdown-pct" style="color:' + pctColor(pct, agg.attempts) + '">' + pct + '%</div>' +
    '</div>';
}

/* =========================================================
   8. HEATMAP SCREEN
   ========================================================= */

async function renderHeatmap() {
  const sessions = (await getAllSessions()).filter((s) => s.attempts > 0);

  // Tally makes/attempts per zone.
  const tally = {};
  HEATMAP_ZONES.forEach((z) => { tally[z.id] = { makes: 0, attempts: 0 }; });
  sessions.forEach((s) => {
    HEATMAP_ZONES.forEach((z) => {
      const hit = z.matches.some((m) => m[0] === s.shotType && m[1] === s.location);
      if (hit) {
        tally[z.id].makes += s.makes;
        tally[z.id].attempts += s.attempts;
      }
    });
  });

  // Build the SVG court in three layers so it reads cleanly:
  //   1. coloured zone fills (tappable)
  //   2. white court lines on top
  //   3. text labels on top of everything (non-interactive)
  let zonesSvg = '';
  let labelsSvg = '';

  HEATMAP_ZONES.forEach((z) => {
    const t = tally[z.id];
    const pct = t.attempts ? Math.round((t.makes / t.attempts) * 100) : 0;
    const fill = pctColor(pct, t.attempts);
    // CSS var() is invalid in SVG presentation attributes, so set fill via inline style.
    zonesSvg += '<path class="zone" id="zone-' + z.id + '" data-zone="' + z.id +
      '" d="' + z.d + '" style="fill:' + fill + '"/>';

    const value = t.attempts ? pct + '%' : '–';
    if (z.narrow) {
      // Narrow zones (paint strips, corners): percentage only, rotated upright
      // so it reads cleanly inside the thin vertical strip.
      const rot = z.rotate ? ' transform="rotate(-90 ' + z.cx + ' ' + z.cy + ')"' : '';
      labelsSvg += '<text class="zone-pct" x="' + z.cx + '" y="' + (z.cy + 4) + '"' + rot + '>' + value + '</text>';
    } else {
      labelsSvg += '<text class="zone-label" x="' + z.cx + '" y="' + (z.cy - 5) + '">' + z.short + '</text>';
      labelsSvg += '<text class="zone-pct" x="' + z.cx + '" y="' + (z.cy + 13) + '">' + value + '</text>';
    }
  });

  const svg =
    '<svg class="court-svg" viewBox="0 0 480 480" xmlns="http://www.w3.org/2000/svg">' +
      '<g class="zones">' + zonesSvg + '</g>' +
      '<g class="court-lines">' + COURT_LINES + '</g>' +
      '<g class="zone-labels">' + labelsSvg + '</g>' +
    '</svg>';

  document.getElementById('heatmap-container').innerHTML = svg;

  // Hide any previous detail readout.
  document.getElementById('zone-detail').classList.add('hidden');

  // Tap handler: show makes / attempts / percentage for the tapped zone.
  document.querySelectorAll('.zone').forEach((path) => {
    path.addEventListener('click', () => {
      const z = HEATMAP_ZONES.find((zz) => zz.id === path.dataset.zone);
      const t = tally[z.id];
      const pct = t.attempts ? Math.round((t.makes / t.attempts) * 100) : 0;

      // Highlight the selected zone.
      document.querySelectorAll('.zone').forEach((r) => r.classList.remove('selected'));
      document.getElementById('zone-' + z.id).classList.add('selected');

      document.getElementById('zone-detail-name').textContent = z.name;
      document.getElementById('zone-detail-makes').textContent = t.makes;
      document.getElementById('zone-detail-attempts').textContent = t.attempts;
      document.getElementById('zone-detail-pct').textContent = pct + '%';
      document.getElementById('zone-detail').classList.remove('hidden');
    });
  });
}

/* =========================================================
   9. SERVICE WORKER + STARTUP
   ========================================================= */

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // Registered relative to the page so it works in any GitHub Pages subpath.
    navigator.serviceWorker.register('service-worker.js').catch((e) => {
      console.warn('Service worker registration failed:', e);
    });
  });
}

// Kick things off.
renderHome();
showScreen('home');
