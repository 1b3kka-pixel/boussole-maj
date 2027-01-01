/* Boussole — app Android. Une seule page qui se lit de haut en bas. */
(() => {
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const EST = [5, 15, 30, 60, 90, 120];
// Dec 23 : les chansons sont retirées (elle ne s'y retrouvait pas). Le temps se dit en mots simples, jamais en chiffres.
const inSongs = ms => ms <= 10 * 60e3 ? 'bientôt' : ms <= 45 * 60e3 ? 'dans un moment' : ms <= 3 * 3600e3 ? 'dans un bon moment' : 'plus tard';
const fmtD = m => { m = Math.round(m); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''); };
const hm = d => new Date(d).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'});
const mmss = ms => { const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const Q = [{n:'En premier',d:'Important et urgent',c:'var(--tim)'},{n:'À planifier',d:'Important, pas urgent',c:'var(--pro)'},{n:'À expédier vite',d:'Urgent, peu important',c:'var(--amb)'},{n:'Plus tard',d:'Ni important ni urgent',c:'#cfcdc7'}];
const qOf = t => t.imp && t.urg ? 0 : t.imp ? 1 : t.urg ? 2 : 3;
const IC = {play:'<svg viewBox="0 0 12 12"><path d="M3 1.5v9l7.5-4.5z" fill="currentColor"/></svg>',ok:'<svg viewBox="0 0 12 12"><path d="M2 6.5l2.6 2.6L10 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',undo:'<svg viewBox="0 0 12 12"><path d="M4 2.5L1.5 5 4 7.5M2 5h5a3 3 0 010 6H5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'};
const LS = {get(k, d){try{const v = localStorage.getItem(k); return v ? JSON.parse(v) : d}catch(e){return d}}, set(k, v){try{localStorage.setItem(k, JSON.stringify(v))}catch(e){}}};
const BS = window.BS;

let tasks = LS.get('bs_tasks', {});
let settings = {start: '09:00', end: '18:00', ...LS.get('bs_settings', {})};
let evs = LS.get('bs_evs', null);           // cache de l'agenda
if (evs) evs = evs.map(x => ({...x, s: new Date(x.s), e: new Date(x.e)}));
let calState = settings.ics ? (evs ? 'ok' : 'loading') : 'off', calMsg = '';
let skip = [], openId = null, pending = false, setOpen = false;
let aiBusy = false, aiMsg = '', notif = {ok: null, exact: 'granted'};
document.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('set')) setOpen = e.target.open; }, true);

/* sauvegarde : rien ne se perd, ni l'historique ni ce qui est à venir */
let bkTimer = null, lastBackup = LS.get('bs_bk_at', 0);
function backup(){ LS.set('bs_at', Date.now()); clearTimeout(bkTimer); bkTimer = setTimeout(() => {
  const snap = {v: 1, at: Date.now(), tasks, settings: {...settings}, evs};
  BS.backupSave(snap).then(() => { lastBackup = snap.at; LS.set('bs_bk_at', lastBackup); }).catch(() => {}); }, 1500); }
async function restoreIfNeeded(){
  try { const b = await BS.backupLoad(); if (!b) return;
    const localAt = LS.get('bs_at', 0), localN = Object.keys(tasks).length, bN = Object.keys(b.tasks || {}).length;
    if ((!localAt || localN === 0) && bN > 0) {
      tasks = {...(b.tasks || {}), ...tasks};
      settings = {...settings, ...b.settings, key: settings.key || b.settings.key, ics: settings.ics || b.settings.ics};
      if (!evs && Array.isArray(b.evs)) evs = b.evs.map(x => ({...x, s: new Date(x.s), e: new Date(x.e)}));
      LS.set('bs_tasks', tasks); LS.set('bs_settings', settings); LS.set('bs_at', b.at); restored = true; }
  } catch (e) {} }
let restored = false;
const saveTasks = () => { LS.set('bs_tasks', tasks); backup(); };
function put(t){ tasks[t.id] = t; saveTasks(); render(); }
function del(id){ delete tasks[id]; saveTasks(); render(); }
/* ---------- mode silencieux : aucune notification, ni son, ni lumière ---------- */
const muteOn = () => { const m = settings.mute; return !!m && (m.until === -1 || Date.now() < m.until); };
let muteOpen = false;
const BELL = '<path d="M6 13.5h12l-1.5-2V9a4.5 4.5 0 0 0-9 0v2.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M10 16.5a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>';
function muteHtml(){ const on = muteOn(), u = on && settings.mute.until;
  return `<button class="muteb${on ? ' on' : ''}" data-act="mute" aria-label="${on ? 'Réactiver les notifications' : 'Mode silencieux'}"><svg viewBox="0 0 24 24" width="18" height="18">${BELL}${on ? '<path d="M5 5l14 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' : ''}</svg></button>${on ? `<span class="mutet">${u === -1 ? 'Silence' : 'Silence jusqu’à ' + hmw(u)}</span>` : ''}
  <div class="mfan${muteOpen ? ' on' : ''}" data-act="muteclose"><div class="mbox"><div class="mh">Silence : aucune notification, ni son, ni lumière.</div>${[['60', '1 heure'], ['180', '3 heures'], ['-1', 'Jusqu’à ce que je réactive']].map(([m, l]) => `<div class="rs" data-act="muteset" data-m="${m}">${l}${m === '-1' ? '<small>touche la cloche pour réactiver</small>' : ''}</div>`).join('')}</div></div>`; }
let sig = null, appV = '';
function sigRefresh(){ if (!BS.sigInfo) return; BS.sigInfo().then(r => { const k = JSON.stringify(r); if (r && r.v >= 7 && !settings.sig6) { settings = {...settings, sigStyle: 6, sig6: true}; saveSettings(); } if (r && r.v >= 3 && BS.setSigStyle) BS.setSigStyle(settings.sigStyle || (r.v >= 7 ? 6 : 1)); if (r && r.v >= 8 && BS.sleepInfo) BS.sleepInfo().then(z => { if (JSON.stringify(z) !== JSON.stringify(sleepI)) { sleepI = z; render(); } }); if (k !== JSON.stringify(sig)) { sig = r; render(); sleepSync(); } }).catch(() => {}); if (BS.appVersion && !appV) BS.appVersion().then(v => { appV = v; }); }
setTimeout(sigRefresh, 1500); document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(sigRefresh, 800); });
function saveSettings(){ LS.set('bs_settings', settings); backup(); render(); }
const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const all = () => Object.values(tasks);
const sorted = l => l.sort((a, b) => qOf(a) - qOf(b) || (a.est || 15) - (b.est || 15) || (a.created || 0) - (b.created || 0));
const todo = () => sorted(all().filter(t => t.status !== 'done'));
const active = () => all().find(t => t.status === 'doing') || null;
const elapsed = o => (o.acc || 0) + (o.runAt ? Date.now() - o.runAt : 0);
const sameDay = ts => ts && new Date(ts).toDateString() === new Date().toDateString();
const today = () => new Date().toDateString();
function dayBounds(){ const n = new Date(), wk = weekMode(n) === 'travail', p = s => { const [h, m] = s.split(':').map(Number), d = new Date(n); d.setHours(h, m || 0, 0, 0); return d; }; return {n, s: p(wk ? WORK[0][0] : settings.start), e: p(wk ? WORK[2][1] : settings.end)}; }
function calib(){ const d = all().filter(t => t.status === 'done' && t.real && t.est).sort((a, b) => b.doneAt - a.doneAt).slice(0, 20); return {r: d.length < 3 ? null : d.reduce((s, t) => s + t.real, 0) / d.reduce((s, t) => s + t.est, 0)}; }
const ratioTxt = r => '×' + r.toFixed(1).replace('.', ',');

/* ---------- calendrier d'alternance + routines ---------- */
function wkKey(d = new Date()){ const t = new Date(d); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return t.toDateString(); }
const SCHOOL = (window.PERSO && PERSO.school) || {};
/* ---------- jours fériés (France) : calculés, aucune saisie ---------- */
const FERIE_C = {};
function feries(y){ if (FERIE_C[y]) return FERIE_C[y];
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  const P = new Date(y, mo - 1, da), add = (n) => new Date(y, mo - 1, da + n), key = x => `${x.getMonth() + 1}-${x.getDate()}`, out = {};
  [[new Date(y, 0, 1), 'Jour de l’an'], [add(1), 'Lundi de Pâques'], [new Date(y, 4, 1), 'Fête du travail'], [new Date(y, 4, 8), '8 mai'], [add(39), 'Ascension'], [add(50), 'Lundi de Pentecôte'], [new Date(y, 6, 14), '14 juillet'], [new Date(y, 7, 15), 'Assomption'], [new Date(y, 10, 1), 'Toussaint'], [new Date(y, 10, 11), '11 novembre'], [new Date(y, 11, 25), 'Noël']].forEach(([x, n]) => { out[key(x)] = n; });
  return (FERIE_C[y] = out); }
// Lundi de Pentecôte : souvent travaillé (journée de solidarité). PERSO.pentecote = false si ton entreprise le travaille.
const OFF = {'2026-12-24': 'veille de Noël'}; // jours off en plus des fériés
const offOf = d => OFF[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`];
const ferLbl = d => offOf(d) ? 'off' : 'férié';
const ferie = (d = new Date()) => { const o = offOf(d); if (o) return o; const n = feries(d.getFullYear())[`${d.getMonth() + 1}-${d.getDate()}`]; return n && !(n === 'Lundi de Pentecôte' && window.PERSO && PERSO.pentecote === false) ? n : null; };
function weekMode(d = new Date()){ const m = new Date(wkKey(d)), k = `${m.getFullYear()}-${String(m.getMonth()+1).padStart(2,'0')}-${String(m.getDate()).padStart(2,'0')}`, wd = ((d.getDay() + 6) % 7) + 1;
  if (wd > 5 || ferie(d)) return 'x'; if (SCHOOL[k] && SCHOOL[k].includes(String(wd))) return 'ecole'; return 'travail'; }
const ROUT = [{id: 'courses', title: 'Courses', dur: 30, at: {travail: '18:00', ecole: '17:30', x: '18:00'}, avant: 'Préparer ta liste et tes sacs', am: 15}]; // tous les jours (elle y va toujours), sans rien demander
const PRF = Object.assign({qui: 'une personne active', travail: 'employeur, manager', ville: 'Paris', ecole: 'formation', bureau: 'entreprise'}, (window.PERSO && PERSO.profil) || {});
// Magasins : fermés le 25/12, le 1/1 et le 1/5 ; le dimanche, ouverts surtout le matin.
const shopsClosed = d => ['12-25', '1-1', '5-1'].includes(`${d.getMonth() + 1}-${d.getDate()}`);
function routs(d = new Date()){ const m = weekMode(d); return ROUT.filter(r => r.at[m] && !(r.id === 'courses' && shopsClosed(d))).map(r => ({...r, at: r.id === 'courses' && d.getDay() === 0 ? '10:30' : r.at[m]})); }
function rState(id){ const r = settings.rday; return r && r.day === today() ? r[id] || null : null; }
/* ---------- imprévu : un geste, tout est prêt ---------- */
const IMPR = [['malade', 'annuler et me reposer', 'Je suis malade'], ['retard', 'prévenir', 'Je suis en retard'], ['transport', 'autre trajet', 'Transports bloqués'], ['fatigue', 'alléger ma journée', 'Pas la force']];
const impOn = () => { const i = settings.imp; return i && Date.now() < i.until ? i : null; };
const douxOn = () => { const i = impOn(); return !!(i && (i.r === 'malade' || i.r === 'fatigue')); };
const hidEv = x => { const i = impOn(); return !!(i && (i.hide || []).includes(x.id)); };
function impMsg(r, x){ const t = x ? shortT(x).toLowerCase() : '';
  return r === 'malade' ? `Coucou ! Je suis malade, je ne vais pas pouvoir venir${t ? ' (' + t + ')' : ''} 😔 On se fait ça une autre fois ?`
    : r === 'fatigue' ? `Coucou ! Je n’ai pas la force aujourd’hui, je préfère me reposer${t ? ' et annuler (' + t + ')' : ''} 😔 On se voit bientôt ?`
    : r === 'retard' ? `Coucou ! J’ai un peu de retard, j’arrive dès que possible. Commencez sans moi 🙏`
    : `Coucou ! Les transports sont bloqués, je vais avoir du retard. J’arrive dès que possible !`; }
function impDo(r){ const N = Date.now(), nx = (evs || []).filter(x => !x.allDay && +x.e > N && +x.s < N + 36 * 3600e3).sort((a, b) => a.s - b.s)[0] || null, cancel = r === 'malade' || r === 'fatigue';
  const done = cancel ? [nx ? `${shortT(nx)} caché dans Boussole` : 'Rien de prévu à annuler', 'Mode doux pendant 2 jours : seulement l’urgent et important', 'Plus de signal de départ'] : r === 'retard' ? ['Plus de signal de départ pour ce rendez-vous'] : ['Je cherche un autre trajet'];
  settings = {...settings, imp: {r, at: N, until: N + (cancel ? 48 : 3) * 3600e3, hide: nx ? [nx.id] : [], msg: impMsg(r, nx), done}};
  if (nx && !cancel) stepJump[nx.id] = 99; if (r === 'transport') setTimeout(liveTrips, 300);
  saveSettings(); }
let fanOpen = false;
const fanSet = v => { fanOpen = v; const f = $('#fan'); if (f) f.classList.toggle('on', v); };
function impHtml(){ return `<button class="impb" id="impb" aria-label="Imprévu">Imprévu<svg viewBox="0 0 12 12" width="12" height="12"><path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button><div class="fan${fanOpen ? ' on' : ''}" id="fan"><div class="fbox">${IMPR.map(x => `<div class="rs" data-r="${x[0]}">${x[2]}<small>${x[1]}</small></div>`).join('')}</div></div>`; }
const CARE = ['Des mouchoirs à côté de toi', 'Un grand verre d’eau, maintenant', 'Sirop ou pastilles pour la gorge', 'Une boisson chaude, avec du miel', 'Un plaid et ton lit', 'Ton téléphone chargé, près de toi'];
function careHtml(i){ const ok = i.care || [];
  return `<div class="imps"><div class="k">Prends soin de toi</div><h2>Ce qu’il te faut.</h2><div class="care">${CARE.map((c, n) => `<button class="${ok.includes(n) ? 'on' : ''}" data-act="care" data-n="${n}"><i></i>${c}</button>`).join('')}</div>
  <p class="cnote">Si ça ne passe pas d’ici quelques jours, appelle ton médecin.</p><button class="go" data-act="impok">C’est bon</button></div>`; }
function impSheet(){ const i = impOn(); if (!i || i.seen) return ''; if (i.sent && i.r === 'malade') return careHtml(i); return `<div class="imps"><div class="k">Imprévu</div><h2>${i.r === 'malade' || i.r === 'fatigue' ? 'Repose-toi.' : i.r === 'retard' ? 'Pas de panique.' : 'On trouve un autre chemin.'}</h2>
  <div class="bub">${esc(i.msg)}</div><button class="send" data-act="wa" data-msg="${esc(i.msg)}">Envoyer sur WhatsApp</button>
  <div class="idone">${i.done.map(d => `<div>${esc(d)}</div>`).join('')}</div><button class="go" data-act="impok">C’est bon</button><button class="iundo" data-act="impundo">Finalement non, tout remettre comme avant</button></div>`; }
(() => { let down = false, moved = false, y0 = 0;
  const rsAt = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.closest('.rs'); };
  const hl = r => document.querySelectorAll('.rs').forEach(x => x.classList.toggle('hl', x === r));
  document.addEventListener('pointerdown', e => { const b = e.target.closest('#impb'); if (!b) return; down = true; moved = false; y0 = e.clientY; fanSet(true); try { b.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); });
  document.addEventListener('pointermove', e => { if (!down) return; if (Math.abs(e.clientY - y0) > 12) moved = true; hl(rsAt(e.clientX, e.clientY)); });
  document.addEventListener('pointerup', e => { if (!down) return; down = false; const r = rsAt(e.clientX, e.clientY); hl(null); if (r) { fanSet(false); impDo(r.dataset.r); } else if (moved) fanSet(false); });
  document.addEventListener('click', e => { const f = e.target.closest('#fan'); if (!f) return; const r = e.target.closest('.rs'); fanSet(false); if (r) impDo(r.dataset.r); }); })();
function allEvs(){ const n = new Date(), out = (evs || []).filter(x => !x.allDay && !hidEv(x));
  for (const r of routs()) { if (rState(r.id) === 'skip') continue; const [h, m] = r.at.split(':').map(Number), s = new Date(n); s.setHours(h, m || 0, 0, 0); out.push({title: r.title, s, e: new Date(+s + r.dur * 60000), rid: r.id}); }
  return out.sort((a, b) => a.s - b.s); }
function routHtml(){ return ''; }
function routHtmlOld(){ const md = weekMode(), n = Date.now(); return routs().filter(r => !rState(r.id)).map(r => { const [h, m] = r.at.split(':').map(Number), s = new Date(); s.setHours(h, m || 0, 0, 0); if (+s + r.dur * 60000 < n) return '';
  return `<section class="card"><div class="qh"><strong>${esc(r.title)} ce soir vers ${hm(s)} ?</strong><small>${md === 'ecole' ? 'jour d’école' : md === 'travail' ? 'jour de travail' : ''}</small></div><div class="acts" style="margin-top:6px"><button class="btn" data-act="rkeep" data-r="${r.id}">Je garde</button><button class="btn ghost" data-act="rskip" data-r="${r.id}">Pas aujourd’hui</button></div></section>`; }).join(''); }

const MARGE = 15; // minutes de marge avant une fin ou un rendez-vous
/* ---------- enchaînement ---------- */
function planOn(){ const p = settings.plan; return p && p.day === today() && Array.isArray(p.ids) && p.ids.length ? p : null; }
function sched(p){ const ev = allEvs().map(x => ({s: +x.s, e: +x.e})); let cur = p.start; const out = [];
  for (const id of p.ids) { const t = tasks[id]; if (!t) continue; let mv = true; while (mv) { mv = false; for (const x of ev) if (cur >= x.s && cur < x.e) { cur = x.e; mv = true; } }
    const d = (t.est || 15) * 60000; const nx = ev.filter(x => x.s >= cur).reduce((a, x) => Math.min(a, x.s), Infinity); if (cur + d > nx) { cur = ev.find(x => x.s === nx).e; mv = true; while (mv) { mv = false; for (const x of ev) if (cur >= x.s && cur < x.e) { cur = x.e; mv = true; } } }
    out.push({t, s: cur, e: cur + d}); cur += d; } return out; }
function planTarget(p){ const b = sched(p), N = Date.now(), i = b.findIndex(x => x.s <= N && N < x.e), cur = b[i];
  if (cur && cur.t.status !== 'done') { const nx = b[i + 1]; return {key: 'plan:' + cur.t.id + ':run', plan: 1, kind: 'run', tid: cur.t.id, title: cur.t.title, dur: (cur.e - cur.s) / 60000, acc: 0, runAt: cur.s, sub: nx ? `ensuite « ${nx.t.title} » à ${hm(nx.s)}` : 'dernière tâche de ton enchaînement'}; }
  const j = b.findIndex(x => x.s > N); if (j < 0) return null; const nx = b[j], from = Math.max(cur ? cur.s : j > 0 ? b[j - 1].e : (p.created || p.start), Math.min(N, p.created || N));
  return {key: 'plan:' + nx.t.id + ':wait', plan: 1, kind: 'wait', tid: nx.t.id, title: nx.t.title, dur: Math.max(1, (nx.s - from) / 60000), acc: 0, runAt: nx.s - Math.max(60000, nx.s - from), sub: `avant « ${nx.t.title} », à ${hm(nx.s)}`}; }
function evTarget(){ const l = allEvs().filter(x => sameDay(+x.s)), N = Date.now(), i = l.findIndex(x => +x.s <= N && N < +x.e), c = l[i];
  if (c) { const nx = l.find(x => +x.s >= +c.e); return {key: 'ev:' + (+c.s) + ':run', plan: 1, ev: 1, kind: 'run', title: c.title, dur: (c.e - c.s) / 60000, acc: 0, runAt: +c.s, sub: nx ? `ensuite « ${nx.title} » à ${hm(nx.s)}` : 'dernier rendez-vous de la journée'}; }
  const j = l.findIndex(x => +x.s > N); if (j < 0) return null; const nx = l[j], ds = +dayBounds().s, from = Math.max(j > 0 ? +l[j - 1].e : (ds < N ? ds : N - 3600000), N - 12 * 3600000);
  return {key: 'ev:' + (+nx.s) + ':wait', plan: 1, ev: 1, kind: 'wait', x: nx, title: nx.title, dur: Math.max(1, (nx.s - from) / 60000), acc: 0, runAt: +nx.s - Math.max(60000, nx.s - from), sub: `avant « ${nx.title} », à ${hm(nx.s)}`}; }
function setPlan(pl){ settings = {...settings, plan: pl}; saveSettings(); }
function target(){ const a = active(); if (a) return {key: a.id, title: a.title, ctx: a.ctx, dur: a.dur || a.est || 15, acc: a.acc, runAt: a.runAt}; const p = planOn(); if (p) { const pt = planTarget(p); if (pt) return pt; } return evTarget(); }
function pauseOthers(id){ for (const t of all()) if (t.status === 'doing' && t.id !== id) tasks[t.id] = {...t, status: 'todo', acc: elapsed(t), runAt: null}; }

/* ---------- partir à l’heure : colonne des étapes, signaux, affaires ---------- */
const STEPC = ['#a8d5c2', '#9cc3e6', '#b6a9e8', '#f3c77b', '#f4b8a8', '#c9dba4'];
let live = LS.get('bs_live') || {}, liveBusy = false;
async function liveTrips(){
  if (!PRIMOK() || liveBusy || !BS.trajet || !evs) return; const N = Date.now(); liveBusy = true;
  try { for (const x of evs) { const p = prepOf(x); if (!p || !p.sortie || !x.loc || +x.s < N) continue; const r = prepFor(x); if (!r || N < r.start - 4 * 3600e3 || N > +x.s) continue;
      const o = live[x.id], age = o ? N - o.at : Infinity; if (age < (N >= r.start ? 5 : 15) * MIN) continue;
      let t = null; try { t = await BS.trajet({ prim: settings.prim, home: settings.home }, x.loc, +x.s - AVANCE * MIN); if (t && t.err === 'lieu' && PRF.ville && !String(x.loc).toLowerCase().includes(String(PRF.ville).toLowerCase())) t = await BS.trajet({ prim: settings.prim, home: settings.home }, x.loc + ', ' + PRF.ville, +x.s - AVANCE * MIN); } catch (e) { if (e && e.code === 'auth') { primState = 'auth'; break; } }
      if (t && t.min) { const before = r.dep; live[x.id] = {...t, prev: p.trajet}; primState = 'ok'; LS.set('bs_live', live); const nr = prepFor(x); if (Math.abs(nr.dep - before) >= 3 * MIN) syncNotifs(); }
      else if (t && t.err) { primState = t.err; primWhat = x.title; } }
  } finally { liveBusy = false; } }
let primState = null, primWhat = '', tripTest = '';
const AVANCE = 10; // minutes d'avance à l'arrivée
function ticketHtml(b, leave, arr){ const walk = leave ? Math.round((b.at - leave) / MIN) : 0, sub = [b.stop ? 'Arrêt ' + b.stop : '', walk >= 2 ? walk + ' min à pied' : '', AVANCE + ' min d’avance'].filter(Boolean).join(' · ');
  return `<span class="tkt"><span class="bdg">${esc(b.code || (b.mode || 'Bus').slice(0, 4))}</span><span class="tt">${hm(b.at)}</span><span class="td">→ ${hm(arr)}</span><span class="ts">${esc(sub)}</span></span>`; }
const busTxt = b => b && b.at ? `${b.mode || 'Bus'} ${b.code} à ${hmw(b.at)}${b.stop ? ', arrêt ' + b.stop : ''}` : '';
function liveLine(r){ const v = r.lv, arr = `tu arrives à ${hmw(r.arr)}, avec ${AVANCE} min d’avance`; if (!v) return `${fmtD(r.tr)} de trajet · ${arr}`;
  if (v.bus && v.bus.at) return ticketHtml(v.bus, v.leave, r.arr) + (v.dis && v.dis.length ? `<span class="warn">${esc(v.dis.join(', '))} perturbé${v.dis.length > 1 ? 's' : ''}</span>` : ''); const more = v.prev ? v.min - v.prev : 0;
  if (v.dis && v.dis.length) return `<span class="warn">${esc(v.dis.join(', '))} perturbé${v.dis.length > 1 ? 's' : ''}${more >= 3 ? ` : pars ${fmtD(more)} plus tôt` : ''}</span>`;
  return `${esc((v.lines || []).join(' puis ') || 'Trajet')} · ${fmtD(v.min)} en ce moment · ${arr}`; }
const SOCIAL_RE = /d[îi]ner|soir[ée]e|anniv|ap[ée]ro|brunch|d[ée]j(eu|\b)|resto|restaurant|f[êe]te|mariage|bapt[êe]me|famille|maman|papa|m[èe]re|p[èe]re|s[œo]eur|fr[èe]re|tante|oncle|cousin|grand-?m[èe]re|amie?s?\b|copine|copain|verre|cin[ée]|th[ée][âa]tre|concert|date\b|rendez-vous avec|chez /i;
const SOCIAL_ET = [{n: 'Choisir ta tenue', m: 15}, {n: 'La douche', m: 30}, {n: 'Les cheveux', m: 30}, {n: 'Le maquillage', m: 25}, {n: 'T’habiller', m: 15}, {n: 'Prendre tes affaires', m: 5}];
function prepOf(x){ let p = (settings.prep || {})[x.id];
  if (!p && !x.allDay && !x.rid && SOCIAL_RE.test(x.title || '')) p = {sortie: true, social: true, trajet: 35, etapes: SOCIAL_ET, affaires: ['Clés', 'Téléphone'], veille: null, avant: 'Te préparer pour ' + String(x.title || '').slice(0, 40), am: null};
  if (p && p.sortie && (p.social || (p.social === undefined && SOCIAL_RE.test(x.title || '')))) { const tot = (p.etapes || []).reduce((a, e) => a + e.m, 0);
    if (tot < 120) { const et = tot >= 30 ? p.etapes.map(e => ({n: e.n, m: Math.round(e.m * 120 / tot)})) : SOCIAL_ET; p = {...p, social: true, etapes: et}; } }
  return p; }
function prepFor(x){ const p = prepOf(x); if (!p || !p.sortie || x.allDay || hidEv(x) || douxOn() || stepJump[x.id] === 99) return null;
  const lv = live[x.id] && Date.now() - live[x.id].at < 45 * MIN && live[x.id].min && (!live[x.id].bus || !live[x.id].bus.at || live[x.id].bus.at > Date.now() - 30 * MIN) ? live[x.id] : null, tr = lv ? lv.min + 5 : (p.trajet || 0);
  const s = +x.s, dep = s - (tr + AVANCE) * MIN, et = p.etapes && p.etapes.length ? p.etapes : [{n: 'Te préparer', m: 15}];
  let at = dep - et.reduce((a, e) => a + e.m, 0) * MIN;
  const steps = et.map((e, i) => { const o = {n: e.n, m: e.m, c: URG_BG[urgI(i, et.length)], s: at, e: at + e.m * MIN}; at = o.e; return o; });
  return {x, p, lv, tr, arr: s - AVANCE * MIN, dep, start: steps[0].s, steps, objs: p.affaires && p.affaires.length ? p.affaires : ['Clés', 'Téléphone']}; }
// Règle de Boussole : on n'affiche jamais l'événement lui-même, seulement ce qu'il faut faire AVANT, pour y arriver.
function avantOf(x){ if (!x) return null; const N = Date.now();
  if (x.rid) { const r = ROUT.find(z => z.id === x.rid); return r && r.avant ? {n: r.avant, s: +x.s - (r.am || 15) * MIN, e: +x.s, k: 'rout'} : null; }
  const p = prepOf(x); if (!p) return x.allDay || x.rid || +x.s < Date.now() ? null : {n: 'Te préparer pour ' + String(x.title || '').slice(0, 40), s: +x.s - 60 * MIN, e: +x.s, k: 'av'};
  const r = prepFor(x); if (r) return {n: p.avant || 'Te préparer', s: r.start, e: r.dep, k: 'prep', dep: r.dep, tr: r.tr, arr: r.arr, bus: r.lv && r.lv.bus, leave: r.lv && r.lv.leave};
  if (p.sortie || !p.avant) return null;
  const m = Math.max(5, Math.min(120, p.am || 15)); return {n: p.avant, s: +x.s - m * MIN, e: +x.s, k: 'av'}; }
function prepNow(){ const N = Date.now(); for (const x of allEvs()) { const r = prepFor(x); if (r && N >= r.start && N < +x.s) return r; } return null; }
function prepSignals(r){ const out = new Set(); for (const st of r.steps) if (st.s < r.dep - 2 * MIN) out.add(st.s); for (let t = r.dep - 15 * MIN; t < r.dep - 2 * MIN; t += 5 * MIN) if (t >= r.start) out.add(t); out.add(r.dep); return [...out].sort((a, b) => a - b); }
const stepAt = (r, t) => r.steps.find(s => t >= s.s && t < s.e) || r.steps[r.steps.length - 1];
const objsHtml = r => r.objs.map(o => `<span class="obj">${esc(o)}</span>`).join('');
function departHtml(){ return `<section class="card dep"><div class="dcol"><svg id="dcol" viewBox="0 0 70 440" preserveAspectRatio="none" aria-hidden="true"></svg><div class="dside"><p class="dsay" id="dsay"></p><p class="dsub" id="dsub"></p><p class="dlive" id="dlive"></p><div class="objs" id="dobj"></div></div></div><div class="dov" id="dov"></div></section>`; }
function drawDepart(r){ const N = Date.now(), tot = r.dep - r.start, H = 440, gone = N >= r.dep, c = gone ? null : stepAt(r, N);
  let g = `<rect x="10" y="0" width="50" height="${H}" rx="14" fill="var(--soft)"/>`, yy = H;
  for (const s of [...r.steps].reverse()) { const vis = Math.max(0, s.e - Math.max(s.s, N)), h = vis / tot * H; if (h <= 0) continue; g += `<rect x="10" y="${(yy - h).toFixed(1)}" width="50" height="${h.toFixed(1)}" fill="${s.c}" ${s === c ? 'class="br"' : 'opacity=".55"'}/>`; yy -= h; }
  const svg = $('#dcol'); if (!svg) return; svg.innerHTML = `<defs><clipPath id="dcl"><rect x="10" y="0" width="50" height="${H}" rx="14"/></clipPath></defs><g clip-path="url(#dcl)">${g}</g>`;
  const L = Math.max(1, Math.ceil((r.dep - N) / MIN));
  $('#dsay').textContent = gone ? 'Pars maintenant' : c.n;
  $('#dsub').textContent = gone ? `${r.x.title} à ${hm(r.x.s)}` : `encore ${fmtD(Math.max(1, Math.ceil((c.e - N) / MIN)))} pour ça · départ dans ${fmtD(L)}`;
  const dl = $('#dlive'), lh = liveLine(r); if (dl.innerHTML !== lh) dl.innerHTML = lh;
  const ob = $('#dobj'), k = r.objs.join('|'); if (ob.dataset.k !== k) { ob.innerHTML = objsHtml(r); ob.dataset.k = k; }
  ob.style.opacity = gone || c === r.steps[r.steps.length - 1] ? 1 : .5; }
let lastSigAt = 0, ovT = null;
function depSignal(r){ if (muteOn()) return; const N = Date.now(), sig = prepSignals(r).filter(t => t <= N && N - t < 60e3).pop(); if (!sig || sig === lastSigAt) return;
  lastSigAt = sig; const ov = $('#dov'); if (!ov) return; const end = sig >= r.dep, st = stepAt(r, sig), lastStep = st === r.steps[r.steps.length - 1];
  ov.style.background = end ? 'var(--tim)' : st.c;
  ov.innerHTML = end ? `<div class="w">Pars</div><div class="objs big">${objsHtml(r)}</div>` : `<div class="s">${st.s === sig ? 'Maintenant' : 'Toujours'}</div><div class="w">${esc(st.n)}</div>${lastStep ? `<div class="objs big">${objsHtml(r)}</div>` : ''}`;
  ov.innerHTML += '<div class="dc"><i></i><i></i><b></b></div><div class="dh">Touche le cercle</div>';
  ov.classList.remove('fl'); void ov.offsetWidth; ov.classList.add('on', 'fl'); ov.onclick = () => ov.classList.remove('on'); clearTimeout(ovT); ovT = setTimeout(() => ov.classList.remove('on'), 25000);
  chime(end ? 3 : 2); if (end && BS.blink) BS.blink().catch(() => {}); }

/* ---------- notifications (même app fermée) ---------- */
const MSG = {start: 'C’est le moment de passer à la suite.', marge: 'C’est le moment de commencer à terminer.', five: 'C’est presque fini.', end: 'Le temps prévu est écoulé.', ev15: 'Ton prochain rendez-vous arrive bientôt. Prépare-toi.', ev: 'Ton rendez-vous commence tout de suite.', rout15: 'C’est le moment de préparer ta liste et tes sacs.', rout: 'C’est l’heure de ta routine du soir.', fond5: 'Ton créneau de préparation commence tout de suite.', fond: 'C’est l’heure de ton créneau de préparation.', avant: 'C’est le moment de préparer la suite.', ferie: 'Demain, tu ne travailles pas. Boucle aujourd’hui ce qui doit l’être.', send: 'C’est l’heure d’envoyer ton message. Touche ici : il s’ouvre prêt dans WhatsApp.'};
let notifTimer = null;
function syncNotifs(){ clearTimeout(notifTimer); notifTimer = setTimeout(() => { try { sleepSync(); } catch (e) {}
  const N = Date.now(), H = N + 48 * 3600e3, list = [];
  const add = (at, body, ch, wa) => { if (at > N + 3000 && at < H + 6 * 864e5 * (wa ? 1 : 0)) list.push({at: Math.round(at), body, ch, ...(wa ? {wa} : {})}); };
  const prepIds = new Set();
  for (const x of (evs || [])) { const r = prepFor(x); if (!r) continue; prepIds.add(x.id); const sg = prepSignals(r);
    sg.forEach((t, i) => { const end = t >= r.dep, st = stepAt(r, t), left = fmtD(Math.round((r.dep - t) / MIN));
      add(t, end ? `C’est l’heure de partir. ${r.objs.join(', ')}.` : i === 0 ? `C’est le moment de te préparer : ${st.n.toLowerCase()}.` : `${st.s === t ? 'Maintenant' : 'Toujours'} : ${st.n.toLowerCase()}.`, end ? 'dep10' : 'dep' + Math.min(9, i + 1)); });
    if (r.steps.length) add(r.start - 30 * MIN, 'Bientôt, tu commences à te préparer.');
    if (r.p.veille) { const v = new Date(+x.s - 864e5); v.setHours(21, 30, 0, 0); if (+v < r.start) add(+v, r.p.veille); } }
  const P = planOn();
  if (P) for (const b of sched(P)) { if (b.t.status === 'done') continue; add(b.s, MSG.start); if (b.e - b.s >= 25 * 60e3) add(b.e - MARGE * 60e3, MSG.marge); if (b.e - b.s >= 10 * 60e3) add(b.e - 5 * 60e3, MSG.five); add(b.e, MSG.end); }
  for (const t of all()) if (t.msg && t.sendAt && t.status !== 'done') add(t.sendAt, MSG.send, null, t.msg);
  for (const t of slotTasks()) if (t.status === 'todo') for (const x of (t.slots || [])) { add(x.s - 5 * 60e3, MSG.fond5); add(x.s, MSG.fond); }
  const a = active();
  if (a && a.runAt) { const end = a.runAt + (a.dur || a.est || 15) * 60e3 - (a.acc || 0); if ((a.dur || a.est || 15) >= 25) add(end - MARGE * 60e3, MSG.marge); if ((a.dur || a.est || 15) >= 10) add(end - 5 * 60e3, MSG.five); add(end, MSG.end); }
  for (const x of allEvs()) { if (prepIds.has(x.id)) continue; const v = !x.rid && avantOf(x); if (v && v.k === 'av' && v.s < +x.s - MARGE * 60e3 - 2 * 60e3) add(v.s, MSG.avant); add(+x.s - MARGE * 60e3, x.rid ? MSG.rout15 : MSG.ev15); add(+x.s - 5 * 60e3, x.rid ? MSG.rout : MSG.ev); }
  for (let d = 1; d <= 2; d++) { const day = new Date(N + d * 864e5); for (const r of routs(day)) { const [h, m] = r.at.split(':').map(Number); day.setHours(h, m || 0, 0, 0); add(+day - MARGE * 60e3, MSG.rout15); add(+day - 5 * 60e3, MSG.rout); } }
  for (const x of (evs || []).filter(x => !x.allDay && !hidEv(x) && !sameDay(+x.s) && !prepIds.has(x.id))) { add(+x.s - MARGE * 60e3, MSG.ev15); add(+x.s - 5 * 60e3, MSG.ev); }
  for (let k = 0; k <= 2; k++) { const d = new Date(N + k * 864e5); d.setHours(15, 0, 0, 0); const nx = new Date(+d + 864e5); if (weekMode(d) !== 'x' && ferie(nx)) add(+d, MSG.ferie); }
  list.sort((p, q) => p.at - q.at);
  const out = []; for (const x of list) { const l = out[out.length - 1]; if (l && x.at - l.at < 60e3) { if ((l.body === MSG.end && x.body === MSG.start) || (l.body === MSG.start && x.body === MSG.end)) l.body = 'Temps écoulé : c’est le moment de passer à la suite.'; continue; } out.push(x); }
  const mu = settings.mute, keep = !muteOn() ? out : mu.until === -1 ? [] : out.filter(x => x.at >= mu.until);
  BS.scheduleAll(keep.slice(0, 60)).catch(() => {});
}, 800); }

/* ---------- minuteur ---------- */
function wedge(f){ if (f <= 0) return ''; if (f >= .9999) return '<circle class="wg" cx="100" cy="100" r="78"/>'; const a = f * 2 * Math.PI, x = 100 + 78 * Math.sin(a), y = 100 - 78 * Math.cos(a); return `<path class="wg" d="M100 100L100 22A78 78 0 ${f > .5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z"/>`; }
const ticks = Array.from({length: 12}, (_, i) => { const a = i / 12 * 2 * Math.PI, r1 = i % 3 ? 86 : 83, r2 = 90; return `<line class="tk" x1="${100 + r1 * Math.sin(a)}" y1="${100 - r1 * Math.cos(a)}" x2="${100 + r2 * Math.sin(a)}" y2="${100 - r2 * Math.cos(a)}"/>`; }).join('');
const C = 2 * Math.PI * 95;
function timerHtml(T){ const run = !!T.runAt;
  return `<section class="card timer"><p class="lbl">${T.plan ? (T.kind === 'run' ? (T.ev ? 'Rendez-vous en cours' : 'En ce moment') : (T.ev ? 'Prochain rendez-vous dans' : 'Prochaine tâche dans')) : 'En cours'}</p>${T.plan ? missHtml() : ''}
  <h3 style="margin:0 0 10px">${esc(T.title)}</h3>
  <div class="say" id="rsay"></div><div class="mut" id="rsub"></div>
  <svg class="route" id="route" viewBox="0 0 320 104" aria-hidden="true"></svg>
  ${T.plan && !T.ev ? `<div class="acts">${T.kind === 'run' ? `<button class="btn" data-act="pdone" data-t="${T.tid}">Fait</button>` : ''}<button class="btn ghost" data-act="replan">Recaler à maintenant</button></div>` : ''}
  <div class="acts" ${T.plan ? 'hidden' : ''}>
   <button class="btn" data-act="${run ? 'pause' : 'resume'}">${run ? 'Pause' : 'Reprendre'}</button>
   <button class="btn ghost" data-act="plus5">+5 min</button>
   <button class="btn ghost" data-act="finish">Terminé</button><button class="btn ghost" data-act="later">Plus tard</button>
  </div></section>`; }
let lastKey = null, prevLeft = 0, ac = null;
document.addEventListener('pointerdown', () => { try { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) {} }, {capture: true});
function chime(n){ if (!ac || muteOn()) return; try { const t0 = ac.currentTime; [660, 880, 990].slice(0, n).forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), s = t0 + i * .35; o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(.16, s + .02); g.gain.exponentialRampToValueAtTime(.001, s + 1.3); o.connect(g).connect(ac.destination); o.start(s); o.stop(s + 1.4); }); } catch (e) {} }
const HATCH = '<defs><pattern id="hz" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#f4dea6"/><rect width="4" height="8" fill="#ebc777"/></pattern></defs>';
const MIN = 60000;
function drawRoute(T, el, dur, left){
  const svg = $('#route'); if (!svg) return;
  const N = Date.now(), run = !!T.runAt || T.plan, begin = N - el, end = N + left, wait = T.kind === 'wait';
  const m = wait ? MARGE * MIN : dur >= 25 * MIN ? MARGE * MIN : Math.max(2 * MIN, dur / 3);
  const segs = [];
  if (wait) { segs.push({a: begin, b: Math.max(begin, end - m), c: 'var(--perso)'}, {a: Math.max(begin, end - m), b: end, c: 'url(#hz)'}, {a: end, b: end + Math.min(dur, 30 * MIN), c: 'var(--over)', lbl: T.title}); }
  else {
    const main = T.ev ? 'var(--over)' : 'var(--tim)';
    if (T.ev) segs.push({a: begin, b: end, c: main}); else segs.push({a: begin, b: end - m, c: main}, {a: end - m, b: end, c: 'url(#hz)'});
    if (left < 0) segs.push({a: end, b: N, c: 'var(--over)', dash: 1});
    const from = Math.max(end, N), nx = allEvs().find(x => +x.s >= from - MIN && +x.s < from + 3 * 3600e3 && !(T.ev && +x.s === begin));
    if (nx) { const p0 = Math.max(from, +nx.s - MARGE * MIN); if (p0 > from) segs.push({a: from, b: p0, c: 'var(--perso)'}); segs.push({a: p0, b: +nx.s, c: 'url(#hz)'}, {a: +nx.s, b: +nx.s + Math.min(+nx.e - +nx.s, 30 * MIN), c: 'var(--over)', lbl: nx.title, at: +nx.s}); }
  }
  const lo = begin, hi = Math.max(N, ...segs.map(g => g.b)), x0 = 14, x1 = 306, sc = t => x0 + (t - lo) / Math.max(1, hi - lo) * (x1 - x0);
  let h = HATCH + `<clipPath id="rc"><rect x="${x0}" y="40" width="${x1 - x0}" height="22" rx="11"/></clipPath><g clip-path="url(#rc)">`;
  for (const g of segs) if (g.b > g.a) h += `<rect x="${sc(g.a)}" y="40" width="${sc(g.b) - sc(g.a) + .5}" height="22" fill="${g.c}" opacity="${g.dash ? .55 : g.b <= N ? .35 : 1}"/>`;
  h += '</g>';
  const ticksAt = wait ? [[end, hm(end)]] : [[begin, hm(begin)], [end, hm(end)]], last = segs.find(g => g.lbl);
  if (last && last.at && Math.abs(sc(last.at) - sc(end)) > 30) ticksAt.push([last.at, hm(last.at)]);
  for (const [t, l] of ticksAt) h += `<line x1="${sc(t)}" x2="${sc(t)}" y1="66" y2="74" stroke="currentColor" stroke-opacity=".3"/><text x="${sc(t)}" y="88" text-anchor="middle" font-size="11.5" fill="var(--mut)">${l}</text>`;
  if (!wait) h += `<text x="${(sc(begin) + sc(end)) / 2}" y="28" text-anchor="middle" font-size="11.5" fill="var(--mut)">${T.ev ? 'rendez-vous' : 'ta tâche'}</text>`;
  if (last) { const t = String(last.lbl); h += `<text x="${Math.min(x1 - 4, Math.max(sc(last.a) + 4, x0))}" y="28" text-anchor="${sc(last.a) > x1 - 90 ? 'end' : 'start'}" font-size="11.5" fill="var(--mut)">${esc(t.length > 22 ? t.slice(0, 21) + '…' : t)}</text>`; }
  const x = sc(N); h += `<circle cx="${x}" cy="51" r="12" fill="#fff" stroke="var(--ink)" stroke-width="3"/><circle cx="${x}" cy="51" r="4" fill="var(--ink)"/>`;
  svg.innerHTML = h;
  let say, sub; const lm = left / MIN;
  if (!run) { say = 'En pause'; sub = mmss(el) + ' déjà passées'; }
  else if (wait) { say = left > m ? 'Libre pour l’instant' : 'Prépare-toi'; sub = left > m ? `Dans ${fmtD(lm - m / MIN)}, prépare-toi pour « ${T.title} »` : `« ${T.title} » commence dans ${fmtD(Math.max(1, lm))}`; }
  else if (T.ev) { say = 'Rendez-vous en cours'; sub = 'jusqu’à ' + hm(end); }
  else if (left > m) { say = `Encore ${fmtD(lm - m / MIN)} de travail tranquille`; sub = `Ensuite, ${fmtD(m / MIN)} pour terminer`; }
  else if (left > 0) { say = 'C’est le moment de terminer'; sub = 'Fin prévue dans ' + fmtD(Math.max(1, lm)); }
  else { say = 'Le temps prévu est passé'; sub = 'Termine quand tu peux' + (last && last.at ? ` · « ${last.lbl} » à ${hm(last.at)}` : ''); }
  $('#rsay').textContent = say; $('#rsub').textContent = sub;
}
const isRiver = T => !T || (T.kind === 'wait' && (T.dur * MIN - elapsed(T)) > MARGE * MIN);
function riverHtml(){ return `<section class="card riv"><div class="say" id="vsay"></div><svg class="river" id="river" viewBox="0 0 300 380" aria-hidden="true"></svg></section>`; }
function drawRiver(){
  const svg = $('#river'); if (!svg) return;
  const N = Date.now(), px = 4 / MIN, cy = 190, Y = t => cy + (t - N) * px, lo = N - 48 * MIN, hi = N + 48 * MIN;
  const evl = allEvs().filter(x => +x.e > lo && +x.s < N + 24 * 3600e3);
  const nx = evl.find(x => +x.s > N);
  let h = HATCH + '<defs><linearGradient id="vf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".2" stop-color="#fff" stop-opacity="0"/><stop offset=".8" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>';
  // bande libre jusqu'à la prochaine marge
  const freeEnd = nx ? +nx.s - MARGE * MIN : hi;
  const prevEnd = Math.max(lo, ...evl.filter(x => +x.e <= N).map(x => +x.e));
  h += `<rect x="170" y="${Y(prevEnd)}" width="40" height="${Math.max(0, Y(Math.min(freeEnd, hi + MIN)) - Y(prevEnd))}" rx="10" fill="#cfe7da"/>`;
  for (const x of evl) { if (+x.s > hi) continue;
    h += `<rect x="170" y="${Y(+x.s - MARGE * MIN)}" width="40" height="${MARGE * MIN * px}" rx="6" fill="url(#hz)"/><rect x="170" y="${Y(+x.s)}" width="40" height="${Math.max(10, (+x.e - +x.s) * px)}" rx="10" fill="var(--over)"/>`;
    const t = String(x.title); h += `<text x="162" y="${Y(+x.s) + 16}" text-anchor="end" font-size="12.5" font-weight="700" fill="#5a4fa0">${esc(t.length > 18 ? t.slice(0, 17) + '…' : t)}</text>`; }
  h += `<rect x="170" y="${Y(lo)}" width="40" height="${(N - lo) * px}" fill="#fff" opacity=".55"/>`;
  const q = 15 * MIN; for (let t = Math.floor(lo / (5 * MIN)) * 5 * MIN; t < hi; t += 5 * MIN) { const y = Y(t), big = t % q === 0;
    h += `<line x1="${big ? 70 : 86}" x2="104" y1="${y}" y2="${y}" stroke="currentColor" stroke-opacity="${big ? .32 : .16}" stroke-width="2" stroke-linecap="round"/>`;
    if (big) h += `<text x="60" y="${y + 5}" text-anchor="end" font-size="13.5" font-weight="700" fill="var(--mut)">${hm(t)}</text>`; }
  h += `<rect x="0" y="0" width="300" height="380" fill="url(#vf)"/><line x1="14" x2="286" y1="${cy}" y2="${cy}" stroke="var(--tim)" stroke-width="3" stroke-linecap="round"/><circle cx="14" cy="${cy}" r="6" fill="var(--tim)"/><text x="286" y="${cy - 10}" text-anchor="end" font-size="12" font-weight="700" fill="var(--tim)">maintenant</text>`;
  svg.innerHTML = h;
  $('#vsay').textContent = nx ? 'Libre jusqu’à ' + (d => d.getHours() + '\u00a0h' + (d.getMinutes() ? '\u00a0' + String(d.getMinutes()).padStart(2, '0') : ''))(new Date(freeEnd)) : 'Rien de prévu pour l’instant';
}
let lastDay = today();
function tick(){
  if (today() !== lastDay) { lastDay = today(); render(); return; }
  { const mi = Math.floor(Date.now() / 60e3); if (mi !== rtnMin) { rtnMin = mi; const pr = $('#prt'); if (pr) pr.innerHTML = rtnHtml(); } }
  const M = moment(); drawScreen(M);
  if (M.kind === 'depart') { depSignal(M.R); return; }
  const T = target();
  if (!T) { const was = lastKey; lastKey = null; if (was && /^(plan|ev):/.test(String(was))) { chime(2); render(); } return; }
  const el = elapsed(T), dur = T.dur * 60000, left = dur - el;
  if (lastKey !== T.key) { const was = lastKey; if (T.plan && was && /^(plan|ev):/.test(String(was))) chime(2); lastKey = T.key; prevLeft = left; }
  if (!document.hidden) { if (prevLeft > 0 && left <= 0) chime(3); else if (dur >= 25 * MIN && prevLeft > MARGE * MIN && left <= MARGE * MIN) chime(1); else if (dur >= 900000 && prevLeft > 300000 && left <= 300000) chime(1); }
  prevLeft = left; }

/* ---------- affichage ---------- */
function renderDay(){
  const {n, s, e} = dayBounds(); $('#clock').textContent = n.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit', second: '2-digit'});
  const left = (e - n) / 60000;
  $('#dayleft').textContent = n < s ? 'Ta journée commence à ' + hm(s) : left > 0 ? 'Il reste ' + fmtD(left) + ' avant ' + hm(e) : 'Journée finie depuis ' + hm(e);
  const ne = allEvs().find(x => +x.e > +n), nv = $('#nextev');
  const dl = d => sameDay(+d) ? hm(d) : new Date(d).toLocaleDateString('fr-FR', {weekday: 'long'}) + ' à ' + hm(d);
  if (!ne) nv.textContent = calState === 'ok' ? 'Aucun rendez-vous dans les 7 prochains jours.' : calState === 'err' ? 'Agenda : ' + calMsg : calState === 'loading' ? 'Lecture de ton agenda…' : '';
  else if (!sameDay(+ne.s)) nv.textContent = `Rien d’autre aujourd’hui · prochain rendez-vous : ${ne.title}, ${dl(ne.s)}`;
  else if (+ne.s <= +n) nv.textContent = `En rendez-vous : ${ne.title}, jusqu’à ${hm(ne.e)}`;
  else { const m = (ne.s - n) / 60000; nv.textContent = `Prochain rendez-vous : ${ne.title} à ${hm(ne.s)}, dans ${fmtD(Math.max(1, m))}`; }
  $('#daybar').style.width = Math.min(100, Math.max(0, (n - s) / (e - s) * 100)) + '%'; }
function planHtml(list){
  const {n, e} = dayBounds(), N = +n, E = +e; if (E <= N) return '';
  const ev = allEvs().filter(x => +x.e > N && +x.s < E).map(x => ({s: Math.max(+x.s, N), e: Math.min(+x.e, E), title: x.title, s0: x.s}));
  const busy = ev.reduce((a, x) => a + (x.e - x.s), 0), r = calib().r || 1; let cur = N, fit = 0; const segs = [];
  for (const t of list) { let m = Math.max(5, (t.est || 15) * r - (t.status === 'doing' ? elapsed(t) / 60000 : 0)) * 60000;
    while (m > 0) { let mv = true; while (mv) { mv = false; for (const x of ev) if (cur >= x.s && cur < x.e) { cur = x.e; mv = true; } }
      const nx = ev.filter(x => x.s > cur).reduce((a, x) => Math.min(a, x.s), Infinity), lim = cur < E ? Math.min(nx, E) : Infinity, take = Math.min(m, lim - cur);
      segs.push({t, s: cur, e: cur + take, out: cur >= E}); cur += take; m -= take; }
    if (cur <= E) fit++; }
  if (!list.length && !ev.length) return '';
  const sc = Math.max(E, cur) - N, pos = x => (x - N) / sc * 100, free = (E - N - busy) / 60000;
  const txt = `Il te reste ${fmtD(free)} de libre avant ${hm(e)}${busy ? ' (en plus de ' + fmtD(busy / 60000) + ' de rendez-vous)' : ''}. ` + (!list.length ? '' : fit === list.length ? 'Toutes tes tâches rentrent.' : fit ? `${fit} tâche${fit > 1 ? 's' : ''} sur ${list.length} rentre${fit > 1 ? 'nt' : ''}.` : 'La prochaine tâche ne rentre pas.') + (r !== 1 && list.length ? ' Durées ajustées à ton rythme réel (' + ratioTxt(r) + ').' : '');
  return `<section class="card"><p class="lbl">Ta journée en un coup d’œil</p><div class="plan">${ev.map(x => `<span class="ev" style="left:${pos(x.s)}%;width:${pos(x.e) - pos(x.s)}%"></span>`).join('')}${segs.map(g => `<span class="${g.out ? 'out' : ''}" style="left:${pos(g.s)}%;width:${pos(g.e) - pos(g.s)}%;background:var(--${g.t.ctx})"></span>`).join('')}<b style="left:calc(${Math.min(pos(E), 100)}% - 2px)"></b></div>
  <div class="mut" style="font-size:13.5px">${txt}</div>${ev.length ? `<div class="evl">${ev.map(x => `<span>${hm(x.s0)} · ${esc(x.title)}</span>`).join('')}</div>` : ''}</section>`; }
function missHtml(){ const p = planOn(); if (!p) return ''; const N = Date.now(), m = sched(p).filter(x => x.e <= N && x.t.status !== 'done');
  return m.length ? `<p class="warn" style="font-size:13.5px;margin:0 0 4px">Le temps a continué : ${m.length} tâche${m.length > 1 ? 's' : ''} passée${m.length > 1 ? 's' : ''} sans être cochée${m.length > 1 ? 's' : ''} (${fmtD(m.reduce((a, x) => a + (x.e - x.s), 0) / 60000)}).</p>` : ''; }
function seqHtml(p){ const b = sched(p), N = Date.now();
  return `<section class="card"><div class="qh"><strong>Ton enchaînement</strong><small>de ${hm(p.start)} à ${b.length ? hm(b[b.length - 1].e) : '--'}</small></div>
  <div class="times" style="margin:2px 0 8px;font-size:13.5px"><button class="lnk" data-act="replan">Recaler à maintenant</button><button class="lnk" data-act="planstop">Arrêter</button></div>
  ${b.map((x, i) => { const done = x.t.status === 'done', past = x.e <= N, now = x.s <= N && N < x.e, cls = done ? 'past' : now ? 'now' : past ? 'miss' : '';
    return `<div class="seq ${cls}" data-id="${x.t.id}"><time>${hm(x.s)}</time><i class="dot" style="background:var(--${x.t.ctx})"></i><span class="ttl">${esc(x.t.title)}</span><span class="est">${past && !done ? 'pas cochée' : fmtD(x.t.est || 15)}</span>
    ${done ? '' : `<button class="ib sm" data-act="pdone" data-t="${x.t.id}" aria-label="Fait">${IC.ok}</button>`}${!past && !now && !done ? `<button class="ib sm" data-act="pup" data-t="${x.t.id}" aria-label="Monter" ${i ? '' : 'disabled'}>↑</button><button class="ib sm" data-act="prm" data-t="${x.t.id}" aria-label="Retirer">×</button>` : ''}</div>`; }).join('')}</section>`; }
function durHtml(m){ const k = m <= 15 ? ['rapide', 'Rapide'] : m <= 60 ? ['moy', 'Moyenne'] : ['long', 'À anticiper'];
  return `<span class="du ${k[0]}"><span class="dub"><i style="width:${Math.min(100, m / 120 * 100)}%"></i></span><b>${fmtD(m)}</b><small>${k[1]}</small></span>`; }
const waBtn = (msg, cls) => `<button class="${cls}" data-act="wa" data-msg="${esc(msg)}">Ouvrir dans WhatsApp</button>`;

/* ---------- écran unique : une couleur, une phrase, l’heure visée, le chemin ---------- */
const PAL = {libre: ['#a9cdee', '#1f5fb0'], prep: ['#f6d55c', '#a8850a'], tache: ['#f6a99d', '#b73e31'], rdv: ['#bcaaf6', '#5a3ec8'], rien: ['#dfe3dc', '#6f7a72']};
const URG_BG = ['#86d4b3', '#f6d55c', '#f7a95e', '#f2877a'], URG_FG = ['#13704f', '#a8850a', '#c4631c', '#b73e31'];
function urgI(i, n){ return n <= 1 ? 3 : Math.round(i / (n - 1) * 3); }
const hmw = d => { d = new Date(d); return d.getHours() + ' h' + (d.getMinutes() ? ' ' + String(d.getMinutes()).padStart(2, '0') : ''); };
function shortT(t){ const s = String((t && (t.short || t.title)) || ''), c = s.split(/\s[:–—-]\s|:\s|,\s/)[0].trim(), w = c.split(/\s+/); return w.length > 5 ? w.slice(0, 4).join(' ') + '…' : c; }
/* ---------- travail de fond : un créneau réservé, une semaine d’avance ---------- */
/* ---------- courbe d'énergie : apprise en silence, sans rien demander ---------- */
const NRG_PRIOR = [.3,.3,.3,.3,.3,.4,.7,.95,1,1,.95,.85,.6,.5,.35,.3,.3,.35,.45,.5,.45,.4,.35,.3]; // tôt = fort, après-midi = brumeux (ce qu'elle a dit)
function nrgLog(at, v){ try { const L = LS.get('bs_nrg') || []; L.push({at: Math.round(at), v: Math.round(v * 100) / 100}); LS.set('bs_nrg', L.slice(-400)); nrgC = null; } catch (e) {} }
let nrgC = null;
function nrgCurve(){ if (nrgC) return nrgC; const sum = Array(24).fill(0), n = Array(24).fill(0);
  for (const x of (LS.get('bs_nrg') || [])) { const h = new Date(x.at).getHours(); for (const [dh, w] of [[0, 1], [-1, .4], [1, .4]]) { const k = (h + dh + 24) % 24; sum[k] += x.v * w; n[k] += w; } }
  nrgC = NRG_PRIOR.map((p, h) => (p * 3 + sum[h]) / (3 + n[h])); return nrgC; }
const nrgAt = ts => { const d = new Date(ts), c = nrgCurve(), h = d.getHours(), f = d.getMinutes() / 60; return c[h] * (1 - f) + c[(h + 1) % 24] * f; };
const nrgSpan = (a, b) => { let s = 0, k = 0; for (let t = a; t < b; t += 15 * MIN) { s += nrgAt(t); k++; } return k ? s / k : nrgAt(a); };
const FOND_WIN = {travail: [['09:00', '12:30'], ['13:30', '17:00']], ecole: [['18:00', '20:00']], x: [['10:00', '12:30'], ['14:00', '18:00']]};
function fondTasks(){ return all().filter(t => t.fond && t.status !== 'done'); }
function slotTasks(){ return all().filter(t => (t.fond || t.fixe) && t.status !== 'done'); }
function stepsOf(t){ const st = [{n: shortT(t), m: t.pres || /pr[ée]sent|r[ée]union|slides|pitch|diapo/i.test(t.title || '') ? 60 : t.est || 60}];
  return st.slice(0, 3).map(x => ({n: String(x.n || '').slice(0, 40) || shortT(t), m: Math.max(30, Math.min(150, Math.round((Number(x.m) || 60) / 30) * 30))})); }
function planFond(){ const N = Date.now(), L = fondTasks().sort((a, b) => (a.due || 9e15) - (b.due || 9e15)); if (!L.length) return;
  const busy = allEvs().filter(x => !x.allDay && +x.e > N).map(x => [+x.s - 15 * MIN, +x.e + 15 * MIN]); let ch = false;
  const free = (a, b) => !busy.some(([s, e]) => a < e && b > s);
  const find = (from, dur, lim) => { from = Math.max(from, Math.ceil((N + 20 * MIN) / (30 * MIN)) * 30 * MIN);
    for (const pass of [['travail'], ['ecole', 'x']]) for (let i = 0; i < 10; i++) { const d = new Date(from + i * 864e5); d.setHours(12); const md = weekMode(d); if (!pass.includes(md)) continue;
      let best = null, bv = -1; for (const [a, b] of FOND_WIN[md]) { const e0 = Math.min(dayAt(d, b), lim); for (let s = Math.max(dayAt(d, a), from); s + dur <= e0; s += 30 * MIN) if (free(s, s + dur)) { const v = nrgSpan(s, s + dur) - (s - dayAt(d, a)) / 864e5 * .05; if (v > bv + .02) { bv = v; best = {s, e: s + dur}; } } }
      if (best) return best; }
    return null; };
  for (const t of L) { const st = stepsOf(t), lim = Math.min(t.due || N + 7 * 864e5, N + 9 * 864e5) - 30 * MIN, old = Array.isArray(t.slots) ? t.slots : [], out = []; let prev = t.after > N ? t.after : N;
    st.forEach((x, i) => { const o = old[i], dur = x.m * MIN;
      let sl = o && o.n === x.n && o.e - o.s === dur && !(t.after > N && o.s < t.after) && (o.e <= N || o.s <= N || (o.s >= prev && o.e <= lim && free(o.s, o.e))) ? o : null;
      if (!sl) { let pref = prev; if (i === st.length - 1 && t.due) { const d = new Date(t.due - 2 * 864e5); d.setHours(0, 0, 0, 0); pref = Math.max(prev, +d); }
        const f = find(pref, dur, lim) || (pref > prev ? find(prev, dur, lim) : null); sl = f ? {n: x.n, ...f} : null; }
      if (sl) { out.push(sl); if (sl.e > N) busy.push([sl.s, sl.e]); prev = Math.max(prev, sl.e); } });
    if (JSON.stringify(out) !== JSON.stringify(old)) { const nt = {...t, slots: out}; delete nt.slot; tasks[t.id] = nt; ch = true; } }
  if (ch) { saveTasks(); syncNotifs(); } }
function fondNow(){ const N = Date.now(); for (const t of slotTasks()) { if (t.status !== 'todo' || skip.includes(t.id) || t.after > N) continue; const sl = (t.slots || []).find(x => x.s <= N && N < x.e); if (sl) return {t, sl}; } return null; }
function evOfTask(t){ const N = Date.now(), L = (evs || []).filter(x => +x.e > N);
  if (t.src && t.src.startsWith('bday:')) { const e = L.find(x => x.id === t.src.slice(5)); if (e) return e; }
  if (t.src && t.src.startsWith('life:')) { const k = t.src.slice(5), e = L.filter(x => x.id && k.startsWith(String(x.id))).sort((a, b) => String(b.id).length - String(a.id).length)[0]; if (e) return e; }
  const names = String(t.title || '').match(/\b[A-ZÀ-Ý][a-zà-ÿ-]{2,}\b/g) || [], skip = ['Envoyer', 'Trouver', 'Préparer', 'Appeler', 'Message'];
  for (const n of names.filter(n => !skip.includes(n))) { const e = L.find(x => new RegExp('\\b' + n + '\\b', 'i').test(x.title || '')); if (e) return e; }
  return null; }
function msgDay(t){ const ev = !t.due ? evOfTask(t) : null, due = t.due || (ev ? +ev.s : null); const d = new Date(due && due > Date.now() - 864e5 ? due : Date.now()); d.setHours(0, 0, 0, 0); return d; }
function slotDay(ts){ return sameDay(ts) ? 'aujourd’hui' : sameDay(ts - 864e5) ? 'demain' : new Date(ts).toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric'}); }
const schedDraft = {}, schedErr = {};
function parseHM(v){ const m = String(v || '').trim().replace(/\s/g, '').match(/^(\d{1,2})(?:[:hH.]?(\d{2}))?$/); if (!m) return null; let h = +m[1], mi = +(m[2] || 0); if (!m[2] && String(m[1]).length > 2) return null; return h < 24 && mi < 60 ? [h, mi] : null; }
function schedHours(t){ const d = msgDay(t), N = Date.now(); return [9, 12, 14, 18, 20].filter(h => { const x = new Date(d); x.setHours(h, 0, 0, 0); return +x > N + 5 * MIN; }); }
function sendDay(t){ return slotDay(+msgDay(t)); }
function slotTxt(sl){ const s = new Date(sl.s), d = sameDay(sl.s) ? 'aujourd’hui' : sameDay(sl.s - 864e5) ? 'demain' : s.toLocaleDateString('fr-FR', {weekday: 'long'}); return `${d} ${hmw(sl.s)} – ${hmw(sl.e)}`; }
let stepJump = {};
function moment(){
  const N = Date.now(), R = prepNow();
  if (R) { const n = R.steps.length, j = stepJump[R.x.id]; let ci = R.steps.indexOf(stepAt(R, N)); if (j != null && j > ci) ci = Math.min(j, n - 1);
    const gone = N >= R.dep, ready = !gone && j != null && j >= n, c = R.steps[ci], last = ci === n - 1, u = gone || ready ? 3 : urgI(ci, n);
    return {kind: 'depart', R, ci, gone: gone || ready, bg: URG_BG[u], fg: URG_FG[u], from: R.start, to: R.dep, goal: 'tu pars',
      big: gone ? 'Pars maintenant.' : ready ? 'Tout est prêt.' : c.n + '.',
      sub: gone ? `${shortT(R.x)}.` : ready ? `Tu pars ${inSongs(R.dep - N)}.` : last ? 'Dernière étape avant de partir.' : 'Ensuite : ' + R.steps[ci + 1].n.toLowerCase() + '.',
      live: liveLine(R), objs: gone || ready || last ? R.objs : null, btn: gone || ready ? null : {label: 'C’est fait', act: 'stepok'}}; }
  const T = target();
  if (T && T.kind !== 'wait') { const el = elapsed(T), dur = T.dur * MIN, begin = N - el, end = begin + dur, left = end - N;
    if (T.ev) return {kind: 'rdv', bg: PAL.rdv[0], fg: PAL.rdv[1], big: shortT(T) + '.', sub: 'Rendez-vous en cours.', from: begin, to: end, goal: 'fin'};
    const m = dur >= 25 * MIN ? MARGE * MIN : Math.max(2 * MIN, dur / 3), run = !!T.runAt || T.plan;
    const sub = !run ? 'En pause.' : left > m ? 'Tranquille, tu as encore le temps.' : left > 0 ? 'C’est le moment de terminer.' : 'Le temps prévu est passé. Termine quand tu peux.';
    return {kind: 'tache', bg: PAL.tache[0], fg: PAL.tache[1], big: shortT(T) + '.', sub, from: begin, to: end, goal: left >= 0 ? 'tu finis' : 'prévu jusqu’à', paused: !run,
      btn: T.plan ? {label: 'Fait', act: 'pdone', t: T.tid} : {label: 'J’ai fini', act: 'finish'}, more: T.plan ? [] : [[run ? 'Pause' : 'Reprendre', run ? 'pause' : 'resume'], ['Plus tard', 'later']], id: T.key}; }
  if (douxOn()) { const hot = todo().filter(t => t.status === 'todo' && qOf(t) === 0 && !skip.includes(t.id))[0] || null;
    return {kind: 'libre', bg: '#cfc8f3', fg: '#4a3a9a', big: 'Repose-toi.', sub: hot ? 'Une seule chose compte vraiment, quand tu peux.' : 'Rien d’urgent. Boussole s’occupe du reste.', pick: hot}; }
  const eN = nrgAt(N), fit = t => t.tete == null ? .5 : (t.tete ? eN : 1 - eN), cand = planOn() ? [] : todo().filter(t => t.status === 'todo' && !skip.includes(t.id) && !(t.after > N)).sort((a, b) => qOf(a) - qOf(b) || fit(b) - fit(a)), pick = cand[0] || null;
  const F = fondNow();
  if (F && !(T && T.dur * MIN - elapsed(T) <= MARGE * MIN)) return {kind: 'libre', bg: PAL.libre[0], fg: PAL.libre[1], big: F.sl.n + '.', sub: 'Ton créneau réservé, au calme.', from: F.sl.s, to: F.sl.e, goal: 'fin du créneau', pick: F.t};
  if (T) { const left = T.dur * MIN - elapsed(T), to = Math.round((N + left) / MIN) * MIN, A = avantOf(T.x);
    if (A && N >= A.s) return {kind: 'libre', bg: PAL.prep[0], fg: PAL.prep[1], big: A.n + '.', sub: `Pour ${shortT(T).toLowerCase()}, ${inSongs(to - N)}.`, from: A.s, to, goal: 'ça commence', pick: null};
    if (A) return {kind: 'libre', bg: PAL.libre[0], fg: PAL.libre[1], big: 'Un moment pour toi.', sub: `Ensuite : ${A.n.replace(/^./, c => c.toLowerCase())}, ${inSongs(A.s - N)}.`, from: Math.max(to - T.dur * MIN, A.s - 3 * 3600e3), to: A.s, goal: 'tu t’y mets', pick, live: A.k === 'prep' && A.bus && A.bus.at ? ticketHtml(A.bus, A.leave, A.arr) : ''};
    return {kind: 'libre', bg: PAL.libre[0], fg: PAL.libre[1], big: 'Un moment pour toi.', sub: pick ? 'Une tâche t’attend, si tu veux.' : 'Rien à préparer pour la suite.', from: to - T.dur * MIN, to, goal: 'ça commence', pick}; }
  const W = workNow();
  if (W) { const lunch = W.label === 'Pause déjeuner'; return {kind: 'libre', bg: lunch ? PAL.rien[0] : PAL.libre[0], fg: lunch ? PAL.rien[1] : PAL.libre[1], big: W.label + '.', sub: lunch ? `Tu reprends ${inSongs(W.e - N)}.` : pick ? 'Une tâche t’attend, si tu veux.' : `Tu finis ${inSongs(W.e - N)}.`, from: W.s, to: W.e, goal: W.goal, pick: lunch ? null : pick}; }
  return {kind: 'libre', bg: PAL.rien[0], fg: PAL.rien[1], big: pick ? 'Un moment pour toi.' : 'Rien de prévu.', sub: nextDayTxt() || (pick ? 'Une tâche t’attend, si tu veux.' : 'Profite.'), pick}; }
/* journées d’alternance : entreprise ou école (calendrier SCHOOL) */
const DAYLBL = {travail: 'En entreprise', ecole: 'À l’école'};
function dayAt(d, hhmm){ const [h, m] = hhmm.split(':').map(Number), x = new Date(d); x.setHours(h, m || 0, 0, 0); return +x; }
// Horaires en entreprise : 9 h – 12 h 30, pause déjeuner, 13 h 30 – 17 h
const WORK = (window.PERSO && PERSO.work) || [['09:00', '12:30', 'En entreprise', 'pause déjeuner'], ['12:30', '13:30', 'Pause déjeuner', 'tu reprends'], ['13:30', '17:00', 'En entreprise', 'fin de journée']];
const dayStart = md => md === 'travail' ? WORK[0][0] : settings.start || '09:00';
function workNow(){ const n = new Date(), md = weekMode(n); if (!DAYLBL[md]) return null;
  const per = md === 'travail' ? WORK : [[settings.start || '09:00', settings.end || '18:00', DAYLBL[md], 'fin de journée']];
  for (const [a, b, label, goal] of per) { const s = dayAt(n, a), e = dayAt(n, b); if (+n >= s && +n < e) return {label, s, e, goal}; }
  return null; }
function nextDayTxt(){ const n = new Date(), md = weekMode(n);
  if (DAYLBL[md] && +n < dayAt(n, dayStart(md))) return `Aujourd’hui : ${DAYLBL[md].toLowerCase()}, à partir de ${hmw(dayAt(n, dayStart(md)))}.`;
  for (let i = 1; i < 8; i++) { const d = new Date(+n + i * 864e5), m = weekMode(d); if (!DAYLBL[m]) continue;
    return `${i === 1 ? 'Demain' : d.toLocaleDateString('fr-FR', {weekday: 'long'}).replace(/^./, c => c.toUpperCase())} : ${DAYLBL[m].toLowerCase()}.`; }
  return ''; }
/* ---------- un jour en focus : le fond s'assombrit, les priorités du jour ---------- */
let dayFocus = null, dayFrom = null, dayAnim = false;
const EASE = 'cubic-bezier(.2,.8,.2,1)';
function dayShut(){ dayFocus = null; const o = document.querySelector('.dayf'); if (o) o.remove(); }
function dayZoom(open){ const ov = document.querySelector('.dayf'), box = ov && ov.querySelector('.dbox'); if (!box) { if (!open) dayShut(); return; } if (dayAnim && open) return; if (!open && dayAnim) { box.getAnimations().forEach(x => x.cancel()); ov.getAnimations().forEach(x => x.cancel()); }
  const r = box.getBoundingClientRect(), f = dayFrom || {left: r.left + r.width / 2 - 20, top: r.top + r.height / 2 - 20, width: 40, height: 40};
  const from = `translate(${f.left + f.width / 2 - (r.left + r.width / 2)}px, ${f.top + f.height / 2 - (r.top + r.height / 2)}px) scale(${f.width / r.width}, ${f.height / r.height})`;
  const kids = box.children, D = open ? 420 : 300; dayAnim = true; clearTimeout(dayZoom.w); dayZoom.w = setTimeout(() => { dayAnim = false; }, D + 400);
  const a = box.animate(open ? [{transform: from, borderRadius: '14px', opacity: .6}, {transform: 'none', borderRadius: '26px', opacity: 1}] : [{transform: 'none', opacity: 1}, {transform: from, opacity: 0}], {duration: D, easing: EASE, fill: 'both'});
  ov.animate(open ? [{opacity: 0}, {opacity: 1}] : [{opacity: 1}, {opacity: 0}], {duration: D, easing: EASE, fill: 'both'});
  for (const k of kids) k.animate(open ? [{opacity: 0}, {opacity: 0, offset: .45}, {opacity: 1}] : [{opacity: 1}, {opacity: 0, offset: .4}, {opacity: 0}], {duration: D, easing: 'ease-out', fill: 'both'});
  a.onfinish = () => { dayAnim = false; if (!open) dayShut(); else { box.getAnimations().forEach(x => x.cancel()); ov.getAnimations().forEach(x => x.cancel()); for (const k of kids) k.getAnimations().forEach(x => x.cancel()); } }; }
function evsOn(A, Z){ const out = (evs || []).filter(x => !x.allDay && !hidEv(x) && +x.s < Z && +x.e > A), d = new Date(A + 12 * 3600e3);
  for (const r of routs(d)) { const [h, m] = r.at.split(':').map(Number), s = new Date(A); s.setHours(h, m || 0, 0, 0); if (+s >= A && +s < Z && !(sameDay(+s) && rState(r.id) === 'skip')) out.push({title: r.title, s, e: new Date(+s + r.dur * 60000), rid: r.id}); }
  return out; }
function dayItems(d){ const a = new Date(d); a.setHours(0, 0, 0, 0); const A = +a, Z = A + 864e5, inD = x => x >= A && x < Z, out = [];
  for (const x of evsOn(A, Z)) { const v = avantOf(x); if (v && inD(v.s)) out.push({at: v.s, t: hmw(v.s), n: v.n, k: v.k === 'rout' ? 'rout' : 'rdv'}); if (v && v.k === 'prep' && inD(v.dep)) out.push({at: v.dep, t: hmw(v.dep), n: v.bus && v.bus.at ? `Partir · ${busTxt(v.bus)}` : `Partir · ${fmtD(v.tr)} de trajet, arrivée ${hmw(v.arr)}`, k: 'rdv'}); }
  for (const t of all().filter(t => t.status !== 'done')) {
    for (const sl of (t.slots || [])) if (inD(sl.s)) out.push({at: sl.s, t: `${hmw(sl.s)} – ${hmw(sl.e)}`, n: t.title, k: 'fond'});
    if (t.msg && t.sendAt && inD(t.sendAt)) out.push({at: t.sendAt, t: hmw(t.sendAt), n: t.title, k: 'msg'});
    else if (t.msg && !t.sendAt && inD(+msgDay(t)) && !sameDay(Date.now()) ) out.push({at: A + 1, t: 'Dans la journée', n: t.title, k: 'msg'});
    else if (t.due && inD(t.due) && !t.fond && !t.fixe && !t.msg) out.push({at: t.due, t: 'Échéance', n: t.title, k: 'due'});
    else if (sameDay(A + 12 * 3600e3) && !(t.after > Date.now()) && !t.fond && !t.msg && qOf(t) === 0) out.push({at: A + 2, t: 'Aujourd’hui', n: t.title, k: 'hot'});
    if (t.msg && !t.sendAt && sameDay(A + 12 * 3600e3) && inD(+msgDay(t))) out.push({at: A + 1, t: 'Aujourd’hui', n: t.title, k: 'msg'}); }
  return out.sort((p, q) => p.at - q.at); }
function hasPrio(d){ try { return dayItems(d).some(x => x.k !== 'rout'); } catch (e) { return false; } }
function dayFocusHtml(){ if (dayFocus == null) return ''; const d = new Date(dayFocus), m = weekMode(d), L = dayItems(d);
  const lbl = d.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'}).replace(/^./, c => c.toUpperCase());
  return `<div class="dayf" data-act="dayclose"><section class="dbox" data-stop="1"><div class="dk">${ferie(d) ? (offOf(d) ? 'Jour off · ' : 'Férié · ') + ferie(d) : m === 'ecole' ? 'À l’école' : m === 'travail' ? 'En entreprise' : 'Week-end'}</div><h3>${lbl}</h3>
  ${L.length ? `<div class="dl">${L.map(x => `<div class="di ${x.k}"><time>${esc(x.t)}</time><span>${esc(x.n)}</span></div>`).join('')}</div>` : '<p class="mut" style="margin:8px 0 0">Rien d’important ce jour-là.</p>'}</section></div>`; }
function carFocus(c){ const r = c.getBoundingClientRect(), mid = r.left + r.width / 2; let best = 0, bd = 1e9; const items = [...c.children];
  items.forEach((el, i) => { const b = el.getBoundingClientRect(), d = Math.abs(b.left + b.width / 2 - mid); if (d < bd) { bd = d; best = i; } });
  items.forEach((el, i) => el.classList.toggle('on', i === best)); const dots = c.parentNode.querySelectorAll('.dots i'); dots.forEach((d, i) => d.classList.toggle('on', i === best)); }
/* ---------- focus de page : le bloc regardé est net, le reste s'estompe ---------- */
let pfT = 0;
let pfCur = null;
// Position dans la page sans tenir compte du petit rétrécissement des sections floues (sinon le focus hésite et clignote).
const docTop = el => { let y = 0; for (let e = el; e; e = e.offsetParent) y += e.offsetTop; return y; };
function pageFocus(){ pfT = 0; const els = [document.querySelector('#scr'), ...document.querySelectorAll('#main > section, #main > details')].filter(Boolean); if (!els.length) return;
  // Chaque section s'aimante en haut de l'écran (14 % du haut) : la section en focus est celle dont la place aimantée est la plus proche.
  const H = innerHeight, y = scrollY, M = H * .14, maxY = document.documentElement.scrollHeight - H; let best = els[0], bd = 1e9, cd = 1e9;
  for (const el of els) { const h = el.offsetHeight; if (h < 4) continue; const t0 = el.id === 'scr' ? 0 : Math.min(maxY, Math.max(0, docTop(el) - M)), t1 = t0 + Math.max(0, h - H * .6); const d = y < t0 ? t0 - y : y > t1 ? y - t1 : 0; if (d < bd) { bd = d; best = el; } if (el === pfCur) cd = d; }
  if (pfCur && pfCur !== best && document.contains(pfCur) && cd <= bd + 40) best = pfCur;
  pfCur = best; document.body.classList.add('pfocus'); for (const el of els) { const on = el === best; if (el.classList.contains('infocus') !== on) el.classList.toggle('infocus', on); } }
addEventListener('scroll', () => { if (!pfT) pfT = requestAnimationFrame(pageFocus); }, {passive: true});
addEventListener('resize', () => { if (!pfT) pfT = requestAnimationFrame(pageFocus); });
// Prochain jour férié en semaine (14 jours) et le dernier jour travaillé avant : ce qui compte pour anticiper.
function ferieNext(){ const n = new Date(); n.setHours(12, 0, 0, 0);
  for (let i = 0; i < 15; i++) { const d = new Date(+n + i * 864e5), wd = d.getDay(); if (wd === 0 || wd === 6 || !ferie(d)) continue;
    let last = null; for (let k = 1; k < 10; k++) { const p = new Date(+d - k * 864e5); if (+p < +n - 864e5 / 2) break; if (weekMode(p) !== 'x') { last = p; break; } }
    return {d, n: ferie(d), last}; } return null; }
function ferieHtml(){ const F = ferieNext(); if (!F) return ''; const j = x => x.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric'});
  return `<p class="fer"><b>${j(F.d).replace(/^./, c => c.toUpperCase())} : ${ferLbl(F.d) === 'off' ? 'tu ne travailles pas' : 'férié'}</b> (${esc(F.n)}).${F.last ? ` ${sameDay(+F.last) ? 'Aujourd’hui, c’est ton dernier jour avant' : 'Ton dernier jour avant, c’est ' + j(F.last)} : boucle ce qui doit l’être.` : ''}</p>`; }
function weekHtml(){ const n = new Date(), base = new Date(n); base.setHours(12, 0, 0, 0); const dow = (base.getDay() + 6) % 7, t = n.toDateString(), we = dow >= 5;
  const mon0 = new Date(+base - dow * 864e5), mon = new Date(+mon0 + (we ? 7 * 864e5 : 0)), days = [...Array(5)].map((_, i) => new Date(+mon + i * 864e5));
  const wkn = [5, 6].map(i => new Date(+mon0 + i * 864e5)).filter(d => d.toDateString() === t || +d > +n);
  const tile = d => { const m = weekMode(d); return `<div class="${m}${ferie(d) ? ' fer' : ''}${d.toDateString() === t ? ' now' : ''}${hasPrio(d) ? ' pr' : ''}" data-act="dayfocus" data-d="${+d}" role="button"><b>${d.toLocaleDateString('fr-FR', {weekday: 'short'}).replace('.', '')}</b><span>${d.getDate()}</span><small>${ferie(d) ? ferLbl(d) : m === 'ecole' ? 'école' : m === 'x' ? 'week-end' : 'entreprise'}</small></div>`; };
  const weRow = wkn.length ? `<div class="wkd wke">${wkn.map(tile).join('')}</div>` : '';
  return `<section class="card wk"><h2><span class="tag"></span>${we ? 'Ce week-end' : 'Cette semaine'}</h2>${we ? weRow + '<p class="wkl">La semaine prochaine</p>' : ''}<div class="wkd">${days.map(tile).join('')}</div>${we ? '' : weRow}${ferieHtml()}</section>`; }
function screenHtml(){ return `<section class="scr mom" id="scr"><div class="top"><span class="logo"><i></i>Boussole</span><span class="tbtn">${ecbHtml()}${muteHtml()}${impHtml()}</span></div><div class="k" id="skind"></div><p class="sbig" id="sbig"></p><p class="ssub" id="ssub"></p><p class="slive" id="slive"></p><div class="objs" id="sobj"></div><div id="spath"></div><div id="sbtn"></div><div class="dov" id="dov"></div>${impSheet()}</section>`; }
function songHtml(M){ return ''; }
function pathHtml(M){ const N = Date.now();
  if (!M.to) return `<div class="path"><div class="tr"></div><div class="tg"><small>il est</small><strong>${hm(N)}</strong></div></div>`;
  const T = Math.max(1, M.to - M.from), p = Math.min(1, Math.max(0, (N - M.from) / T)); let segs, labs = '';
  if (M.kind === 'depart') { const R = M.R, n = R.steps.length;
    segs = R.steps.map((s, i) => { const done = M.gone || i < M.ci, on = !M.gone && i === M.ci; return `<span class="sg${on ? ' on' : ''}" style="left:${(s.s - M.from) / T * 100}%;width:calc(${(s.e - s.s) / T * 100}% - 4px);background:${done ? 'rgba(255,255,255,.28)' : URG_FG[urgI(i, n)]};opacity:${on || done ? 1 : .55}"></span>`; }).join('');
    const cs = R.steps[M.ci], a = (cs.s - M.from) / T * 100, z = (cs.e - M.from) / T * 100; labs = M.gone ? '' : `<div class="lab"><span style="${z > 60 ? 'right:' + Math.max(0, 100 - z) + '%;text-align:right' : 'left:' + a + '%'}">${esc(cs.n)}</span></div>`; }
  else segs = `<span class="sg" style="left:0;width:100%;background:rgba(255,255,255,.22)"></span><span class="sg" style="left:0;width:${p * 100}%;background:var(--acc)"></span>`;
  const left = Math.ceil((M.to - N) / MIN);
  return `<div class="path"><div class="tr"><div class="lb">il est ${hm(N)} · ${left > 0 ? 'encore ' + fmtD(left) : left === 0 ? 'c’est maintenant' : 'depuis ' + fmtD(-left)}</div><div class="track">${segs}<span class="knob" style="left:${p * 100}%"></span></div>${labs}</div><div class="tg"><small>${M.goal}</small><strong>${hm(M.to)}</strong></div></div>`; }
function btnHtml(M){ let h = '';
  if (M.btn) h += `<button class="go" data-act="${M.btn.act}"${M.btn.t ? ` data-t="${esc(M.btn.t)}"` : ''}>${esc(M.btn.label)}</button>`;
  const more = M.more || (M.pick ? [['Demain', 'tomorrow']] : []);
  if (more.length) h += more.map(x => `<button class="more" data-act="${x[1]}">${x[0]}</button>`).join('');
  return h ? `<div class="acts" data-id="${esc(M.pick ? M.pick.id : M.id || '')}">${h}</div>` : ''; }
function setTxt(sel, v, html){ const e = $(sel); if (!e) return; if (html) { if (e.innerHTML !== v) e.innerHTML = v; } else if (e.textContent !== v) e.textContent = v; }
function drawScreen(M){ const s = $('#scr'); if (!s) return;
  // La tuile entière est le bouton : un toucher n'importe où lance la tâche proposée (pas de « Commencer » ni « Pas maintenant »).
  const tap = M.pick && !M.btn; if (tap) { const gen = /^(Un moment pour toi|Rien de prévu|En entreprise|À l’école)/.test(M.big); M = {...M, big: shortT(M.pick) + '.', sub: gen || /Une tâche t’attend/.test(M.sub) ? 'Quand tu veux.' : M.sub}; s.dataset.act = 'start'; s.dataset.id = M.pick.id; } else if (s.dataset.act) { delete s.dataset.act; delete s.dataset.id; } const act = (M.kind === 'tache' && !M.paused) || M.kind === 'depart' || M.kind === 'rdv' || M.goal === 'fin du créneau' || (M.kind === 'libre' && M.goal === 'ça commence' && M.from && Date.now() >= M.from); if (s.classList.contains('act') !== act) s.classList.toggle('act', act);
  setTxt('#skind', tap ? '<span class="ring"></span>Touche quand tu y vas' : M.kind === 'depart' ? 'Départ' : M.kind === 'rdv' ? 'Rendez-vous' : douxOn() ? 'Aujourd’hui' : 'En ce moment', 1); setTxt('#sbig', M.big); setTxt('#ssub', M.sub); setTxt('#slive', M.live || '', 1);
  const ob = $('#sobj'), k = M.objs ? M.objs.join('|') : ''; if (ob.dataset.k !== k) { ob.innerHTML = M.objs ? objsHtml({objs: M.objs}) : ''; ob.dataset.k = k; }
  setTxt('#spath', songHtml(M), 1);
  const b = $('#sbtn'), bh = btnHtml(M); if (b.dataset.k !== bh) { b.innerHTML = bh; b.dataset.k = bh; } }
function renderNow(){ return screenHtml(); }
/* ---------- la route : voir arriver de loin les 7 prochains jours (choix du 24/12) ---------- */
function routeItems(){ const n = new Date(), d0 = new Date(n); d0.setHours(0, 0, 0, 0); const out = [], seen = new Set();
  const dist = t => Math.round((new Date(t).setHours(0, 0, 0, 0) - +d0) / 864e5);
  for (const x of (evs || [])) { if (hidEv(x) || x.rid || +x.e < +n) continue; const k = dist(+x.s); if (k < 1 || k > 7) continue; const key = (x.title || '') + k; if (seen.has(key)) continue; seen.add(key);
    const p = prepOf(x), w = p && p.social ? 3 : p && p.sortie ? 2 : 1; out.push({n: shortT(x), d: k, w, at: +x.s, day: +new Date(+x.s).setHours(12, 0, 0, 0)}); }
  for (let k = 1; k <= 7; k++) { const d = new Date(+d0 + k * 864e5 + 12 * 3600e3); const f = ferie(d); if (f && d.getDay() % 6) out.push({n: offOf(d) ? 'Jour off' : f, d: k, w: 1, at: +d, day: +d, off: 1}); }
  const ev5 = out.sort((a, b) => a.d - b.d || a.at - b.at).slice(0, 5), pays = [];
  try { const PL = payItems().filter(x => !x.projet); for (let k = 0; k <= 7; k++) { const d = new Date(+d0 + k * 864e5 + 12 * 3600e3), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    PL.filter(x => Math.min(x.d, last) === d.getDate()).forEach(x => pays.push({n: x.n.replace(/ \(.*\)$/, '') + ' part', d: k, w: 1, at: +d, day: +d, pay: x})); } } catch (e) {}
  return [...ev5, ...pays.slice(0, 3)].sort((a, b) => a.d - b.d || (a.pay ? 1 : 0) - (b.pay ? 1 : 0) || a.at - b.at); }
function routeHtml(){ const L = routeItems(), when = d => d <= 0 ? 'aujourd’hui' : d === 1 ? 'demain' : d === 2 ? 'après-demain' : d <= 4 ? 'dans quelques jours' : 'plus tard dans la semaine';
  const yOf = d => 150 + 430 * Math.pow(1 - Math.min(d, 7.2) / 7.5, 2.2), cnt = {};
  let h = `<svg viewBox="0 0 270 580" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="rgba(255,255,255,.22)"/><stop offset="1" stop-color="rgba(255,255,255,.02)"/></linearGradient></defs><path d="M 78 580 L 129 150 L 141 150 L 192 580 Z" fill="url(#rg)"/><path d="M 135 580 L 135 150" stroke="rgba(255,255,255,.25)" stroke-width="2" stroke-dasharray="10 12"/><line x1="0" y1="150" x2="270" y2="150" stroke="rgba(255,255,255,.12)"/></svg><span class="rme">toi</span>`;
  L.forEach((e, i) => { const same = cnt[e.d] = (cnt[e.d] || 0) + 1, y = yOf(Math.max(e.d, .6)) - (same - 1) * 46, sc = Math.max(.35, 1 - e.d / 8), side = i % 2 ? 1 : -1, x = 135 + side * (16 + (y - 150) / 430 * 52), blur = e.d > 3 ? (e.d - 3) * .5 : 0, sz = Math.round(8 + 12 * sc * e.w / 2);
    h += `<div class="lm${e.off ? ' off' : ''}${e.pay ? ' lpay' : ''}" data-act="${e.pay ? 'payopen' : 'dayfocus'}" data-d="${e.day}" role="button" style="left:${(x / 270 * 100).toFixed(1)}%;top:${(y / 580 * 100).toFixed(1)}%;opacity:${Math.max(.4, 1 - e.d / 9).toFixed(2)};filter:blur(${blur.toFixed(1)}px);font-size:${(11 + 5 * sc).toFixed(1)}px;max-width:${side < 0 ? 84 : 110}px;transform:translate(${side < 0 ? '-100%' : '0'},-100%);text-align:${side < 0 ? 'right' : 'left'}">${e.pay ? `<span class="lpl" style="display:block;margin:0 ${side < 0 ? '0 4px auto' : 'auto 4px 0'};width:${Math.round(18 + 16 * sc)}px;--c:${e.pay.hc || e.pay.c}">${payLg(e.pay, Math.round(18 + 16 * sc))}</span>` : `<i style="width:${sz}px;height:${sz}px;margin:0 ${side < 0 ? '0 4px auto' : 'auto 4px 0'};box-shadow:0 0 ${Math.round(14 * sc)}px ${Math.round(4 * sc)}px rgba(255,236,190,.7)"></i>`}<b>${esc(e.n)}</b><small>${when(e.d)}</small></div>`; });
  return `<section class="card wk route"><div class="k">Ce qui arrive</div>${L.length ? '' : '<p class="rnone">Rien de prévu dans les sept prochains jours.</p>'}<div class="road">${h}</div></section>`; }
/* ---------- réveil des jours off : quand tu poses ton téléphone + 8 h (choix du 24/12) ---------- */
let sleepI = null;
function sleepSync(){ if (!BS.native || !BS.sleepPlan || !sig || sig.v < 8) return; const n = new Date(), base = new Date(n); if (n.getHours() < 5) base.setDate(base.getDate() - 1); base.setHours(12, 0, 0, 0);
  const tm = new Date(+base + 864e5), free = weekMode(tm) === 'x' && settings.sleep !== false;
  if (!free) { BS.sleepPlan({on: false}); return; }
  const from = new Date(base); from.setHours(20, 0, 0, 0); const to = new Date(tm); to.setHours(5, 0, 0, 0); let latest = new Date(tm); latest.setHours(11, 30, 0, 0); latest = +latest;
  for (const x of (evs || [])) { if (x.allDay || hidEv(x) || new Date(+x.s).toDateString() !== tm.toDateString()) continue; const r = prepFor(x), st = r ? r.start : +x.s - 60 * MIN; if (st < latest) latest = st; }
  BS.sleepPlan({on: true, from: +from, to: +to, hours: 8, latest}); }
/* ---------- l'anneau du jour : la routine (3e tuile en glissant), aux couleurs du ciel, sans heures ---------- */
function rtnItems(){ const d = new Date(), out = []; for (const r of routs(d)) { if (rState(r.id) === 'skip') continue; const [h, m] = r.at.split(':').map(Number), at = h * 60 + (m || 0);
  if (r.avant) out.push({m: at - (r.am || 15), n: r.avant, g: rtnG(at - (r.am || 15))}); out.push({m: at, n: r.title === 'Courses' ? 'Les courses' : r.title, g: rtnG(at)}); }
  return out.sort((a, b) => a.m - b.m); }
const rtnG = m => m < 660 ? 'Le matin' : m < 1020 ? 'La journée' : m < 1200 ? 'Fin de journée' : 'Le soir';
const NI = {};
function nightImg(W, H){ const k = W + 'x' + H; if (NI[k]) return NI[k]; const S = 2, cv = document.createElement('canvas'); cv.width = W * S; cv.height = H * S; const x = cv.getContext('2d'); x.scale(S, S);
  let seed = 7; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  x.save(); x.translate(W * .5, H * .42); x.rotate(-.55); const g = x.createLinearGradient(0, -H * .18, 0, H * .18); g.addColorStop(0, 'rgba(200,210,255,0)'); g.addColorStop(.5, 'rgba(200,210,255,.07)'); g.addColorStop(1, 'rgba(200,210,255,0)'); x.fillStyle = g; x.fillRect(-W, -H * .18, W * 2, H * .36);
  for (let i = 0; i < 520; i++) { const u = (R() - .5) * W * 2, v = (R() + R() + R() - 1.5) * H * .12; x.fillStyle = `rgba(225,230,255,${(.08 + R() * .25).toFixed(2)})`; x.fillRect(u, v, .6, .6); } x.restore();
  for (let i = 0; i < 300; i++) { const px = R() * W, py = R() * H * .92, m = Math.pow(R(), 3.2), r = .25 + m * 1.15, a = .25 + m * .75, t = R(), col = t < .2 ? '255,226,200' : t < .45 ? '205,218,255' : '255,255,255';
    x.globalAlpha = a; x.fillStyle = `rgb(${col})`; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
    if (m > .72) { const gg = x.createRadialGradient(px, py, 0, px, py, r * 5); gg.addColorStop(0, `rgba(${col},.22)`); gg.addColorStop(1, `rgba(${col},0)`); x.fillStyle = gg; x.beginPath(); x.arc(px, py, r * 5, 0, 7); x.fill(); } }
  x.globalAlpha = 1; const mr = 17, mx = W * .82, my = H * .12;
  const halo = x.createRadialGradient(mx, my, mr * .8, mx, my, mr * 5); halo.addColorStop(0, 'rgba(240,236,220,.22)'); halo.addColorStop(1, 'rgba(240,236,220,0)'); x.fillStyle = halo; x.beginPath(); x.arc(mx, my, mr * 5, 0, 7); x.fill();
  x.save(); x.beginPath(); x.arc(mx, my, mr, 0, 7); x.clip();
  const body = x.createRadialGradient(mx - mr * .35, my - mr * .35, mr * .1, mx, my, mr * 1.05); body.addColorStop(0, '#f6f3ea'); body.addColorStop(.7, '#ddd8c9'); body.addColorStop(1, '#b9b3a3'); x.fillStyle = body; x.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
  for (let i = 0; i < 14; i++) { const a = R() * 7, d = Math.sqrt(R()) * mr * .8, cr = mr * (.08 + R() * .28); x.fillStyle = `rgba(120,118,110,${(.12 + R() * .2).toFixed(2)})`; x.beginPath(); x.arc(mx + Math.cos(a) * d, my + Math.sin(a) * d, cr, 0, 7); x.fill(); }
  x.filter = 'blur(2px)'; x.fillStyle = 'rgba(44,46,84,.88)'; x.beginPath(); x.ellipse(mx - mr * 1.05, my, mr * .95, mr * 1.2, 0, 0, 7); x.fill(); x.filter = 'none'; x.restore();
  try { return NI[k] = cv.toDataURL(); } catch (e) { return ''; } }
const bump = (h, a, b, c, d) => h <= a || h >= d ? 0 : h < b ? (h - a) / (b - a) : h <= c ? 1 : (d - h) / (d - c);
function skyDeco(h){ const night = Math.max(bump(h, 18.5, 21, 24.1, 25), bump(h + 24, 18.5, 21, 29.5, 31.5)), dawn = bump(h, 5.5, 6.8, 7.6, 9), sunO = bump(h, 6.3, 8, 17, 18.8), day = bump(h, 10, 12, 15, 16.5), dusk = bump(h, 16.5, 18, 19, 20.5);
  const p = Math.min(1, Math.max(0, (h - 6.5) / 12)), sx = 12 + p * 76, sy = 72 - Math.sin(p * Math.PI) * 58;
  const tw = [...Array(10)].map((_, i) => { const r = k => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); }; return `<i class="star" style="left:${(r(1) * 96 + 2).toFixed(1)}%;top:${(r(2) * 70 + 2).toFixed(1)}%;animation-delay:${(r(3) * 3).toFixed(2)}s"></i>`; }).join('');
  return `<div class="deco">${night > 0 ? `<div class="L" style="opacity:${night.toFixed(2)}"><img class="nimg" alt="" src="${nightImg(300, 560)}">${tw}<i class="shoot"></i></div>` : ''}${dawn > 0 ? `<div class="L" style="opacity:${dawn.toFixed(2)}"><div class="mist"></div></div>` : ''}${sunO > 0 ? `<div class="L" style="opacity:${sunO.toFixed(2)}"><i class="sun" style="left:${sx.toFixed(1)}%;top:${sy.toFixed(1)}%"></i></div>` : ''}${day > 0 ? `<div class="L" style="opacity:${(day * .9).toFixed(2)}"><i class="cloud" style="width:70px;left:14%;top:12%"></i><i class="cloud" style="width:52px;left:58%;top:26%;animation-duration:55s"></i></div>` : ''}${dusk > 0 ? `<div class="L" style="opacity:${dusk.toFixed(2)}"><div class="hz"></div></div>` : ''}</div>`; }
function rtnHtml(){ const n = new Date(), m = n.getHours() * 60 + n.getMinutes(), h = m / 60, it = rtnItems(), D0 = 360, D1 = 1440, ang = v => -Math.PI / 2 + (Math.min(D1, Math.max(D0, v)) - D0) / (D1 - D0) * Math.PI * 2;
  let cur = -1; it.forEach((x, i) => { if (x.m <= m) cur = i; }); const nx = it.find(x => x.m > m), live = cur >= 0 && m - it[cur].m < 45 && (!it[cur + 1] || it[cur + 1].m > m);
  const cx = 125, cy = 125, rr = 104, ae = ang(m); let sv = `<svg viewBox="0 0 250 250" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${rr}" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="3"/>`;
  if (m > D0) sv += `<path d="M ${cx} ${cy - rr} A ${rr} ${rr} 0 ${ae + Math.PI / 2 > Math.PI ? 1 : 0} 1 ${(cx + rr * Math.cos(ae)).toFixed(1)} ${(cy + rr * Math.sin(ae)).toFixed(1)}" fill="none" stroke="var(--acc)" stroke-width="4" stroke-linecap="round"/>`;
  it.forEach((x, i) => { const a = ang(x.m), X = (cx + rr * Math.cos(a)).toFixed(1), Y = (cy + rr * Math.sin(a)).toFixed(1);
    sv += i === cur && live ? `<circle cx="${X}" cy="${Y}" r="10" fill="var(--acc)"><animate attributeName="r" values="10;13;10" dur="1.6s" repeatCount="indefinite"/></circle><circle cx="${X}" cy="${Y}" r="10" fill="none" stroke="var(--acc)" stroke-width="2"><animate attributeName="r" values="10;28" dur="1.6s" repeatCount="indefinite"/><animate attributeName="opacity" values=".9;0" dur="1.6s" repeatCount="indefinite"/></circle>`
      : `<circle cx="${X}" cy="${Y}" r="6.5" fill="${x.m <= m ? 'rgba(255,255,255,.55)' : 'var(--m1)'}" stroke="rgba(255,255,255,.65)" stroke-width="2"/>`; });
  sv += '</svg>';
  const lab = live ? it[cur].g : 'Pour l’instant', big = live ? it[cur].n + '.' : 'Rien dans ta routine.';
  const sub = live ? (nx ? 'Ensuite : ' + nx.n.toLowerCase() + '.' : 'Et la journée est finie.') : nx ? `Ensuite : ${nx.n.toLowerCase()}, ${inSongs((nx.m - m) * MIN)}.` : 'Bonne nuit.';
  return `<section class="card rtn">${skyDeco(h)}<div class="k">Ta routine</div><div class="ring">${sv}<div class="c"><small>${esc(lab)}</small><b>${esc(big)}</b></div></div><p class="nx">${esc(sub)}</p></section>`; }
let rtnMin = -1;
function duoDots(){ const d = $('#duo'), o = $('#duod'); if (!d || !o) return; const i = Math.round(d.scrollLeft / (d.clientWidth + 28)); [...o.children].forEach((x, k) => x.classList.toggle('on', k === i)); }
document.addEventListener('scroll', e => { if (e.target && e.target.id === 'duo') duoDots(); }, {capture: true, passive: true});
function chipsHtml(o){
  return '' +
  EST.map(m => `<button class="chip ${o.est === m ? 'on' : ''}" data-act="set" data-f="est" data-v="${m}">${fmtD(m)}</button>`).join('') +
  `<span class="sep"></span><button class="chip imp ${o.imp ? 'on' : ''}" data-act="set" data-f="imp">Important</button><button class="chip urg ${o.urg ? 'on' : ''}" data-act="set" data-f="urg">Urgent</button>`; }
function rowHtml(t, done){ const o = openId === t.id;
  return `<div data-id="${t.id}" class="pr" style="--q:transparent"><div class="row">${!done && qOf(t) === 0 ? '<i class="dot hot" title="Urgent et important"></i>' : ''}<button class="ttl" data-act="open">${esc(t.title)}${!done && t.after > Date.now() ? '<small class="sl">Reporté à demain</small>' : ''}${!done && t.msg && t.sendAt && t.sendAt > Date.now() ? `<small class="sl">Envoi programmé : ${slotDay(t.sendAt)} ${hmw(t.sendAt)}</small>` : ''}${!done && (t.fond || t.fixe) && t.slots ? t.slots.filter(x => x.e > Date.now()).map(x => `<small class="sl">${t.fixe ? 'Prévu' : 'Créneau réservé'} : ${slotTxt(x)}</small>`).join('') : ''}</button>
  ${done ? `<button class="ib" data-act="undo" aria-label="Remettre à faire">${IC.undo}</button>` : `${t.after > Date.now() ? '' : '<button class="tmw" data-act="tomorrow">Demain</button>'}<button class="ck" data-act="done" aria-label="Fait"></button>`}</div>
  ${o ? `<div class="edit">${t.why ? `<p class="mut" style="font-size:13px;margin:0 0 4px">${esc(t.why)}</p>` : ''}${t.msg ? `<p class="mut" style="font-size:13.5px;margin:6px 0">« ${esc(t.msg)} »</p>${waBtn(t.msg, 'lnk')}${done ? '' : `<div class="sched"><span>Programmer l’envoi ${sendDay(t)} à</span><input class="hh" data-schedin="${t.id}" inputmode="numeric" placeholder="ex. 16:52" value="${esc(schedDraft[t.id] != null ? schedDraft[t.id] : t.sendAt ? hm(t.sendAt) : '')}" maxlength="6"><button class="chip on" data-act="sched">OK</button></div>${schedErr[t.id] ? `<p class="warn" style="font-size:13px;margin:0 0 6px">${esc(schedErr[t.id])}</p>` : ''}${t.sendAt ? '<button class="lnk" data-act="unsched">Annuler l’envoi programmé</button>' : ''}`}` : ''}${done ? '' : '<button class="lnk" data-act="start">Commencer</button>'}<button class="del" data-act="del">Supprimer</button></div>` : ''}</div>`; }
function renderList(){
  const list = todo();
  let h = `<section class="card all"><h2><span class="tag"></span>Tes tâches</h2>${list.length ? list.map(t => rowHtml(t)).join('') : `<div class="empty">Aucune tâche pour l’instant.</div>`}${aiMsg ? `<div class="mut" style="font-size:12.5px">${esc(aiMsg)}</div>` : ''}</section>`;
  const d = all().filter(t => t.status === 'done' && sameDay(t.doneAt)).sort((a, b) => b.doneAt - a.doneAt);
  if (d.length) h += `<section class="card" style="margin-top:12px"><div class="qh"><strong>Fait aujourd’hui</strong><small>${d.length}</small></div>${d.map(t => rowHtml(t, true)).join('')}</section>`;
  return h; }

/* ---------- première ouverture + réglages ---------- */
function stLine(ok, txt){ return `<div class="st"><i class="dot" style="background:${ok === true ? 'var(--perso)' : ok === false ? 'var(--tim)' : '#cfcdc7'}"></i><span>${txt}</span></div>`; }
const AI = () => !!(settings.key || BS.server), PRIMOK = () => !!(settings.prim || BS.server);
function setupFields(all){
  const cal = `<p class="lbl" style="margin-top:4px">${all ? '1. ' : ''}Ton agenda Google (lecture seule)</p>
  <ol class="steps"><li>Sur un ordinateur, ouvre Google Agenda → roue dentée → Paramètres.</li><li>Clique sur ton agenda à gauche, puis « Intégrer l’agenda ».</li><li>Copie « Adresse secrète au format iCal » et colle-la ici.</li></ol>
  <button class="btn" data-act="icspaste" style="margin:4px 0 8px">Coller mon lien d’agenda</button>
  <div class="field"><input id="ics" value="${esc(settings.ics || '')}" placeholder="https://calendar.google.com/…/basic.ics" autocomplete="off" inputmode="url"></div>`;
  if (!all) return cal;
  return cal + `<p class="lbl" style="margin-top:14px">2. Ta clé Claude ${BS.server ? '(facultatif : le serveur Boussole s’en charge)' : '(pour que Claude décide des priorités)'}</p>
  <ol class="steps"><li>Va sur platform.claude.com → API keys → Create key.</li><li>Colle-la ici. Elle reste seulement sur ton téléphone.</li></ol>
  <div class="field"><input id="key" type="password" value="${esc(settings.key || '')}" placeholder="sk-ant-…" autocomplete="off"></div>
  <p class="lbl" style="margin-top:14px">3. Ta clé PRIM (trajets RATP en temps réel, facultatif${BS.server ? ' : le serveur Boussole s’en charge' : ''})</p>
  <ol class="steps"><li>Connecte-toi sur prim.iledefrance-mobilites.fr.</li><li>Dans ton compte, génère ton jeton d’accès aux API (ta clé).</li><li>Colle-la ici. Elle reste seulement sur ton téléphone.</li></ol>
  <div class="field"><input id="prim" type="password" value="${esc(settings.prim || '')}" placeholder="clé PRIM" autocomplete="off"></div>`; }
function setupHtml(){
  if (settings.ics && AI() && notif.ok !== false) return '';
  if (settings.setupDone) return notif.ok === false ? `<section class="card"><p class="warn" style="margin:0">Les notifications sont coupées pour Boussole. Ouvre les réglages Android → Applications → Boussole → Notifications pour les autoriser.</p></section>` : '';
  return `<section class="card"><div class="qh"><strong>Pour commencer</strong><small>une seule fois</small></div>
  <p class="qd">${BS.server ? 'Une seule chose à coller' : 'Deux choses à coller'}, puis Boussole se débrouille toute seule.</p>${setupFields(!BS.server)}
  <div class="acts"><button class="btn" data-act="setupok">C’est bon</button></div></section>`; }
function settingsHtml(){
  return `<details class="card set" ${setOpen ? 'open' : ''}><summary>Réglages</summary>
  <div style="margin-top:12px">${payItems().length ? '<button class="ghost" data-act="payopen" style="margin:0 0 12px">Ce qui part chaque mois</button>' : ''}${stLine(notif.ok, notif.ok ? 'Notifications autorisées' : notif.ok === false ? 'Notifications refusées' : 'Notifications : sur le téléphone uniquement')}
  ${notif.ok && notif.exact !== 'granted' ? stLine(false, 'Heure exacte non autorisée : les rappels peuvent arriver en retard.') : ''}
  ${stLine(calState === 'ok' ? true : calState === 'err' ? false : null, calState === 'ok' ? 'Agenda lu' : calState === 'err' ? 'Agenda : ' + esc(calMsg) : calState === 'loading' ? 'Lecture de l’agenda…' : 'Agenda pas encore relié')}
  ${stLine(AI() ? true : null, settings.key ? 'Claude relié (ta clé)' : BS.server ? 'Claude relié (serveur Boussole)' : 'Claude pas encore relié')}
  ${stLine(!PRIMOK() ? null : ['auth', 'lieu', 'aucun', 'pos'].includes(primState) ? false : true, !PRIMOK() ? 'Trajets : estimés par Claude' : primState === 'auth' ? (settings.prim ? 'Clé PRIM refusée' : 'Trajets : le serveur a refusé') : primState === 'pos' ? 'Trajets : position du téléphone non autorisée' : primState === 'lieu' ? `Trajets : adresse introuvable pour « ${esc(primWhat)} ». Mets l’adresse complète dans ton agenda.` : primState === 'aucun' ? `Trajets : aucun trajet trouvé pour « ${esc(primWhat)} »` : 'Trajets en temps réel reliés (Île-de-France)')}
  ${PRIMOK() ? `<p class="lbl" style="margin:10px 0 4px">Mon adresse (départ des trajets)</p><div class="field"><input id="home" value="${esc(settings.home || '')}" placeholder="ex. 10 rue de la Paix, 75002 Paris" autocomplete="off"></div><button class="btn ghost" data-act="triptest">Tester le trajet</button>${tripTest ? `<p class="mut" style="font-size:13px;margin:4px 0 8px">${esc(tripTest)}</p>` : ''}` : ''}
  ${stLine(settings.gmail ? (mailState === 'ok' ? true : false) : null, settings.gmail ? (mailState === 'ok' ? (mailErr ? 'Gmail relié, mais : ' + esc(mailErr) : 'Gmail relié (lecture seule) : « À savoir »') : mailState === 'need' ? 'Gmail : accès à confirmer' : 'Gmail : ' + esc(mailWhy || 'lecture impossible')) : 'Gmail pas relié')}
  ${stLine(settings.gtasks ? gtState === 'ok' : null, settings.gtasks ? (gtState === 'ok' ? 'Tâches Google reliées : ' + (gtN == null ? 'lecture en cours…' : gtN === 0 ? 'aucune tâche à faire trouvée' : gtN + ' tâche' + (gtN > 1 ? 's' : '') + ' lue' + (gtN > 1 ? 's' : '')) + (gtAt ? ' (à ' + hm(gtAt) + ')' : '') : 'Tâches Google : ' + esc(gtWhy || 'lecture impossible')) : 'Tâches Google pas reliées')}
  <p class="mut" style="font-size:12px;margin:2px 0 6px">Application ${esc(appV || '?')} · mise à jour n° ${window.BS_WEB_V || 1}</p>${sig && sig.v >= 2 && !sig.full ? '<p class="warn" style="font-size:13px;margin:4px 0">Android bloque l’écran lumineux.</p><button class="btn" data-act="sigset" data-w="full">Autoriser l’écran lumineux</button>' : ''}${sig && sig.v >= 2 && !sig.exact ? '<button class="btn" data-act="sigset" data-w="exact">Autoriser les signaux à l’heure exacte</button>' : ''}${sig && sig.v >= 2 && sig.full && !sig.overlay ? '<button class="btn ghost" data-act="sigset" data-w="overlay">Écran lumineux même quand tu utilises le téléphone</button>' : ''}${sig && sig.v >= 3 ? '<p style="font-size:13px;margin:10px 0 4px">Style du signal</p><div style="display:flex;flex-wrap:wrap;gap:6px">' + ['Couleur pleine','Phare','Chemin','Objets','Nuit douce'].concat(sig.v >= 7 ? ['Phare en couleur'] : []).map((n, i) => `<button class="chip${(settings.sigStyle || (sig.v >= 7 ? 6 : 1)) === i + 1 ? ' on' : ''}" data-act="sigstyle" data-s="${i + 1}">${n}</button>`).join('') + '</div>' : ''}${sig && sig.v >= 8 ? `<p style="font-size:13px;margin:12px 0 4px">Réveil des jours off</p><p class="mut" style="font-size:12.5px;margin:0 0 6px">${settings.sleep === false ? 'Désactivé.' : 'La veille d’un jour sans travail, le réveil sonne huit heures après le moment où tu poses ton téléphone (au plus tard avant ce qui est prévu le lendemain).'}${sleepI && sleepI.wakeAt > Date.now() ? ' Réveil prévu à ' + hmw(sleepI.wakeAt) + '.' : ''}</p>${sleepI && !sleepI.access && settings.sleep !== false ? '<button class="btn" data-act="sleepacc">Autoriser Boussole à voir quand tu poses ton téléphone</button>' : ''}<button class="btn ghost" data-act="sleeponoff">${settings.sleep === false ? 'Activer le réveil des jours off' : 'Désactiver le réveil des jours off'}</button>` : ''}${sig && sig.v < 2 ? '<p class="warn" style="font-size:13px;margin:4px 0">Installe la dernière version de l’application pour avoir le son et l’écran lumineux.</p>' : ''}
  ${stLine(lastBackup ? true : null, lastBackup ? `Sauvegardé il y a ${fmtD(Math.max(1, (Date.now() - lastBackup) / 60000))} : historique et à venir` : 'Sauvegarde : sur le téléphone uniquement')}${restored ? stLine(true, 'Tes données ont été récupérées depuis la sauvegarde.') : ''}</div>
  <div class="acts"><button class="btn ghost" data-act="test">Tester une notification</button>${notif.ok && notif.exact !== 'granted' ? '<button class="btn ghost" data-act="exact">Autoriser l’heure exacte</button>' : ''}<button class="btn ghost" data-act="cal">Tout relire</button><button class="btn ghost" data-act="airank">Laisser Claude tout reprioriser</button>${settings.gmail ? '<button class="btn ghost" data-act="gmailoff">Délier Gmail</button>' : '<button class="btn ghost" data-act="gmail">Relier Gmail</button>'}${settings.gtasks ? (gtState === 'need' ? '<button class="btn ghost" data-act="gtasks">Confirmer les tâches Google</button>' : '<button class="btn ghost" data-act="gtasksoff">Délier les tâches Google</button>') : '<button class="btn" data-act="gtasks">Relier mes tâches Google</button>'}</div>
  <p class="lbl" style="margin-top:16px">Ma journée</p><div class="times"><span>de</span><input type="time" id="ds" value="${esc(settings.start)}"><span>à</span><input type="time" id="de" value="${esc(settings.end)}"></div>
  <div style="margin-top:14px">${setupFields(true)}</div></details>`; }
function render(){ try { const po = document.querySelector('.payov .pbx'); if (po && !payDrag && !payHold && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('.payov input'))) po.innerHTML = payCardHtml(); } catch (e) {} if (payDrag || payHold) { clearTimeout(render.t); render.t = setTimeout(render, 1500); return; } const ae = document.activeElement; if (ae && ae.dataset && (ae.dataset.schedin || ae.dataset.pamt || ae.dataset.pf || ae.id === 'ics')) { clearTimeout(render.t); render.t = setTimeout(render, 2000); return; } try { planFond(); } catch (e) {}
  if (document.activeElement && document.activeElement.closest('#main input,#hero input')) { pending = true; return; }
  pending = false;
  // Garde le bloc en focus d'un rendu à l'autre, sans animation (sinon il clignote à chaque toucher).
  const pfL = () => [document.querySelector('#scr'), ...document.querySelectorAll('#main > section, #main > details')].filter(Boolean), pfOld = pfL(), pfI = pfOld.findIndex(e => e.classList.contains('infocus')), pfK = pfI >= 0 ? pfOld[pfI].className.replace(/\binfocus\b/, '').trim() : '';
  document.body.classList.add('pfnt');
  // Tuile du moment au milieu : glisser vers la droite = la routine (anneau du jour), vers la gauche = la semaine.
  const su = setupHtml(), dz = $('#duo'), dx = dz ? dz.scrollLeft : null; $('#hero').innerHTML = (su ? `<div class="wrap" style="padding-bottom:0">${su}</div>` : '') + `<div class="duo" id="duo"><div class="pane pr" id="prt">${rtnHtml()}</div><div class="pane">${renderNow()}</div><div class="pane pw">${routeHtml()}</div></div><div class="duod" id="duod"><i></i><i></i><i></i></div>`;
  { const d = $('#duo'); d.scrollLeft = dx != null ? dx : d.clientWidth + 28; duoDots(); }
  const P = planOn(); $('#main').innerHTML = dayFocusHtml() + clCardHtml() + infoHtml() + depHtml() + (P ? seqHtml(P) : '') + renderList() + docsHtml() + settingsHtml();
  if (pfI >= 0) { const L = pfL(), el = L.find(e => e.className.trim() === pfK) || L[pfI]; if (el) { el.classList.add('infocus'); pfCur = el; } }
  tick(); syncNotifs(); pageFocus(); requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('pfnt'))); }

/* ---------- Nuit douce : couleurs du fond selon l'heure ---------- */
const SKY = [[0,'#0f1226','#1a1e36','#9db4ff','#232a52','#2e2550'],[5.5,'#121429','#1c1f38','#a9b8ff','#262b52','#33284f'],[7,'#231b33','#2e2440','#ffb38a','#5a3461','#8f5466'],[9.5,'#132538','#1c3048','#ffd166','#235079','#2f6c8a'],[13,'#13304b','#1b3c5a','#8ee6ff','#1f6293','#2b80a6'],[16,'#1a2c44','#233853','#ffc98a','#2e5480','#5a5d8e'],[18,'#2a1f3d','#352a4b','#ffb070','#6b3a6b','#b0565c'],[20,'#14172a','#1e2238','#7ee0b5','#2b3157','#3b2c5a'],[24,'#0f1226','#1a1e36','#9db4ff','#232a52','#2e2550']];
function sky(){ const n = new Date(), h = n.getHours() + n.getMinutes() / 60; let i = 0; while (SKY[i + 1][0] <= h && i < SKY.length - 2) i++;
  const a = SKY[i], b = SKY[i + 1], t0 = Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0]))), t = t0 * t0 * (3 - 2 * t0);
  const hx = c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)), mix = (x, y) => '#' + hx(x).map((v, k) => Math.round(v + (hx(y)[k] - v) * t).toString(16).padStart(2, '0')).join('');
  const st = document.documentElement.style; st.setProperty('--bg', mix(a[1], b[1])); st.setProperty('--card', mix(a[2], b[2])); st.setProperty('--acc', mix(a[3], b[3])); st.setProperty('--m1', mix(a[4], b[4])); st.setProperty('--m2', mix(a[5], b[5]));
  const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.content = mix(a[4], b[4]); }
sky(); setInterval(sky, 60e3);

/* ---------- actions ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.id === 'scr' && (fanOpen || muteOpen || e.target.closest('button,a,input,textarea,#fan,.imps,.dov,.tk,.objs'))) return;
  const act = b.dataset.act, hold = b.closest('[data-id]'), t = hold ? tasks[hold.dataset.id] : null;
  if (act === 'icspaste') { (BS.paste ? BS.paste() : Promise.resolve('')).then(v => setIcs(v)); return; }
  if (act === 'gtasks') { gtConnect(); return; }
  if (act === 'gtasksoff') { for (const t of all()) if (t.src && t.src.startsWith('gtask:') && t.status === 'todo' && !t.acc) delete tasks[t.id]; saveTasks(); settings = {...settings, gtasks: false}; gtState = 'off'; saveSettings(); return; }
  if (act === 'gmail') { gmailConnect(); return; }
  if (act === 'gmailoff') { settings = {...settings, gmail: false, infos: [], mailKey: null}; mailState = 'off'; saveSettings(); return; }
  if (act === 'infovu') { settings = {...settings, infos: (settings.infos || []).map(x => x.id === b.dataset.i ? {...x, seen: true} : x)}; saveSettings(); return; }
  if (act === 'docrm') { settings = {...settings, docs: (settings.docs || []).filter(x => x.id !== b.dataset.d)}; docMsg = ''; mergeEvs(); saveSettings(); return; }
  if (act === 'mute') { if (muteOn()) { settings = {...settings, mute: null}; muteOpen = false; saveSettings(); syncNotifs(); } else { muteOpen = true; render(); } return; }
  if (act === 'muteclose') { muteOpen = false; render(); return; }
  if (act === 'muteset') { const m = +b.dataset.m; settings = {...settings, mute: {until: m === -1 ? -1 : Date.now() + m * MIN}}; muteOpen = false; saveSettings(); syncNotifs(); return; }
  if (act === 'stepok') { const M = moment(); if (M.R) { stepJump[M.R.x.id] = M.ci + 1; chime(1); tick(); } return; }
  if (act === 'impok') { settings = {...settings, imp: {...settings.imp, seen: true}}; saveSettings(); return; }
  if (act === 'impundo') { const i = settings.imp; if (i) for (const id of i.hide || []) delete stepJump[id]; settings = {...settings, imp: null}; saveSettings(); return; }
  if (act === 'care') { const i = settings.imp; if (!i) return; const n = +b.dataset.n, c = i.care || []; settings = {...settings, imp: {...i, care: c.includes(n) ? c.filter(x => x !== n) : [...c, n]}}; saveSettings(); return; }
  if (act === 'wa' && b.closest('.imps') && settings.imp) { BS.openExternal('https://wa.me/?text=' + encodeURIComponent(b.dataset.msg)); settings = {...settings, imp: {...settings.imp, sent: true}}; setTimeout(saveSettings, 600); return; }
  if (act === 'sched') { const row = b.closest('[data-id]'), tt = tasks[row.dataset.id], inp = row.querySelector('[data-schedin]'); if (!tt || !inp) return; const hmv = parseHM(inp.value);
    if (!hmv) { schedErr[tt.id] = 'Écris une heure, par exemple 8:47 ou 16h52.'; render(); return; }
    const d = msgDay(tt); d.setHours(hmv[0], hmv[1], 0, 0); if (+d <= Date.now()) { schedErr[tt.id] = 'Cette heure est déjà passée.'; render(); return; }
    delete schedErr[tt.id]; delete schedDraft[tt.id]; inp.blur(); put({...tt, sendAt: +d}); syncNotifs(); return; }
  if (act === 'dayfocus') { dayFrom = b.getBoundingClientRect(); dayFocus = Number(b.dataset.d); const old = document.querySelector('.dayf'); if (old) old.remove(); $('#main').insertAdjacentHTML('afterbegin', dayFocusHtml()); dayZoom(true); return; }
  if (act === 'dayclose') { const it = e.target.closest('.car .di'); if (it && !it.classList.contains('on')) { it.scrollIntoView({behavior: 'smooth', inline: 'center', block: 'nearest'}); return; } dayZoom(false); return; }
  if (act === 'unsched') { const t = tasks[b.closest('[data-id]').dataset.id]; if (t) { const n = {...t}; delete n.sendAt; put(n); syncNotifs(); } return; }
  if (act === 'wa') { BS.openExternal('https://wa.me/?text=' + encodeURIComponent(b.dataset.msg)); return; }
  if (act === 'set') { const f = b.dataset.f, v = f === 'est' ? Number(b.dataset.v) : f === 'ctx' ? b.dataset.v : null;
    if (t) put({...t, ai: 'manual', [f]: v === null ? !t[f] : v, ...(f === 'est' && t.status !== 'doing' ? {dur: v} : {})}); return; }
  if (act === 'setupok') { settings = {...settings, setupDone: true}; saveSettings(); loadCal(); return; }
  if (act === 'ecoute') { ecOpen(); return; }
  if (act === 'platsshow') { document.querySelectorAll('.pov').forEach(e => e.remove()); document.body.insertAdjacentHTML('beforeend', `<div class="pov" data-act="platshut">${platsHtml()}</div>`); requestAnimationFrame(() => { const o = document.querySelector('.pov'); if (o) o.classList.add('on'); }); return; }
  if (act === 'platopen') { const x = (settings.plats || []).find(y => y.id === b.dataset.id); if (!x) return; document.querySelectorAll('.pov').forEach(e => e.remove()); document.body.insertAdjacentHTML('beforeend', platBox(x)); requestAnimationFrame(() => { const o = document.querySelector('.pov'); if (o) o.classList.add('on'); }); return; }
  if (act === 'platshut') { if (e.target.closest('.pbox')) return; document.querySelectorAll('.pov').forEach(e => e.remove()); return; }
  if (act === 'platcl') { const x = (settings.plats || []).find(y => y.id === b.dataset.id); if (x) clAdd(x.ing.map(i => i.replace(/^[\d.,/½¼¾]+\s*(g|kg|cl|ml|l)?\s*(de |d’|d')?/i, '').replace(/^(une?|des|du|de la|quelques)\s+/i, ''))); b.textContent = 'Ajouté à ta liste de courses'; return; }
  if (act === 'platnow') { settings = {...settings, platNow: b.dataset.id}; saveSettings(); document.querySelectorAll('.pov').forEach(e => e.remove()); render(); return; }
  if (act === 'clqp' || act === 'clqm') { const d = act === 'clqp' ? 1 : -1; settings = {...settings, cl: (settings.cl || []).map(x => x.id === b.dataset.id ? {...x, q: Math.max(1, Math.min(20, (x.q || 1) + d))} : x)}; saveSettings(); render(); return; }
  if (act === 'cltick') { settings = {...settings, cl: (settings.cl || []).map(x => x.id === b.dataset.id ? {...x, done: x.done ? 0 : Date.now()} : x)}; saveSettings(); render(); return; }
  if (act === 'payopen') { payOpen(); return; }
  if (act === 'payadd') { payForm = !payForm; render(); setTimeout(() => { const i = document.querySelector('.payov [data-pf="n"]') || document.querySelector('[data-pf="n"]'); if (i) i.focus(); }, 60); return; }
  if (act === 'paytot') { payTotOn = !payTotOn; b.classList.toggle('on', payTotOn); return; }
  if (act === 'payaddno') { payForm = false; render(); return; }
  if (act === 'payundo') { if (payUndo) { const L = [...(settings.pay || [])]; L.splice(payUndo.i, 0, payUndo.x); settings = {...settings, pay: L, payNo: (settings.payNo || []).filter(y => y !== payUndo.x.id)}; payUndo = null; saveSettings(); } render(); return; }
  if (act === 'payaddok') { const f = b.closest('.pform'), v = k => (f.querySelector(`[data-pf="${k}"]`) || {}).value || '', n = v('n').trim(), d = parseInt(v('d'), 10), a = parseFloat(v('a').replace(/[^0-9,.]/g, '').replace(',', '.'));
    if (!n) { f.querySelector('[data-pf="n"]').focus(); return; } if (!(d >= 1 && d <= 31)) { f.querySelector('[data-pf="d"]').focus(); return; }
    const id = 'c' + Date.now().toString(36); settings = {...settings, pay: [...(settings.pay || []), {id, n: n.slice(0, 40), d, a: isFinite(a) && a > 0 ? Math.round(a * 100) / 100 : undefined, c: PAYC[(settings.pay || []).length % PAYC.length]}]}; payForm = false; paySel = d; saveSettings(); document.activeElement && document.activeElement.blur && document.activeElement.blur(); render(); return; }
  if (act === 'clok') { settings = {...settings, cl: (settings.cl || []).filter(x => x.id !== b.dataset.id)}; saveSettings(); render(); return; }
  if (act === 'sleepacc') { BS.sleepSetting && BS.sleepSetting(); return; }
  if (act === 'sleeponoff') { settings = {...settings, sleep: settings.sleep === false}; saveSettings(); sleepSync(); return; }
  if (act === 'sigstyle') { settings.sigStyle = +b.dataset.s; BS.setSigStyle && BS.setSigStyle(settings.sigStyle); saveSettings(); BS.previewSig && BS.previewSig(settings.sigStyle); return; }
  if (act === 'triptest') { const N = Date.now(), x = (evs || []).filter(e => e.loc && !e.allDay && +e.e > N).sort((a, b) => a.s - b.s)[0];
    if (!x) { tripTest = 'Aucun rendez-vous à venir avec une adresse dans ton agenda.'; render(); return; }
    tripTest = 'Recherche du trajet pour « ' + x.title + ' »…'; render();
    BS.trajet({ prim: settings.prim, home: settings.home }, x.loc, Math.max(+x.s, N + 60 * MIN)).then(t => { tripTest = !t ? 'Pas de service de trajet disponible ici (hors Île-de-France ?).' : t.min ? `« ${x.title} » (${x.loc}) : ${t.min} min${t.bus && t.bus.at ? ', ' + busTxt(t.bus) : t.lines && t.lines.length ? ', ' + t.lines.join(' puis ') : ''}.` : `« ${x.title} » (${x.loc}) : ${({pos: settings.home ? 'ton adresse est introuvable' : 'position du téléphone refusée (ou mets ton adresse ci-dessus)', lieu: 'adresse introuvable', aucun: 'aucun trajet trouvé', auth: 'le serveur refuse'})[t.err] || t.err}${t.msg ? ' (' + t.msg + ')' : ''}.`; render(); })
      .catch(e => { tripTest = 'Erreur : ' + String(e && (e.code || e.message) || e).slice(0, 120); render(); }); return; }
  if (act === 'sigset') { BS.openSetting && BS.openSetting(b.dataset.w); return; }
  if (act === 'test') { BS.testNotif().then(ok => { if (!ok) alertLine('Les notifications marchent seulement dans l’app installée.'); }); return; }
  if (act === 'exact') { import_exact(); return; }
  if (act === 'cal') { loadCal(); loadGTasks(); setTimeout(() => loadMail(true), 1500); return; }
  if (act === 'airank') { classify(true); return; }
  if (act === 'plango') { const ids = todo().filter(t => t.status === 'todo').map(t => t.id); if (ids.length) setPlan({day: today(), start: Date.now(), created: Date.now(), ids}); return; }
  if (act === 'planstop') { setPlan(null); return; }
  if (act === 'replan') { const p = planOn(); if (!p) return; const ids = sched(p).filter(x => x.t.status !== 'done').map(x => x.t.id); setPlan(ids.length ? {...p, start: Date.now(), created: Date.now(), ids} : null); return; }
  if (act === 'pup' || act === 'prm') { const p = planOn(); if (!p) return; const ids = [...p.ids], i = ids.indexOf(b.dataset.t); if (i < 0) return; if (act === 'prm') ids.splice(i, 1); else if (i > 0) [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; setPlan(ids.length ? {...p, ids} : null); return; }
  if (act === 'pdone') { const p = planOn(), x = p && sched(p).find(y => y.t.id === b.dataset.t); if (!x) return; const N = Date.now(), ok = N >= x.s && N <= x.e + 3600000, real = ok ? Math.max(1, Math.round((N - x.s) / 60000)) : null;
    put({...x.t, status: 'done', runAt: null, real, acc: real ? real * 60000 : (x.t.acc || 0), doneAt: N}); return; }
  if (act === 'rkeep' || act === 'rskip') { const r = settings.rday && settings.rday.day === today() ? {...settings.rday} : {day: today()}; r[b.dataset.r] = act === 'rkeep' ? 'keep' : 'skip'; settings = {...settings, rday: r}; saveSettings(); return; }
  const a = active();
  if (act === 'pause' && a) { put({...a, acc: elapsed(a), runAt: null}); return; }
  if (act === 'resume' && a) { put({...a, runAt: Date.now()}); return; }
  if (act === 'plus5' && a) { put({...a, dur: (a.dur || a.est || 15) + 5}); return; }
  if (act === 'finish' && a) { const el = elapsed(a); nrgLog(Date.now() - el, Math.min(1, (a.est || 15) * 60000 / Math.max(60000, el))); put({...a, status: 'done', acc: el, runAt: null, real: Math.max(1, Math.round(el / 60000)), doneAt: Date.now()}); return; }
  if (act === 'tomorrow' && t) { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); const nt = {...t, after: +d, status: 'todo', runAt: null};
    if (nt.due && nt.due < +d + 864e5 && (!nt.fond || nt.due < Date.now())) nt.due = Math.max(nt.due + 864e5, +d + 18 * 3600e3); if (nt.slots) nt.slots = nt.fixe ? nt.slots.map(x => x.e > Date.now() ? {...x, s: Math.max(x.s, +d + 19 * 3600e3), e: Math.max(x.s, +d + 19 * 3600e3) + (x.e - x.s)} : x) : nt.slots.filter(x => x.e <= Date.now()); if (nt.sendAt && nt.sendAt < +d) nt.sendAt += 864e5;
    skip = skip.filter(i => i !== t.id); put(nt); planFond(); syncNotifs(); return; }
  if (act === 'later' && a) { put({...a, status: 'todo', acc: elapsed(a), runAt: null, dur: null}); return; }
  if (!t) return;
  if (act === 'start') { pauseOthers(t.id); window.scrollTo({top: 0, behavior: 'smooth'}); put({...t, status: 'doing', dur: t.est || 15, runAt: Date.now(), acc: t.acc || 0}); return; }
  if (act === 'skip') { nrgLog(Date.now(), .2); skip.push(t.id); render(); return; }
  if (act === 'done') { nrgLog(Date.now() - (t.acc || 0), t.acc && t.est ? Math.min(1, t.est * 60000 / Math.max(60000, t.acc)) : .8); put({...t, status: 'done', runAt: null, real: t.acc ? Math.max(1, Math.round(t.acc / 60000)) : null, doneAt: Date.now()}); return; }
  if (act === 'undo') { put({...t, status: 'todo', doneAt: null, real: null}); return; }
  if (act === 'open') { openId = openId === t.id ? null : t.id; render(); return; }
  if (act === 'del') { openId = null; del(t.id); }
});
function alertLine(txt){ $('#sync').textContent = txt; setTimeout(() => { $('#sync').textContent = ''; }, 6000); }
async function import_exact(){ await BS.exactSetting(); boot_notifs(); }
// Un lien d'agenda collé est pris tout de suite, sans devoir quitter le champ.
document.addEventListener('input', e => { if (e.target.id !== 'ics') return; const v = e.target.value.trim();
  if (/(https|webcal):\/\/\S+\.ics/i.test(v)) e.target.blur(); });
function setIcs(raw, allowEmpty){ const v = String(raw || '').trim(), u = (v.match(/(https|webcal):\/\/[^\s"'<>]+/i) || [''])[0];
  if (!v && !allowEmpty) { calState = 'err'; calMsg = 'rien n’est copié. Copie d’abord l’« Adresse secrète au format iCal ».'; render(); return; }
  if (v && !u) { calState = 'err'; calMsg = 'ce que tu as copié n’est pas un lien. Copie l’« Adresse secrète au format iCal ».'; render(); return; }
  settings = {...settings, ics: u.replace(/^webcal:/i, 'https:')}; calMsg = ''; LS.set('bs_settings', settings); backup();
  if (u) { calState = 'loading'; loadCal(); } else { evs = null; calState = 'off'; render(); } }
document.addEventListener('change', e => {
  const id = e.target.id, v = e.target.value.trim();
  if (id === 'ics') { setIcs(v, true); return; }
  if (id === 'home') { settings = {...settings, home: v.slice(0, 160)}; LS.set('bs_settings', settings); backup(); primState = null; live = {}; LS.set('bs_live', live); setTimeout(liveTrips, 300); render(); return; }
  if (id === 'prim') { settings = {...settings, prim: v}; LS.set('bs_settings', settings); primState = null; live = {}; LS.set('bs_live', live); if (v) setTimeout(liveTrips, 300); render(); return; }
  if (id === 'key') { settings = {...settings, key: v}; LS.set('bs_settings', settings); backup(); if (v) setTimeout(() => { lifeTasks(); prepAsk(); classify(false); }, 300); return; }
  if (id === 'ds' || id === 'de') { if (v) { settings = {...settings, [id === 'ds' ? 'start' : 'end']: v}; saveSettings(); } }
});
document.addEventListener('focusout', () => setTimeout(() => { if (pending) render(); }, 0));

/* ---------- agenda ---------- */
let calBusy = false;
async function loadCal(){
  if (!settings.ics || calBusy) return; calBusy = true; if (!evs) calState = 'loading'; render();
  try { const l = await BS.readCalendar(settings.ics, 8); calL = l; mergeEvs(); calState = 'ok'; LS.set('bs_evs', l); setTimeout(lifeTasks, 800); setTimeout(prepAsk, 1600); }
  catch (e) { calState = 'err'; calMsg = /http 40[34]/.test(e.message) ? 'le lien n’est plus valide, recopie-le.' : e.message === 'format' ? 'ce lien n’est pas un agenda iCal.' : 'pas de connexion pour le moment.'; }
  calBusy = false; render(); }


/* ---------- documents déposés : emploi du temps, planning, calendrier ---------- */
let calL, docMsg = '', docBusy = false;
const addWeeks = (t, w) => { const d = new Date(t); d.setDate(d.getDate() + 7 * w); return +d; };
function docEvs(){ const out = [], d0 = new Date(); d0.setHours(0, 0, 0, 0); const lo = +d0, hi = lo + 15 * 864e5;
  for (const d of settings.docs || []) {
    if (d.ics) { try { for (const x of BS.parseIcs(d.ics, 14)) out.push({...x, id: 'doc:' + d.id + ':' + x.id, doc: d.id}); } catch (e) {} continue; }
    for (const it of d.items || []) { const s0 = new Date(it.s), e0 = new Date(it.e); if (isNaN(s0)) continue;
      const len = !isNaN(e0) && e0 > s0 ? e0 - s0 : 3600e3, until = it.u ? +new Date(it.u + 'T23:59') : Infinity; let s = +s0, k = 0;
      if (it.w) while (s + len < lo && k++ < 300) s = addWeeks(s, it.w);
      for (k = 0; k < 60 && s < hi && s <= until; k++) { if (s + len > lo) out.push({id: 'doc:' + d.id + ':' + it.k + ':' + s, title: it.t, loc: it.l || '', s: new Date(s), e: new Date(s + len), allDay: false, doc: d.id}); if (!it.w) break; s = addWeeks(s, it.w); } } }
  return out; }
function mergeEvs(){ if (calL === undefined) calL = evs ? evs.filter(x => !String(x.id).startsWith('doc:')) : null;
  const d = docEvs(); evs = calL || d.length ? [...(calL || []), ...d].sort((a, b) => a.s - b.s) : null; }
const b64 = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => ko(new Error('read')); r.readAsDataURL(f); });
function docPrompt(){ const n = new Date();
  return `Ce document contient un emploi du temps, un planning ou un calendrier. Nous sommes le ${n.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'})}. Relève chaque créneau horaire (cours, réunion, rendez-vous, examen, service…).
Règles :
- debut et fin au format AAAA-MM-JJTHH:MM, heure locale.
- Si le document donne une semaine type sans dates (par exemple un emploi du temps Pronote), place chaque créneau à sa prochaine date à partir d'aujourd'hui et mets toutes_les_semaines à 1 (ou 2 pour une semaine sur deux, semaine A/B).
- Si le créneau a une date précise, toutes_les_semaines = 0.
- jusqu_au : dernière date si le document l'indique (AAAA-MM-JJ), sinon "".
- titre : 1 à 4 mots. lieu : la salle ou l'adresse si elle est écrite, sinon "".
- Ignore ce qui est passé depuis plus d'une semaine. N'invente aucun horaire absent du document.
Réponds UNIQUEMENT par un tableau JSON : [{"titre":"Maths","debut":"2026-12-14T08:00","fin":"2026-12-14T09:00","lieu":"","toutes_les_semaines":1,"jusqu_au":""}]`; }
async function addDoc(f){
  if (!f || docBusy) return; docBusy = true; docMsg = 'Lecture de « ' + f.name + ' »…'; render();
  try { const id = 'd' + Date.now().toString(36), name = String(f.name || 'Document').slice(0, 60);
    if (/\.ics$/i.test(f.name) || f.type === 'text/calendar') { const txt = await f.text(); if (txt.length > 1.5e6) throw new Error('big'); const n = BS.parseIcs(txt, 14).length;
      settings = {...settings, docs: [...(settings.docs || []), {id, name, at: Date.now(), ics: txt}]}; docMsg = `${name} : ${n} créneau${n > 1 ? 'x' : ''} dans les deux semaines.`; }
    else { const mime = /\.pdf$/i.test(f.name) ? 'application/pdf' : f.type;
      if (mime !== 'application/pdf' && !/^image\/(png|jpeg|webp|gif)$/.test(mime)) throw new Error('type'); if (f.size > 9e6) throw new Error('big'); if (!AI()) throw new Error('noai');
      const arr = await BS.askJson(settings.key, docPrompt(), {mime, data: await b64(f)});
      const items = (Array.isArray(arr) ? arr : []).slice(0, 300).map((x, k) => ({k, t: String(x.titre || '').slice(0, 80), s: String(x.debut || ''), e: String(x.fin || ''), l: String(x.lieu || '').slice(0, 80), w: [1, 2].includes(Number(x.toutes_les_semaines)) ? Number(x.toutes_les_semaines) : 0, u: /^\d{4}-\d{2}-\d{2}$/.test(x.jusqu_au || '') ? x.jusqu_au : ''})).filter(x => x.t && !isNaN(new Date(x.s)));
      if (!items.length) throw new Error('vide');
      settings = {...settings, docs: [...(settings.docs || []), {id, name, at: Date.now(), items}]}; docMsg = `${name} : ${items.length} créneau${items.length > 1 ? 'x' : ''} ajouté${items.length > 1 ? 's' : ''}.`; }
    mergeEvs(); saveSettings(); setTimeout(lifeTasks, 800); setTimeout(prepAsk, 1600); }
  catch (e) { const m = e && e.message; docMsg = m === 'type' ? 'Ce type de fichier n’est pas lu. Essaie un PDF, une photo ou un fichier .ics.' : m === 'big' ? 'Ce fichier est trop lourd.' : m === 'vide' ? 'Je n’ai trouvé aucun horaire dans ce document.' : m === 'format' ? 'Ce fichier .ics n’est pas lisible.' : m === 'noai' ? 'Il faut Claude pour lire un PDF ou une photo.' : errTxt(BS.claudeErr(e)) || 'Pas de connexion pour le moment.'; }
  docBusy = false; render(); }
function docsHtml(){ const d = settings.docs || [];
  return `<section class="card docs"><label class="addoc"><span>${docBusy ? 'Lecture en cours…' : 'Ajouter un document'}</span><input type="file" id="docf" accept=".ics,.pdf,image/*,text/calendar,application/pdf" ${docBusy ? 'disabled' : ''}></label>
  ${docMsg ? `<p class="mut" style="font-size:13px;margin:6px 0 0">${esc(docMsg)}</p>` : ''}
  ${d.length ? `<div class="dl">${d.map(x => `<div class="drow"><span>${esc(x.name)}</span><button class="lnk" data-act="docrm" data-d="${esc(x.id)}">Retirer</button></div>`).join('')}</div>` : ''}</section>`; }
document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.schedin; if (k) schedDraft[k] = e.target.value; });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.schedin) { const b = e.target.closest('[data-id]').querySelector('[data-act=sched]'); if (b) b.click(); } });
document.addEventListener('change', e => { const sc = e.target.dataset && e.target.dataset.sched; if (!sc || !tasks[sc]) return; const v = e.target.value; e.target.blur(); if (!v) return; const t = tasks[sc], d = msgDay(t), [h, m] = v.split(':').map(Number); d.setHours(h, m, 0, 0); let at = +d; if (at <= Date.now()) at += 864e5; put({...t, sendAt: at}); syncNotifs(); });
document.addEventListener('change', e => { if (e.target.id !== 'docf') return; const f = e.target.files && e.target.files[0]; e.target.blur(); e.target.value = ''; addDoc(f); });

/* ---------- Claude décide ---------- */
const errTxt = c => c === 'apptoken' ? 'Le serveur Boussole ne reconnaît pas l’app (secret APP_TOKEN dans Cloudflare).' : c === 'auth' ? (settings.key ? 'La clé Claude n’est pas reconnue : recopie-la dans les réglages.' : 'Le serveur Boussole a une clé Claude refusée (secret ANTHROPIC_KEY dans Cloudflare).') : c === 'credit' ? 'Plus de crédit sur ton compte Claude (platform.claude.com → Billing).' : c === 'busy' ? 'Claude est occupé, il réessaiera.' : c === 'offline' ? '' : 'Claude n’a pas pu classer cette fois.';
async function classify(full){
  if (!AI() || aiBusy) return;
  const list = all().filter(t => t.status !== 'done' && (full ? !['manual', 'pm'].includes(t.ai) : !t.ai)); if (!list.length) return;
  aiBusy = true; aiMsg = 'Claude classe tes tâches…'; render();
  const n = new Date(), {e} = dayBounds();
  const ev = allEvs().filter(x => +x.e > +n).slice(0, 12).map(x => `- ${new Date(x.s).toLocaleString('fr-FR', {weekday: 'short', hour: '2-digit', minute: '2-digit'})} → ${hm(x.e)} : ${x.title}`).join('\n') || '(aucun)';
  const prompt = `Tu aides une personne qui a du mal à percevoir le temps et à prioriser. Nous sommes le ${n.toLocaleString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'})}. Sa journée de travail finit à ${hm(e)}.
Rendez-vous à venir :
${ev}

Pour chaque tâche ci-dessous, décide à sa place :
- ctx : "pro" ou "perso"
- est : durée réaliste en minutes, parmi 5, 15, 30, 60, 90, 120 (sois plutôt généreux)
- imp : true si la tâche compte vraiment (conséquences si non faite, impact fort), sinon false
- urg : true si elle doit être faite aujourd'hui ou demain, ou bloque quelqu'un, sinon false
- court : le titre en 1 à 3 mots, simple, pour un grand écran (ex. « Sprint review », « Message à Anne »)
- fond : true si c'est un travail de fond qui demande un créneau dédié et concentré (préparer une présentation, un sujet de réunion, un rendu, réviser un examen), sinon false. Dans ce cas est vaut au moins 60, et si l'échéance est dans les 7 prochains jours, imp = true.
- tete : true si la tâche demande de la concentration (réfléchir, écrire, analyser, préparer, apprendre), false si elle est surtout mécanique ou courte (appel simple, message, rangement, démarche administrative simple).
- pres : true si c'est préparer une réunion ou une présentation (un seul créneau d'1 h suffit), sinon false.
- why : une phrase courte et bienveillante en français (max 90 caractères) qui dit pourquoi la faire maintenant ou plus tard
Tâches (JSON) :
${JSON.stringify(list.map(t => t.due ? {id: t.id, titre: t.title, echeance: new Date(t.due).toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'})} : {id: t.id, titre: t.title}))}

Réponds UNIQUEMENT par un tableau JSON : [{"id":"...","ctx":"pro","est":15,"imp":true,"urg":false,"fond":false,"pres":false,"tete":true,"court":"...","why":"..."}]`;
  try { const arr = await BS.askJson(settings.key, prompt);
    for (const r of arr) { const t = r && tasks[r.id]; if (!t || (t.ai === 'manual' && !full)) continue;
      const fd = !t.fixe && (!!r.fond || !!t.fond), est = Math.max(fd ? 60 : 0, EST.includes(Number(r.est)) ? Number(r.est) : (t.est || 15)), soon = fd && (!t.due || t.due < Date.now() + 8 * 864e5);
      tasks[t.id] = {...t, tete: typeof r.tete === 'boolean' ? r.tete : t.tete, fond: fd, ...(fd && r.pres ? {pres: true} : {}), ctx: r.ctx === 'perso' ? 'perso' : 'pro', est, dur: t.status === 'doing' ? t.dur : est, imp: !!r.imp || soon, urg: !!r.urg, why: String(r.why || '').slice(0, 140), short: String(r.court || '').slice(0, 40) || t.short, ai: 'claude'}; }
    saveTasks(); settings = {...settings, rankDay: today()}; LS.set('bs_settings', settings); backup(); aiMsg = ''; }
  catch (err) { aiMsg = errTxt(BS.claudeErr(err)); }
  aiBusy = false; render(); }
/* anniversaires : toujours une tâche message, sans attendre Claude */
/* Reprise après une coupure (vacances, ponts, jours off) : une tâche la veille pour se préparer. */
function repriseTasks(){ const N = Date.now(), have = new Set([...(settings.auto || []), ...all().map(t => t.src).filter(Boolean)]);
  for (let k = 1; k <= 4; k++) { const W = new Date(N + k * 864e5); W.setHours(12, 0, 0, 0); const md = weekMode(W); if (md !== 'travail' && md !== 'ecole') continue;
    let off = 0; for (let j = 1; j <= 20; j++) { if (weekMode(new Date(+W - j * 864e5)) === 'x') off++; else break; }
    if (off >= 3) { const key = 'reprise:' + W.toDateString(); if (have.has(key)) return; const eve = new Date(+W - 864e5); eve.setHours(19, 30, 0, 0); const lim = new Date(W); lim.setHours(7, 30, 0, 0);
      const jour = W.toLocaleDateString('fr-FR', {weekday: 'long'}), lieu = md === 'ecole' ? 'l’école' : 'le travail', ti = `Préparer ta reprise : ${lieu} ${jour} (sac, tenue, badge, agenda de la semaine)`, sl = placeAmont(+eve, 45, +lim);
      const id = newId(); tasks[id] = {id, title: ti, short: 'Préparer ta reprise', ctx: md === 'ecole' ? 'perso' : 'pro', est: 45, ...(sl ? {fixe: true, slots: [{n: 'Préparer ta reprise', ...sl}]} : {}), imp: true, urg: k === 1, tete: false, status: 'todo', created: N, acc: 0, src: key, ai: 'reprise', due: +lim};
      settings = {...settings, auto: [...have, key].slice(-300)}; LS.set('bs_settings', settings); saveTasks(); render(); }
    return; } }
function bdayTasks(){ if (!evs) return; const N = Date.now(), have = new Set([...(settings.auto || []), ...all().map(t => t.src).filter(Boolean)]); let add = 0;
  for (const x of evs.filter(x => +x.e > N && +x.s < N + 3 * 864e5 && /anniv|birthday|anniversaire/i.test(x.title || ''))) {
    const k = 'bday:' + x.id; if (have.has(k) || all().some(t => t.msg && t.src && t.src.startsWith('life:') && t.src.slice(5).startsWith(String(x.id)))) continue;
    const name = String(x.title).replace(/^\s*(joyeux\s+|bon\s+)?(anniv(ersaire)?|happy\s+birthday)\s*!?\s*(de\s+|d['’]\s*|du\s+|à\s+)?/i, '').replace(/[!.\s]+$/, '').trim();
    if (!name || name.length > 40) continue; const nm = name.replace(/(^|\s)\S/g, c => c.toUpperCase());
    const id = newId(); tasks[id] = {id, title: `Envoyer un message à ${nm} pour son anniversaire`, short: `Message à ${nm}`, ctx: 'perso', est: 5, imp: true, urg: sameDay(+x.s), tete: false, status: 'todo', created: N, acc: 0, src: k, ai: 'bday', due: +x.s,
      msg: `Joyeux anniversaire ${nm} ! Je te souhaite une magnifique journée, pleine de belles surprises. Je pense fort à toi.`}; have.add(k); add++; }
  if (add) { settings = {...settings, auto: [...have].filter(k => k.startsWith('bday:') || (settings.auto || []).includes(k)).slice(-300)}; LS.set('bs_settings', settings); saveTasks(); render(); } }
let lifeBusy = false;
// Place une action en amont à un moment libre : l'heure proposée si possible, sinon un soir libre avant le rendez-vous.
function placeAmont(want, min, lim){ const N = Date.now(), dur = min * MIN, from = Math.ceil((N + 20 * MIN) / (15 * MIN)) * 15 * MIN;
  const busy = [...allEvs().filter(x => !x.allDay && +x.e > N).map(x => [+x.s - 15 * MIN, +x.e + 15 * MIN]), ...slotTasks().flatMap(t => (t.slots || []).map(z => [z.s, z.e]))];
  const ok = s => { if (s < from || s + dur > lim) return false; const d = new Date(s), md = weekMode(d), h = d.getHours() + d.getMinutes() / 60, he = h + min / 60;
    if (h < 7.5 || he > 22) return false; if ((md === 'travail' || md === 'ecole') && h < 17.5 && he > 8.5) return false; return !busy.some(([a, b]) => s < b && s + dur > a); };
  if (want && ok(want)) return {s: want, e: want + dur};
  const w0 = want || lim - 864e5; for (const i of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) { const d = new Date(w0 + i * 864e5); for (const hh of [19.5, 18.5, 20.5, 10, 14]) { d.setHours(Math.floor(hh), hh % 1 ? 30 : 0, 0, 0); if (ok(+d)) return {s: +d, e: +d + dur}; } }
  for (let s = from; s + dur <= lim; s += 30 * MIN) if (ok(s)) return {s, e: s + dur};
  return null; }
async function lifeTasks(){
  try { bdayTasks(); } catch (e) {}
  try { repriseTasks(); } catch (e) {}
  if (!AI() || aiBusy || lifeBusy || !evs) return;
  const n = new Date(), evl = evs.filter(x => +x.e > +n && +x.s < +n + 8 * 864e5).slice(0, 40), key = 'f4|' + today() + '|' + evl.map(x => x.id).join(',');
  if (settings.lifeKey === key) return;
  const days = [...Array(7)].map((_, i) => { const d = new Date(+n + i * 864e5); return `${d.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'})} : ${ferie(d) ? 'jour férié (' + ferie(d) + '), elle ne travaille pas' : ({ecole: 'école', travail: 'travail', x: 'week-end'})[weekMode(d)]}`; }).join('\n');
  const open = all().filter(t => t.status !== 'done').map(t => { const e = t.src && t.src.startsWith('bday:') ? evl.find(x => x.id === t.src.slice(5)) : t.src && t.src.startsWith('life:') ? evl.find(x => x.id && t.src.slice(5).startsWith(String(x.id))) : null; return e ? {titre: t.title, pour_le_rendez_vous: e.id} : {titre: t.title}; });
  const prompt = `Tu aides une personne (${PRF.qui}) qui a du mal à anticiper. Nous sommes le ${n.toLocaleString('fr-FR')}.
Rythme des 7 prochains jours :
${days}
Rendez-vous à venir (JSON) : ${JSON.stringify(evl.map(x => ({id: x.id, titre: x.title, lieu: x.loc, journee_entiere: !!x.allDay, debut: new Date(x.s).toLocaleString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'})})))}
Tâches déjà dans sa liste : ${JSON.stringify(open)}

Elle sait ce qu'elle doit faire mais n'a AUCUNE notion du temps : elle oublie tout ce qu'un rendez-vous implique en amont, et combien de temps ça prend. Ton rôle : anticiper à sa place. Pense aussi aux conséquences de la DATE elle-même, pas seulement des rendez-vous : jours fériés et magasins fermés (faire les courses la veille), veille de reprise après des jours off, fin de mois (loyer, factures), changements d'heure, vacances scolaires, fêtes (cadeaux à prévoir). Si tu as un vrai doute sur une conséquence de date, ne l'invente pas. Pour chaque rendez-vous, demande-toi « qu'est-ce que ça implique AVANT, et quand faut-il s'y mettre pour que ce soit prêt à temps ? », puis propose UNIQUEMENT les actions concrètes vraiment utiles. Exemples : anniversaire (« Anniv X », « Happy birthday », etc.) → « Envoyer un message à Anne », à proposer DÈS MAINTENANT si l'anniversaire est aujourd'hui, demain ou après-demain (le message sera envoyé le jour J) ; anniversaire ou fête d'un proche → « Trouver un cadeau pour Anne » (3 à 5 jours avant) ; dîner ou fête où elle apporte quelque chose → « Acheter une bouteille / un dessert » (la veille) ; elle reçoit chez elle → « Faire les courses pour le dîner » (la veille), « Ranger l'appartement » (la veille ou le matin) ; soirée habillée, mariage, entretien → « Préparer et repasser ta tenue » (la veille au soir) ; voyage, week-end → « Réserver le billet » (au plus tôt), « Télécharger le billet », « Faire ta valise » (la veille au soir) ; médecin → « Retrouver ta carte Vitale et ton ordonnance » (la veille) ; démarche administrative → « Rassembler les papiers » (2 jours avant) ; rendu ou examen d'école → « Réviser / finir le rendu » ; TRAVAIL DE FOND : réunion où elle présente ou doit apporter un sujet, réunion produit, sprint review, atelier, point avec le manager, présentation, oral, rendu ou examen → « Préparer … » avec fond = true, propose-la DÈS MAINTENANT si l'événement est dans les 7 prochains jours (elle a besoin d'une semaine d'avance et d'un vrai créneau de travail), minutes = temps réaliste de préparation concentrée (60, 90 ou 120). Pas de tâche pour se doucher, s'habiller, prendre ses affaires ou partir le jour même : c'est géré à part. Rien d'inutile pour un simple café ou un verre. Pas de doublon : une tâche existe déjà seulement si elle est liée au MÊME rendez-vous (même id) et a le même but. Deux rendez-vous différents (par exemple deux anniversaires de deux personnes qui ont le même prénom) donnent deux tâches distinctes ; dans le titre, reprends la personne telle qu'elle est écrite dans le rendez-vous (ex. « grande Anna ») pour les distinguer. Maximum 8 tâches. Si rien n'est utile, renvoie [].
Pour chaque tâche : key = identifiant stable (id du rendez-vous + "-" + mot-clé), title = action courte (max 60 caractères, sans date chiffrée).
Si la tâche consiste à envoyer un message à quelqu’un, ajoute msg = un message court, chaleureux et naturel en français, tutoiement, prêt à envoyer (max 200 caractères), sinon msg = null.
Pour toute tâche liée à un rendez-vous, ev = id de ce rendez-vous, sinon null. Pour les tâches qui ne sont pas du travail de fond : fond = false ; minutes = durée réaliste et généreuse (5 à 120) ; quand = le moment où elle doit le faire, {"jour": nombre de jours à partir d'aujourd'hui (0 = aujourd'hui), "heure": "HH:MM"}, choisi dans son temps libre (jamais pendant le travail ou l'école, plutôt le soir vers 19 h ou le week-end, jamais après 21 h 30), assez tôt pour que ce soit prêt avant le rendez-vous ; pour un message d'anniversaire, quand = null.
Réponds UNIQUEMENT par un tableau JSON : [{"key":"...","title":"...","msg":null,"fond":false,"ev":null,"minutes":30,"quand":{"jour":1,"heure":"19:00"}}]`;
  lifeBusy = true;
  try { const arr = await BS.askJson(settings.key, prompt);
    const done = new Set([...(settings.auto || []), ...all().map(t => t.src).filter(Boolean)]); let add = 0;
    for (const x of arr.slice(0, 8)) { const evx = evl.find(e => e.id === (x && x.ev)) || null, k = 'life:' + (evx ? evx.id + '|' : '') + String(x && x.key || '').slice(0, 80), ti = String(x && x.title || '').trim().slice(0, 120); if (!ti || done.has(k)) continue;
      if (evx && /message|écri|souhait|whatsapp/i.test(ti) && all().some(t => t.src === 'bday:' + evx.id)) continue;
      const fd = !!x.fond, mn = [60, 90, 120].includes(Number(x.minutes)) ? Number(x.minutes) : 90;
      let sl = null, em = Math.max(5, Math.min(120, Math.round(+x.minutes || 15)));
      if (!fd && !x.msg && x.quand && typeof x.quand === 'object') { const q = x.quand, d = new Date(); d.setDate(d.getDate() + Math.max(0, Math.min(14, Math.round(+q.jour || 0)))); const [h, m] = String(q.heure || '19:00').split(':').map(Number); d.setHours(h >= 0 && h < 24 ? h : 19, m >= 0 && m < 60 ? m : 0, 0, 0);
        const lim = evx ? +evx.s - (((prepOf(evx) || {}).sortie ? 4 : 1) * 3600e3) : Date.now() + 8 * 864e5; sl = placeAmont(+d, em, lim); }
      const id = newId(); tasks[id] = {id, title: ti, ctx: fd ? 'pro' : 'perso', est: fd ? mn : sl ? em : 5, ...(sl ? {fixe: true, slots: [{n: ti, ...sl}]} : {}), imp: fd, urg: false, status: 'todo', created: Date.now(), acc: 0, src: k, ai: null, msg: x.msg ? String(x.msg).slice(0, 300) : null, ...(evx && !fd ? {due: +evx.s} : {}), ...(fd ? {fond: true, pres: true, due: evx ? +evx.s : Date.now() + 7 * 864e5} : {})}; done.add(k); add++; }
    saveTasks(); settings = {...settings, lifeKey: key, auto: [...done].slice(-300)}; LS.set('bs_settings', settings); backup(); render(); if (add) setTimeout(() => classify(false), 400); }
  catch (e) { const c = BS.claudeErr(e); if (c !== 'offline') { aiMsg = errTxt(c); render(); } }
  lifeBusy = false; }

/* ---------- À savoir : mails importants (Gmail, lecture seule) ---------- */
let mailBusy = false, mailState = settings.gmail ? 'ok' : 'off', mailWhy = '', mailErr = '';
async function loadMail(force){
  if (!settings.gmail || mailBusy || !AI() || !BS.readMail) return;
  mailBusy = true;
  try { const list = await BS.readMail(); mailState = 'ok';
    const key = 'v3|' + list.map(m => m.id).join(',');
    mailErr = ''; if (force || settings.mailKey !== key) await sortMail(list, key); }
  catch (e) { mailState = e && e.code === 'need' ? 'need' : e && e.code === 'offline' ? mailState : 'err';
    mailWhy = !e ? '' : e.code === 'api' ? 'l’API Gmail n’est pas activée dans ton projet Google Cloud' : e.code === 'scope' ? 'Google refuse la lecture (' + (e.msg || 'accès') + ')' : e.code === 'token' ? 'connexion Google impossible' + (e.msg ? ' (' + e.msg + ')' : '') : e.msg || ''; }
  mailBusy = false; render(); loadDep(); }
async function sortMail(list, key){
  const n = new Date();
  const prompt = `Tu aides une personne (${PRF.qui}) à ne garder de sa boîte mail que ce qu'elle doit vraiment savoir. Nous sommes le ${n.toLocaleString('fr-FR')}.
Mails des 3 derniers jours (JSON) : ${JSON.stringify(list.map(m => ({id: m.id, de: m.from, objet: m.subject, extrait: m.snippet})))}

Règles :
- Garde UNIQUEMENT les mails d'expéditeurs fiables (vraies organisations ou vraies personnes, pas d'adresse douteuse) qui demandent vraiment son attention :
  • tout ce qui touche son compte bancaire ou son argent : prélèvement, paiement, remboursement, facture à payer, échec de paiement, hausse de prix ;
  • abonnements : souscription, renouvellement, fin d'essai, résiliation (demandée ou confirmée) ;
  • une information importante qui la concerne directement : école ou formation, travail (${PRF.travail}), administration, impôts, CAF, santé, logement ;
  • une action attendue de sa part (répondre, envoyer, signer, payer, réserver).
- Dans le doute, ne garde pas : il vaut mieux ne rien afficher que du bruit.
- Ignore complètement : publicité, promotions, marketing, newsletters, spam, réseaux sociaux, notifications automatiques sans enjeu.
- Pour chaque mail gardé : info = une phrase courte et claire en français (max 90 caractères) qui dit ce qu'il faut savoir, sans date chiffrée du type « le 13/12 ».
- action = une action courte (max 60 caractères) SEULEMENT si elle a une vraie obligation à faire (payer, répondre à une vraie personne, envoyer un document, réserver, signer). Les confirmations, reçus, rappels sans démarche et les invitations facultatives (par exemple « réactivez votre abonnement » après une résiliation) n'ont PAS d'action : action = null.
- Maximum 6 éléments, les plus importants d'abord. Si rien n'est utile, renvoie [].
- cat = un seul mot en minuscules pour la source : école, travail, facture, abonnement, banque, santé, admin, logement, livraison, perso.
Réponds UNIQUEMENT par un tableau JSON : [{"id":"...","cat":"école","info":"...","action":null}]`;
  try { const arr = await BS.askJson(settings.key, prompt), ok = new Set(list.map(m => m.id));
    const old = new Map((settings.infos || []).map(x => [x.id, x])), infos = [], acts = new Set();
    const done = new Set([...(settings.auto || []), ...all().map(t => t.src).filter(Boolean)]);
    for (const x of (Array.isArray(arr) ? arr : []).slice(0, 6)) { const id = String(x && x.id || ''); if (!ok.has(id)) continue;
      const info = String(x.info || '').trim().slice(0, 140); if (!info) continue;
      infos.push({id, info, cat: String(x.cat || '').trim().toLowerCase().slice(0, 16), seen: !!(old.get(id) || {}).seen});
      const ti = String(x.action || '').trim().slice(0, 120); if (!ti) continue; acts.add('mail:' + id);
      if (done.has('mail:' + id)) continue;
      const tid = newId(); tasks[tid] = {id: tid, title: ti, ctx: 'perso', est: 15, imp: false, urg: false, status: 'todo', created: Date.now(), acc: 0, src: 'mail:' + id, ai: null}; done.add('mail:' + id); }
    // Une tâche venue d'un mail qui n'a plus d'action (et pas encore commencée) disparaît.
    for (const t of all()) if (t.src && t.src.startsWith('mail:') && ok.has(t.src.slice(5)) && !acts.has(t.src) && t.status === 'todo' && !t.acc && t.ai !== 'manual') delete tasks[t.id];
    saveTasks(); settings = {...settings, infos, mailKey: key, auto: [...done].slice(-300)}; LS.set('bs_settings', settings); backup();
    setTimeout(() => classify(false), 400); }
  catch (e) { const c = BS.claudeErr(e); mailErr = c === 'offline' ? 'Pas de connexion : je réessaie plus tard.' : c === 'busy' ? 'Claude est occupé : je réessaie dans 30 minutes.' : c === 'credit' ? 'Plus de crédit sur le compte Claude du serveur.' : c === 'auth' || c === 'apptoken' ? errTxt(c) : 'Claude n’a pas pu trier tes mails cette fois.'; } }
async function gmailConnect(){
  const r = await BS.gmailToken(true);
  if (r && r.token) { settings = {...settings, gmail: true}; mailState = 'ok'; mailWhy = ''; saveSettings(); loadMail(true); }
  else if (r && r.error === 'web') alertLine('La lecture des mails marche seulement dans l’app installée.');
  else if (r && r.error !== 'cancel') alertLine('Google a refusé la connexion à Gmail.'); }
/* ---------- dépenses du jour, lues dans les reçus par mail ---------- */
let depBusy = false;
async function loadDep(){
  if (!settings.gmail || depBusy || !AI() || !BS.readReceipts) return;
  depBusy = true;
  try { if (settings.depV !== 2) { settings = {...settings, depV: 2, dep: {...(settings.dep || {items: []}), no: []}}; saveSettings(); }
    const list = await BS.readReceipts(), D = settings.dep || {items: []}, known = new Set([...(D.items || []).map(x => x.id), ...(D.no || [])]), nw = list.filter(m => !known.has(m.id));
    if (nw.length) {
      const prompt = `Voici des mails reçus ces 2 derniers jours (JSON). Repère UNIQUEMENT les vraies dépenses déjà payées par la personne : reçu de magasin ou de restaurant, confirmation de paiement, commande payée, ticket, facture réglée, prélèvement effectué, abonnement débité.
Une confirmation de commande Amazon (objet « Commandé : … », « Votre commande Amazon… », « Confirmation de commande ») COMPTE comme une dépense, même si le paiement est débité à l’expédition : prends le total de la commande TTC. Ne compte pas les mails Amazon d’expédition, de livraison, de retour ou de remboursement d’une commande déjà comptée.
Ignore : publicités, promotions, paniers abandonnés, devis, facture à payer plus tard, rappels, remboursements, newsletters, expéditions sans montant, et tout mail sans montant clair.
Mails : ${JSON.stringify(nw.map(m => ({id: m.id, de: m.from, objet: m.subject, recu_le: new Date(m.at).toLocaleString('fr-FR'), texte: m.text})))}
Pour chaque vraie dépense : id, marchand (nom court, ex. « Monoprix »), montant (nombre en euros, total payé TTC), quoi (2 à 4 mots, ex. « courses », « billet de train »).
Réponds UNIQUEMENT par un tableau JSON : [{"id":"...","marchand":"Monoprix","montant":23.4,"quoi":"courses"}]. Tableau vide si aucune.`;
      const arr = await BS.askJson(settings.key, prompt), ok = new Set(), items = [...(D.items || [])];
      for (const y of Array.isArray(arr) ? arr : []) { const m = nw.find(x => x.id === y.id), a = Math.round(+y.montant * 100) / 100; if (!m || !(a > 0) || a > 20000) continue; ok.add(m.id);
        items.push({id: m.id, m: String(y.marchand || '').slice(0, 30) || 'Achat', q: String(y.quoi || '').slice(0, 30), a, at: m.at}); }
      const cut = Date.now() - 35 * 864e5;
      settings = {...settings, dep: {items: items.filter(x => x.at > cut), no: [...(D.no || []), ...nw.filter(m => !ok.has(m.id)).map(m => m.id)].slice(-300)}}; LS.set('bs_settings', settings); backup(); render(); } }
  catch (e) { }
  depBusy = false; }
const eur = a => a.toLocaleString('fr-FR', {style: 'currency', currency: 'EUR'});
function depHtml(){ const L = ((settings.dep || {}).items || []).filter(x => sameDay(x.at)).sort((p, q) => p.at - q.at); if (!L.length) return '';
  const tot = L.reduce((s, x) => s + x.a, 0), mon = new Date(); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - (mon.getDay() + 6) % 7);
  const wk = ((settings.dep || {}).items || []).filter(x => x.at >= +mon).reduce((s, x) => s + x.a, 0);
  return `<section class="card dep2"><h2><span class="tag"></span>Dépenses du jour</h2><p class="dtot">${eur(tot)}</p>${L.map(x => `<div class="drow2"><span>${esc(x.m)}${x.q ? `<small>${esc(x.q)}</small>` : ''}</span><b>${eur(x.a)}</b></div>`).join('')}<p class="dwk">Depuis lundi : ${eur(wk)}</p></section>`; }
function infoHtml(){
  if (mailState === 'need') return `<section class="card info"><h2><span class="tag"></span>À savoir</h2><p class="mut" style="margin:0 0 10px">Google demande de confirmer l’accès à tes mails.</p><button class="btn ghost" data-act="gmail">Confirmer</button></section>`;
  const l = (settings.infos || []).filter(x => !x.seen);
  if (!l.length) return '';
  return `<section class="card info"><h2><span class="tag"></span>À savoir</h2>${l.map(x => `<div class="irow"><div>${x.cat ? `<em>${esc(x.cat)}</em>` : ''}${esc(x.info)}</div><button class="vu" data-act="infovu" data-i="${esc(x.id)}">Vu</button></div>`).join('')}</section>`; }
setInterval(() => { if (!document.hidden) loadMail(); }, 30 * 60e3);

/* ---------- Tâches Google (créées dans Google Agenda > Tâche) ---------- */
let gtBusy = false, gtState = settings.gtasks ? 'ok' : 'off', gtWhy = '', gtN = null, gtAt = 0;
async function loadGTasks(){
  if (!settings.gtasks || gtBusy || !BS.readTasks) return;
  gtBusy = true;
  try { const list = await BS.readTasks(); gtState = 'ok'; gtWhy = ''; gtN = list.length; gtAt = Date.now();
    const ids = new Set(list.map(x => 'gtask:' + x.id)), have = new Map(all().filter(t => t.src && t.src.startsWith('gtask:')).map(t => [t.src, t])); let add = 0, ch = false;
    for (const x of list) { const k = 'gtask:' + x.id, t = have.get(k), due = x.due ? Date.parse(x.due) : null;
      if (!t) { const id = newId(); tasks[id] = {id, title: x.title, ctx: 'pro', est: 30, imp: false, urg: false, status: 'todo', created: Date.now(), acc: 0, src: k, due, ai: null}; add++; ch = true; }
      else if (t.title !== x.title || t.due !== due) { tasks[t.id] = {...t, title: x.title, due, ...(t.ai === 'manual' ? {} : {ai: null})}; ch = true; } }
    // Cochée ou supprimée dans Google : elle disparaît ici aussi (si pas commencée).
    for (const [k, t] of have) if (!ids.has(k) && t.status === 'todo' && !t.acc) { delete tasks[t.id]; ch = true; }
    if (ch) { saveTasks(); setTimeout(() => classify(false), 400); } }
  catch (e) { gtState = e && e.code === 'need' ? 'need' : e && e.code === 'offline' ? gtState : 'err';
    gtWhy = !e ? '' : e.code === 'api' ? 'l’API Google Tasks n’est pas activée dans ton projet Google Cloud' : e.code === 'need' ? 'accès à confirmer' : e.msg || 'lecture impossible'; }
  gtBusy = false; render(); }
async function gtConnect(){
  const r = await BS.tasksToken(true);
  if (r && r.token) { settings = {...settings, gtasks: true}; gtState = 'ok'; saveSettings(); loadGTasks(); }
  else if (r && r.error === 'web') alertLine('Les tâches Google se lisent seulement dans l’app installée.');
  else if (r && r.error !== 'cancel') alertLine('Google a refusé l’accès à tes tâches.'); }
setInterval(() => { if (!document.hidden) loadGTasks(); }, 15 * 60e3);

let prepBusy = false;
async function prepAsk(){
  if (!AI() || prepBusy || !evs) return;
  const n = new Date(), evl = evs.filter(x => !x.allDay && +x.s > +n && +x.s < +n + 7 * 864e5).slice(0, 20), key = 'a3|' + evl.map(x => x.id + '@' + (+new Date(x.s))).join(',');
  if (settings.prepKey === key) return;
  if (!evl.length) { settings = {...settings, prep: {}, prepKey: key}; LS.set('bs_settings', settings); return; }
  const prompt = `Tu aides une personne qui vit à ${PRF.ville}, a du mal à sentir le temps qui passe et arrive souvent en retard. Nous sommes le ${n.toLocaleString('fr-FR')}. Elle alterne des semaines d'école (${PRF.ecole}) et des semaines de travail au bureau (${PRF.bureau}).
Rendez-vous des 7 prochains jours (JSON) : ${JSON.stringify(evl.map(x => ({id: x.id, titre: x.title, lieu: x.loc || null, debut: new Date(x.s).toLocaleString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'}), jour: ({ecole: 'école', travail: 'travail', x: 'week-end'})[weekMode(new Date(x.s))]})))}

Pour chaque rendez-vous, décide :
- sortie : true si elle doit se préparer et sortir pour y aller ; false pour une visio, un appel, une réunion au bureau ou à l'école un jour où elle y est déjà, ou un simple rappel.
- trajet : minutes porte à porte en transports parisiens depuis chez elle, en comptant large (ajoute 10 min de marge). Sans lieu, estime d'après le titre (30 par défaut).
- social : true si elle y voit des amis, de la famille, un rendez-vous amoureux ou une fête (dîner, soirée, anniversaire, brunch, déjeuner entre amis, famille…). Ces sorties demandent qu'elle soit au top : la préparation dure AU MOINS 2 heures, sans compter le trajet.
- etapes : les étapes avant de partir, dans l'ordre, avec une durée réaliste et généreuse en minutes (m). Le matin, par défaut : « La douche » 15, « Les cheveux » 15, « T'habiller » 10, « Prendre tes affaires » 5. Plus tard dans la journée : « Te changer » 10, « Prendre tes affaires » 5. Adapte au rendez-vous (sport : « Préparer ton sac »). Si social est true, au moins 120 minutes au total, par exemple « Choisir ta tenue » 15, « La douche » 30, « Les cheveux » 30, « Le maquillage » 25, « T'habiller » 15, « Prendre tes affaires » 5. La dernière étape est toujours « Prendre tes affaires » (5). Noms courts, tutoiement.
- affaires : 2 à 5 objets courts avec une majuscule : toujours « Clés » et « Téléphone », plus ce que le rendez-vous demande (médecin : « Carte Vitale », « Ordonnance » ; école : « Ordinateur », « Chargeur » ; sport : « Affaires de sport » ; train ou avion : « Billet », « Pièce d'identité »). Rien d'inventé pour un brunch, un restaurant ou un café.
- veille : UNIQUEMENT si un objet inhabituel est nécessaire, une phrase pour la veille au soir qui lui dit de le poser à côté de ses clés, par exemple « Pour demain : pose ta carte Vitale et ton ordonnance à côté de tes clés. » Sinon null. Jamais de date ni d'heure.
- avant : ce qu'elle doit faire AVANT, POUR ce rendez-vous, en quelques mots, verbe à l'infinitif, tutoiement implicite (Boussole n'affiche jamais le rendez-vous lui-même, seulement ce qui y mène). Si sortie est true : le nom de toute la préparation, par exemple « Te préparer pour le dîner » ou « Te préparer pour le médecin ». Si sortie est false : une seule action courte et utile juste avant (réunion : « Relire tes notes pour le point hebdo » ; appel : « Préparer tes questions » ; visio : « Ouvrir le lien et brancher tes écouteurs »), ou null s'il n'y a vraiment rien à préparer. Ne propose pas de préparer une présentation, un rendu ou un examen : c'est géré ailleurs.
- am : si sortie est false et avant n'est pas null, combien de minutes avant le début il faut s'y mettre (5 à 60).
Si sortie est false : etapes [], affaires [], veille null.
Réponds UNIQUEMENT par un tableau JSON : [{"id":"...","sortie":true,"social":false,"trajet":30,"etapes":[{"n":"La douche","m":15}],"affaires":["Clés","Téléphone"],"veille":null,"avant":"Te préparer pour le dîner","am":null}]`;
  prepBusy = true;
  try { const arr = await BS.askJson(settings.key, prompt), prep = {};
    for (const y of Array.isArray(arr) ? arr : []) { if (!y || !evl.some(x => x.id === y.id)) continue;
      const et = (Array.isArray(y.etapes) ? y.etapes : []).map(e => ({n: String(e && e.n || '').trim().slice(0, 40), m: Math.max(3, Math.min(60, Math.round(+(e && e.m) || 10)))})).filter(e => e.n).slice(0, 6);
      prep[y.id] = {sortie: !!y.sortie, social: !!y.social, trajet: Math.max(0, Math.min(180, Math.round(+y.trajet || 0))), etapes: et, affaires: (Array.isArray(y.affaires) ? y.affaires : []).map(a => String(a).trim().slice(0, 30)).filter(Boolean).slice(0, 6), veille: y.veille ? String(y.veille).slice(0, 160) : null, avant: y.avant ? String(y.avant).trim().replace(/[.]$/, '').slice(0, 60) : null, am: Math.round(+y.am || 0) || null}; }
    settings = {...settings, prep, prepKey: key}; LS.set('bs_settings', settings); backup(); render(); }
  catch (e) { const c = BS.claudeErr(e); if (c !== 'offline') { aiMsg = errTxt(c); render(); } }
  prepBusy = false; }

/* ---------- tâches de progression PM, jours en entreprise ---------- */
const PM = (window.PERSO && PERSO.pm) || [];
function isoWeek(d){ const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const n = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - n); const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return Math.ceil(((t - y) / 864e5 + 1) / 7); }
// Dec 22 : elle a demandé de retirer les tâches de progression PM (trop nombreuses). On n'en crée plus et on retire celles qui restent à faire.
function pmTasks(){ let ch = false; for (const t of all()) if (t.ai === 'pm' && t.status !== 'done') { delete tasks[t.id]; ch = true; } if (ch) { saveTasks(); render(); } }
function pmTasksOld(){ const n = new Date(); if (weekMode(n) !== 'travail') return;
  const wd = ((n.getDay() + 6) % 7) + 1, wk = wkKey(n), iw = isoWeek(n), mo = n.getFullYear() + '-' + (n.getMonth() + 1);
  const done = new Set([...(settings.auto || []), ...all().map(t => t.src).filter(Boolean)]); let add = 0;
  for (const p of PM) { if (wd < p.d) continue; if (p.f === '2w' && iw % 2) continue;
    const k = 'pm:' + p.id + ':' + (p.f === 'm' ? mo : wk); if (done.has(k)) continue;
    const id = newId(); tasks[id] = {id, title: p.t, ctx: 'pro', est: p.e, imp: !!p.imp, urg: wd >= p.d + 1, status: 'todo', created: Date.now(), acc: 0, src: k, ai: 'pm', why: 'Ta progression de PM, pendant ta semaine en entreprise.'}; done.add(k); add++; }
  if (add) { saveTasks(); settings = {...settings, auto: [...done].slice(-300)}; LS.set('bs_settings', settings); backup(); render(); } }


/* ---------- mode écoute : face cachée = halo, soulevé = notes sombres ---------- */
const EC_PH = {r: ['Je peux rebondir ? J’aimerais ajouter un point sur {x}.', 'Juste avant qu’on passe à la suite : sur {x}, j’ai une idée.', 'Si je peux me permettre, sur {x}…', 'Je reviens sur {x} : j’ai quelque chose à ajouter.'],
  f: ['Ça me fait penser à {x}…', 'Attends, en parlant de ça : {x} !', 'Oh, et {x}, je vous ai raconté ?', 'Au fait, {x}…']};
const EC_PH0 = {r: ['Je peux rebondir ?', 'Juste avant qu’on passe à la suite, j’ai une idée.', 'Si je peux me permettre…', 'Je reviens sur ce qui a été dit : j’ai quelque chose à ajouter.'], f: ['Ça me fait penser à un truc…', 'Attends, en parlant de ça…', 'Oh, je vous ai raconté ?', 'Au fait…']};
const ecbHtml = () => (!BS.native || (sig && sig.v >= 5)) ? `<button class="muteb ecb" data-act="ecoute" aria-label="Mode écoute"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M7 10a5 5 0 0 1 10 0c0 3-3 4-3 6.5a2.5 2.5 0 0 1-5 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M10 10a2 2 0 0 1 4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>` : '';
let ec = null;
function ecCtx(){ const N = Date.now(), x = allEvs().filter(e => !e.allDay && !e.rid && +e.s <= N + 30 * MIN && +e.e > N).sort((a, b) => a.s - b.s)[0];
  const p = x && prepOf(x); return {title: x ? x.title : 'Notes', ctx: p && p.social ? 'f' : (x && SOCIAL_RE.test(x.title || '') && !(p && p.social === false) ? 'f' : 'r')}; }
function ecPhrase(){ const w = ec.words.filter(z => !z.done).map(z => z.t).filter(Boolean), L = w.length ? EC_PH[ec.ctx] : EC_PH0[ec.ctx], i = (settings.ecPi || 0) % 4;
  return L[i].replace('{x}', w[w.length - 1] || ''); }
async function ecOpen(){ if (ec) return; const c = ecCtx();
  ec = {...c, words: [], armed: false, go: false, down: false, lvl: 0, floor: .02, quiet: 0, last: performance.now(), raf: 0, mic: null, an: null, buf: null, phrase: ''};
  document.body.insertAdjacentHTML('beforeend', `<div class="ec" id="ec"><div class="ecg"></div><div class="ecn"><div class="ech"><h4></h4><button class="ecok" data-ec="ok">OK</button></div><div class="ecm"></div><div class="ecl"></div><input class="eci" placeholder="- " enterkeyhint="done" autocomplete="off" autocapitalize="off" spellcheck="false"><div class="ecp"></div></div></div>`);
  const E = $('#ec'); E.querySelector('h4').textContent = ec.title; ecDraw();
  E.addEventListener('click', e => { if (e.target.closest('[data-ec="ok"]')) ecClose(); else if (!ec.down) E.querySelector('.eci').focus(); });
  const inp = E.querySelector('.eci'); const keep = () => { const t = inp.value.trim().slice(0, 40); if (t) { ec.words.push({t}); ec.armed = true; inp.value = ''; ecDraw(); } };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); keep(); } }); inp.addEventListener('blur', keep);
  window.addEventListener('devicemotion', ecMotion); window.addEventListener('bsvolume', ecVol);
  BS.ecouteOn && BS.ecouteOn(true);
  try { ec.mic = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}}); const ac = new AudioContext(); ec.ac = ac; ec.an = ac.createAnalyser(); ec.an.fftSize = 1024; ec.buf = new Float32Array(ec.an.fftSize); ac.createMediaStreamSource(ec.mic).connect(ec.an); if (ac.state === 'suspended') { ac.resume().catch(() => {}); E.addEventListener('pointerdown', () => ac.resume().catch(() => {}), {once: true}); } }
  catch (e) { ec.noMic = true; ecDraw(); }
  ec.raf = requestAnimationFrame(ecLoop); setTimeout(() => ec && !ec.down && inp.focus(), 300); }
function ecClose(){ if (!ec) return; cancelAnimationFrame(ec.raf); try { ec.mic && ec.mic.getTracks().forEach(t => t.stop()); ec.ac && ec.ac.close(); } catch (e) {}
  window.removeEventListener('devicemotion', ecMotion); window.removeEventListener('bsvolume', ecVol); BS.ecouteOn && BS.ecouteOn(false); const E = $('#ec'); if (E) E.remove(); ec = null; }
function ecVol(){ if (!ec) return; if (!ec.armed) { ec.armed = true; ec.words.push({t: ''}); } BS.buzz && BS.buzz([40]); ecDraw(); }
function ecMotion(e){ if (!ec) return; const g = e.accelerationIncludingGravity; if (!g || g.z == null) return; const z = g.z;
  const down = ec.down ? z < -3 : z < -7.5; if (down === ec.down) return; ec.down = down;
  if (down) { const inp = $('#ec .eci'); if (inp) inp.blur(); BS.bright && BS.bright(1); if (ec.go && ec.seen) { ec.words.forEach(w => w.done = true); ec.armed = false; ec.go = false; ec.seen = false; } }
  else { BS.bright && BS.bright(-1); if (ec.go) ec.seen = true; setTimeout(() => ec && !ec.down && !ec.go && $('#ec .eci') && $('#ec .eci').focus(), 250); }
  ecDraw(); }
function ecLoop(now){ if (!ec) return; const dt = Math.min(.2, (now - ec.last) / 1000); ec.last = now;
  if (ec.an) { ec.an.getFloatTimeDomainData(ec.buf); let q = 0; for (const v of ec.buf) q += v * v; const l = Math.sqrt(q / ec.buf.length);
    ec.floor = l < ec.floor ? ec.floor * .9 + l * .1 : ec.floor + (l - ec.floor) * .002; ec.lvl = l; const talk = l > ec.floor * 2.2 + .004;
    if (talk) ec.quiet = 0; else ec.quiet += dt;
    if (ec.armed && !ec.go && ec.quiet >= 1.5) { ec.go = true; ec.seen = !ec.down; ec.phrase = ecPhrase(); settings = {...settings, ecPi: (settings.ecPi || 0) + 1}; LS.set('bs_settings', settings); BS.buzz && BS.buzz([120, 90, 120]); ecDraw(); } }
  ec.raf = requestAnimationFrame(ecLoop); }
function ecDraw(){ const E = $('#ec'); if (!E || !ec) return; E.classList.toggle('down', ec.down); E.classList.toggle('go', ec.go);
  E.querySelector('.ecm').textContent = new Date().toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric'}) + ' · ' + hm(Date.now()) + (ec.noMic ? ' · micro non autorisé' : '');
  E.querySelector('.ecl').innerHTML = ec.words.filter(w => w.t).map(w => `<div class="${w.done ? 'dn' : ''}">- ${esc(w.t)}</div>`).join('');
  E.querySelector('.ecp').innerHTML = ec.go ? `→ ${esc(ec.phrase)}` : ''; }
function ecPending(){ if (BS.pendingOpen) BS.pendingOpen().then(o => { if (o === 'ecoute') ecOpen(); }); }
window.addEventListener('bsopen', ecPending); setTimeout(ecPending, 900); document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(ecPending, 400); });

/* ---------- démarrage ---------- */
async function boot_notifs(){ try { notif = await BS.initNotifs(); if (notif.why === 'web') notif.ok = null; } catch (e) { notif = {ok: null}; } render(); }
/* ---------- liste de courses : « Partager › Boussole » depuis n'importe quelle app (24/12) ---------- */
const clNorm = x => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
function clAdd(names){ const L = [...(settings.cl || [])], have = new Set(L.map(x => clNorm(x.n))); let k = 0;
  for (let o of names) { const ob = o && typeof o === 'object' ? o : null; let n = ob ? ob.n : o; n = String(n || '').replace(/^[\s•\-*\d.)]+/, '').replace(/[.;,:!]+$/, '').trim(); if (!n || n.length > 60) continue; if (have.has(clNorm(n))) { const e = L.findIndex(x => clNorm(x.n) === clNorm(n)); if (ob && ob.lu && e >= 0 && !L[e].lu && ob.kcal != null && ob.prot != null) { L[e] = {...L[e], w: String(ob.ou || L[e].w || 'Supermarché'), kcal: Math.round(+ob.kcal), prot: Math.round(+ob.prot * 10) / 10, lu: 1}; k++; } continue; } have.add(clNorm(n)); const it = {id: 'c' + Date.now().toString(36) + (k++), n: n.charAt(0).toUpperCase() + n.slice(1), at: Date.now()}; if (ob && ob.kcal != null && ob.prot != null) Object.assign(it, {w: String(ob.ou || 'Supermarché'), kcal: Math.round(+ob.kcal), prot: Math.round(+ob.prot * 10) / 10, lu: 1}); L.push(it); }
  if (k) { settings = {...settings, cl: L}; saveSettings(); render(); clEnrich(); } }
let clBusy = false;
async function clEnrich(){ const todo = (settings.cl || []).filter(x => !x.w && !x.tried); if (!todo.length || clBusy || !AI()) return; clBusy = true;
  try { const arr = await BS.askJson(settings.key, `Pour chaque aliment de sa liste de courses (en France), donne : ou = où l'acheter, UNE valeur parmi "Supermarché", "Magasin bio ou vrac", "Marché", "Boulangerie", "Pharmacie" (le plus simple et courant ; supermarché par défaut) ; kcal = calories moyennes pour 100 g (produit tel qu'on l'achète, nombre entier) ; prot = protéines en g pour 100 g (une décimale au plus).
Réponds UNIQUEMENT par un tableau JSON : [{"id":"...","ou":"Supermarché","kcal":63,"prot":11}].

${todo.map(x => `${x.id} : ${x.n}`).join('\n')}`), by = {}; (arr || []).forEach(a => { if (a && a.id) by[a.id] = a; });
    settings = {...settings, cl: (settings.cl || []).map(x => { const a = by[x.id]; return a ? {...x, w: String(a.ou || 'Supermarché'), kcal: Math.round(+a.kcal) || null, prot: a.prot != null ? Math.round(+a.prot * 10) / 10 : null} : todo.some(t => t.id === x.id) ? {...x, tried: 1} : x; })}; saveSettings(); render(); } catch (e) {}
  clBusy = false; }
function clCardHtml(){ const L = settings.cl || []; if (!L.length) return BS.native ? '<section class="card clc"><h2>Ta liste de courses</h2><button class="plb" data-act="platsshow">Tes plats</button><p class="clnote" style="font-size:13.5px;opacity:.7">' + (sig && sig.v < 9 ? 'Pour ajouter des aliments depuis d’autres apps, installe la version 5.7 de Boussole.' : 'Vide pour l’instant. Pour ajouter un aliment : sélectionne-le dans Claude ou sur une page web, touche Partager, puis Liste de courses.') + '</p></section>' : ''; const G = {}, ord = ['Supermarché', 'Magasin bio ou vrac', 'Marché', 'Boulangerie', 'Pharmacie'];
  L.forEach(x => (G[x.w || 'Supermarché'] = G[x.w || 'Supermarché'] || []).push(x)); const keys = Object.keys(G).sort((a, b) => (ord.indexOf(a) + 9) % 99 - (ord.indexOf(b) + 9) % 99);
  const f = v => String(v).replace('.', ',');
  return `<section class="card clc"><h2>Ta liste de courses</h2><button class="plb" data-act="platsshow">Tes plats</button>${L.some(x => x.kcal) ? '<div class="clu">pour 100 g</div>' : ''}${keys.map(k => `<div class="shop"><h4><span></span>${esc(k)}</h4>${G[k].map(x => `<div class="it${x.done ? ' done' : ''}" data-act="cltick" data-id="${x.id}" role="button"><i class="c"></i><span class="n">${esc(x.n)}</span>${x.prot != null || x.kcal ? `<span class="v">${x.prot != null ? `<b>${x.lu ? '' : '≈ '}${f(x.prot)} g</b> protéines` : ''}${x.kcal ? `<br>${x.lu ? '' : '≈ '}${x.kcal} kcal` : ''}</span>` : ''}<span class="clq${(x.q || 1) > 1 ? ' on' : ''}"><button data-act="clqm" data-id="${x.id}" aria-label="Un de moins">−</button><b>${x.q || 1}</b><button data-act="clqp" data-id="${x.id}" aria-label="Un de plus">+</button></span><button class="cldel" data-act="clok" data-id="${x.id}" aria-label="Supprimer">×</button></div>`).join('')}</div>`).join('')}${L.some(x => x.kcal) ? (L.some(x => x.kcal && !x.lu) ? '<p class="clnote">≈ : valeur moyenne, aucune valeur n’était écrite sur la page.</p>' : '') : ''}</section>`; }
async function loadShared(){ if (!BS.takeShared) return; const Q = await BS.takeShared(); if (!Q || !Q.length) return;
  for (const q of Q) { let t = String(q.t || '').trim(); if (!t) continue;
    const um = t.match(/https?:\/\/\S+/), isUrl = um && t.replace(um[0], '').trim().length < 80;
    if (isUrl && BS.native && AI()) { try { const r = await fetch(um[0]), h = await r.text(), d = new DOMParser().parseFromString(h, 'text/html'), base = new URL(um[0]);
      const srcs = [], seen = new Set(), push = u => { if (!u) return; u = u.trim().split(/\s+/)[0]; if (!u || /^data:|\.svg|logo|icon|sprite|pixel|avatar|banner/i.test(u)) return; try { u = new URL(u, base).href; } catch (e) { return; } if (!seen.has(u)) { seen.add(u); srcs.push(u); } };
      const IM = [...d.querySelectorAll('img')], at = e => (e.alt || '') + ' ' + (e.getAttribute('src') || '') + ' ' + (e.getAttribute('data-src') || '');
      IM.filter(e => /nutri|valeur|tableau|etiquette|étiquette|label|composition|ingr|back|dos|verso/i.test(at(e))).forEach(e => push(e.getAttribute('data-src') || e.getAttribute('src')));
      d.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]').forEach(m => push(m.getAttribute('content')));
      IM.forEach(e => { const ss = e.getAttribute('srcset') || e.getAttribute('data-srcset'); push(ss ? ss.split(',').pop() : (e.getAttribute('data-src') || e.getAttribute('src'))); });
      let img = null; const pics = [];
      for (const u of srcs.slice(0, 10)) { if (pics.length >= 4) break; try { const ir = await fetch(u), mime = (ir.headers.get('content-type') || '').split(';')[0]; if (!/^image\/(jpeg|png|webp|gif)$/.test(mime)) continue; const bl = await ir.blob(); if (bl.size < 15000 || bl.size > 6e6) continue;
        const im = await new Promise((ok, ko) => { const x = new Image(); x.onload = () => ok(x); x.onerror = ko; x.src = URL.createObjectURL(bl); }); if (im.naturalWidth < 300 || im.naturalHeight < 300) continue; pics.push(im); } catch (e) {} }
      if (pics.length) { const W = pics.length === 1 ? 1400 : 1600, cols = pics.length === 1 ? 1 : 2, rows = Math.ceil(pics.length / cols), cw = W / cols, ch = cw * 1.25, c = document.createElement('canvas'); c.width = W; c.height = ch * rows; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        pics.forEach((im, q) => { const sc = Math.min(cw / im.naturalWidth, ch / im.naturalHeight), w = im.naturalWidth * sc, hh = im.naturalHeight * sc; g.drawImage(im, (q % cols) * cw + (cw - w) / 2, Math.floor(q / cols) * ch + (ch - hh) / 2, w, hh); });
        img = {mime: 'image/jpeg', data: c.toDataURL('image/jpeg', .88).split(',')[1]}; }
      d.querySelectorAll('script,style,nav,header,footer,aside,noscript,svg,form').forEach(e => e.remove()); d.querySelectorAll('td,th').forEach(c => c.append(' | ')); d.querySelectorAll('tr,p,li,div,h1,h2,h3,h4,br,dt,dd').forEach(c => c.append('\n'));
      const main = d.querySelector('article,main,[role=main]') || d.body, txt = ((d.title || '') + '\n' + (main ? main.textContent : '')).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, 12000);
      const arr = await BS.askJson(settings.key, `Elle a partagé cette page web pour sa liste de courses${img ? ' (les images du produit sont jointes, réunies en une seule : regarde-les toutes, l’une d’elles montre souvent l’arrière de l’emballage avec le tableau des valeurs nutritionnelles)' : ''}. Garde seulement les aliments ou produits à acheter que la page présente ou recommande (8 au maximum ; si c'est la page d'un produit, ce seul produit).
Pour chacun : n = nom court comme sur une liste de courses ; ou = "Supermarché", "Magasin bio ou vrac", "Marché", "Boulangerie" ou "Pharmacie" ; kcal et prot = valeurs POUR 100 g.
TRÈS IMPORTANT : si la page ou l'image donne les valeurs nutritionnelles, recopie EXACTEMENT les chiffres écrits (énergie en kcal, pas en kJ ; protéines en g pour 100 g), sans arrondir ni estimer, et mets lu = true. Seulement si aucune valeur n'est écrite, donne une moyenne courante et mets lu = false.
Réponds UNIQUEMENT par un tableau JSON : [{"n":"...","ou":"Supermarché","kcal":0,"prot":0,"lu":true}]. Tableau vide si rien.

Page :
${txt}`, img || undefined);
      if (Array.isArray(arr) && arr.length) { clAdd(arr.map(a => ({...a, n: a.n}))); continue; } } catch (e) {} }
    const lines = t.split(/\n+/).map(x => x.trim()).filter(Boolean);
    if (t.length <= 40 && lines.length === 1) { clAdd([t]); continue; }
    if (AI() && t.length > 120) { try { const R = await BS.askJson(settings.key, `Voici un texte qu'elle a partagé (page web ou conversation avec Claude). Est-ce la recette d'UN plat précis (ingrédients + préparation) ? Si oui, renvoie [{"plat":{"n":"nom court du plat","prot":protéines en g pour la portion (entier),"kcal":kcal pour la portion (entier),"ing":["1 boîte de thon", ...],"st":["étape courte", ...]}}] (8 étapes max, phrases courtes, tutoiement). Sinon renvoie []. Réponds UNIQUEMENT par ce tableau JSON.

Texte :
${t.slice(0, 8000)}`); const R0 = Array.isArray(R) ? R[0] : R; if (R0 && R0.plat && R0.plat.n) { platAdd(R0.plat); continue; } } catch (e) {} }
    if (AI()) { try { const arr = await BS.askJson(settings.key, `Voici un texte qu'elle a partagé depuis une page web ou une conversation sur la nutrition. Extrais UNIQUEMENT les aliments ou produits à acheter en magasin (pas les plats complets si ce sont des recettes : donne leurs ingrédients principaux ; pas les conseils ni les quantités). Noms courts au singulier ou comme on les écrit sur une liste de courses (ex. « Lentilles corail », « Graines de chia », « Épinards »). Maximum 15.
Réponds UNIQUEMENT par un tableau JSON de chaînes : ["...","..."]. Tableau vide si rien.

Texte :
${t.slice(0, 6000)}`); if (Array.isArray(arr) && arr.length) { clAdd(arr); continue; } } catch (e) {} }
    if (isUrl) continue; if (lines.length > 1 && lines.every(l => l.length <= 40)) clAdd(lines); else clAdd([t.slice(0, 60)]); } }
/* ---------- tes plats : ceux qu'elle aime refaire (24/12) ---------- */
let platOpen = null;
function platAdd(x){ const L = [...(settings.plats || [])], n = String(x.n || '').trim(); if (!n) return; const i = L.findIndex(y => clNorm(y.n) === clNorm(n));
  const P = {id: i >= 0 ? L[i].id : 'p' + Date.now().toString(36), n, prot: Math.round(+x.prot) || null, kcal: Math.round(+x.kcal) || null, ing: (x.ing || []).map(String).slice(0, 20), st: (x.st || []).map(String).slice(0, 10), at: Date.now()};
  if (i >= 0) L[i] = {...L[i], ...P}; else L.unshift(P); settings = {...settings, plats: L, platNow: P.id}; saveSettings(); render(); }
function platsHtml(){ const L = settings.plats || [], now = L.find(x => x.id === settings.platNow) || L[0];
  if (!L.length) return `<section class="plats pbox"><div class="k">Tes plats</div><p class="rnone">Quand Claude te donne la recette d’un plat que tu aimes, partage sa réponse vers Liste de courses : le plat se range ici.</p></section>`;
  const pr = x => x.prot ? `${x.prot} g de protéines` + (x.kcal ? ` · ${x.kcal} kcal` : '') : '';
  return `<section class="plats pbox"><div class="k">Tes plats</div><div class="pnow" data-act="platopen" data-id="${now.id}" role="button"><small>En ce moment</small><b>${esc(now.n)}</b><em>${esc(pr(now))}</em></div>${L.filter(x => x !== now).map(x => `<div class="pnow" data-act="platopen" data-id="${x.id}" role="button"><b>${esc(x.n)}</b><em>${esc(pr(x))}</em></div>`).join('')}</section>`; }
function platBox(x){ return `<div class="pov" data-act="platshut"><div class="pbox"><h3>${esc(x.n)}</h3>${x.prot ? `<div class="ppro"><span><b>${x.prot} g</b> de protéines</span>${x.kcal ? `<span>${x.kcal} kcal</span>` : ''}</div>` : ''}${x.ing.length ? `<h4>Ce qu’il faut</h4><ul>${x.ing.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}${x.st.length ? `<h4>Comment</h4><ol>${x.st.map(i => `<li>${esc(i)}</li>`).join('')}</ol>` : ''}<button class="btn" data-act="platcl" data-id="${x.id}">Ajouter à ma liste de courses</button>${settings.platNow !== x.id ? `<button class="btn ghost" data-act="platnow" data-id="${x.id}">C’est mon plat du moment</button>` : ''}</div></div>`; }
function clHtml(){ const L = settings.cl || []; if (!L.length) return '';
  return `<div class="cl"><small>Sur ta liste</small><div>${L.map(x => `<button data-act="clok" data-id="${x.id}">${esc(x.n)}</button>`).join('')}</div></div>`; }
function platSeed(){ if ((settings.platSeedV || 0) >= 5) return; const P = {id: 'p_thon', n: 'Thon, chou-fleur et épinards', prot: 50, kcal: 375, at: Date.now(),
  ing: ['1 boîte de thon au naturel (environ 120 g)', 'Chou-fleur', 'Épinards surgelés', '1 œuf', 'Fromage (la taille de 2 pouces côte à côte)', 'Ail en poudre', 'Citron', 'Sel et poivre'],
  st: ['Mets le chou-fleur au air fryer pendant 16 minutes.', 'Fais cuire l’œuf 8 minutes dans l’eau bouillante, puis plonge-le dans une assiette creuse ou une casserole d’eau froide.', 'Mets les épinards dans une assiette au micro-ondes, en mode décongélation ×2, pendant 5 minutes.', 'Essore bien l’eau des épinards.', 'Remets-les 5 minutes au micro-ondes sur 2 barres pour les réchauffer.', 'Mélange-les avec une pincée de sel, du poivre, ½ c. à café d’ail en poudre et un filet de citron, puis ajoute le thon.', 'Mets tout dans l’assiette avec l’œuf et le fromage (la taille de 2 pouces côte à côte).']};
  const L = (settings.plats || []).filter(x => x.id !== 'p_thon'); settings = {...settings, platSeedV: 5, platNow: settings.platNow || 'p_thon', plats: [P, ...L]}; saveSettings(); }
function platSeed2(){ if ((settings.platSeedV2 || 0) >= 1) return; const P = {id: 'p_tofu_thon', n: 'Tofu, thon et concombre sauce skyr', prot: 45, kcal: 360, at: Date.now(),
  ing: ['Blanc d’œuf liquide (10 cl)', 'Tomate (1)', 'Tofu (1 pavé)', 'Concombre (1 morceau)', 'Thon au naturel (2 grosses c. à café)', 'Skyr (2 grosses c. à café)', 'Sauce sriracha (2 filets)', 'Citron', 'Poivre', 'Huile d’olive en spray (4 pschits)'],
  st: ['Coupe la tomate, le tofu et le concombre en dés.', 'Mets 4 pschits d’huile d’olive dans une petite poêle.', 'Fais cuire le blanc d’œuf avec les dés de tomate, puis sers-les à part.', 'Dans la même poêle, fais dorer les dés de tofu avec l’huile qui reste.', 'Dans un bol, mélange le tofu, le concombre et la sriracha.', 'Ajoute le thon, le skyr, un filet de citron et du poivre, puis mélange.']};
  settings = {...settings, platSeedV2: 1, plats: [P, ...(settings.plats || []).filter(x => x.id !== P.id)]}; saveSettings(); }
function platSeed3(){ if ((settings.platSeedV3 || 0) >= 10) return; const P = {id: 'p_seitan', n: 'Seitan, patates douces et épinards crémeux', prot: 51, kcal: 645, at: Date.now(),
  ing: ['Seitan en tranches et sa marinade (1 sachet de 125 g)', 'Wedges surgelées (7)', 'Frites de patate douce surgelées (29 frites, environ 130 g)', 'Épinards surgelés (environ 110 g)', 'Pavé d’Affinois léger (30 g)', 'Thon au naturel (2 grosses c. à café)', 'Skyr (2 grosses c. à soupe)', 'Sauce sriracha (2 c. à café)', 'Huile d’olive en spray (2 petits pschits)', 'Citron', 'Ail en poudre et poivre'],
  st: ['Mets les wedges et les frites de patate douce en même temps au air fryer, 20 minutes à 200 °C.', 'Chauffe les épinards 3 à 4 minutes au micro-ondes, puis essore-les bien.', 'Mélange les épinards chauds avec l’Affinois, le thon, l’ail et le poivre.', 'Mets 2 petits pschits d’huile dans la poêle et fais dorer le seitan à feu doux 4 minutes (2 minutes par face), et ajoute la marinade à la fin.', 'Pour la sauce, mélange le skyr, la sriracha et un filet de citron. Pas besoin de sel.']};
  settings = {...settings, platSeedV3: 10, plats: [P, ...(settings.plats || []).filter(x => x.id !== P.id)]}; saveSettings(); }
function platSeed4(){ if ((settings.platSeedV4 || 0) >= 1) return; const P = {id: 'p_seitan_haricots', n: 'Seitan, haricots rouges, avocat et pommes de terre', prot: 39, kcal: 555, at: Date.now(),
  ing: ['Seitan en tranches et sa marinade (1 sachet de 125 g)', 'Haricots rouges en boîte (environ 125 g égouttés)', 'Pommes de terre en boîte (5, environ 200 g)', 'Avocat (½)', 'Concombre (environ 100 g)', 'Sauce sriracha (1 c. à soupe)'],
  st: ['Mets les pommes de terre au air fryer à 200 °C, 12 à 15 minutes, et secoue à mi-cuisson.', 'Fais dorer le seitan à feu doux 4 minutes (2 minutes par face), et ajoute la marinade à la fin.', 'Rince les haricots rouges et réchauffe-les 2 minutes dans la même poêle.', 'Coupe le concombre en rondelles et l’avocat en tranches.', 'Mets tout dans l’assiette et ajoute la sriracha.']};
  settings = {...settings, platSeedV4: 1, plats: [P, ...(settings.plats || []).filter(x => x.id !== P.id)]}; saveSettings(); }
function platSeed5(){ if ((settings.platSeedV5 || 0) >= 2) return; const P = {id: 'p_tofu_thon_olives', n: 'Tofu, thon, concombre et olives noires', prot: 43, kcal: 400, at: Date.now(),
  ing: ['Tofu (1 pavé)', 'Thon (2 grosses c. à café, bien égoutté)', 'Concombre (environ 12 rondelles)', 'Olives noires dénoyautées (environ 12)', 'Skyr nature (environ 150 g)', 'Sauce sriracha (1 c. à soupe)', 'Huile d’olive en spray (1 pschit)'],
  st: ['Presse le tofu dans un essuie-tout, puis coupe-le en cubes.', 'Mets un pschit d’huile dans une poêle et fais dorer le tofu sur toutes les faces.', 'Termine la cuisson au air fryer, fonction Bake, à 160 °C pendant environ 14 minutes.', 'Mélange le skyr et la sriracha dans un petit bol.', 'Coupe le concombre en rondelles et égoutte le thon et les olives.', 'Mets tout dans l’assiette, avec le tofu chaud et la sauce à côté.']};
  settings = {...settings, platSeedV5: 2, plats: [P, ...(settings.plats || []).filter(x => x.id !== P.id)]}; saveSettings(); }
function refresh(){ platSeed(); payInit(); platSeed2(); platSeed3(); platSeed4(); platSeed5(); setTimeout(() => { try { repriseTasks(); } catch (e) {} }, 1500); if ((settings.cl || []).some(x => x.done && !sameDay(x.done))) { settings = {...settings, cl: settings.cl.filter(x => !x.done || sameDay(x.done))}; saveSettings(); } setTimeout(loadShared, 600); setTimeout(clEnrich, 5000); mergeEvs(); pmTasks(); loadCal(); setTimeout(loadMail, 4000); setTimeout(loadGTasks, 2000); setTimeout(liveTrips, 2500); if (AI() && settings.rankDay !== today()) setTimeout(() => classify(true), 3000); render(); }
setInterval(tick, 1000);
setInterval(() => { pmTasks(); loadCal(); }, 15 * 60000);
let liveCheck = 0; setInterval(() => { if (Math.abs(Date.now() - liveCheck) >= 60e3) { liveCheck = Date.now(); liveTrips(); } }, 1000);
BS.onResume(refresh);
(async () => { await restoreIfNeeded(); render(); boot_notifs(); refresh(); backup(); })();
function payToday(){ const n = new Date(), last = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate(); return payItems().filter(x => !x.projet && Math.min(x.d, last) === n.getDate()); }
function payStripHtml(){ const L = payToday(); if (!L.length) return ''; const nm = L.map(x => x.n.replace(/ \(.*\)$/, ''));
  return `<section class="card pstrip" data-act="payopen" role="button" style="--c:${L[0].hc || L[0].c}"><div class="pls">${L.map(x => payLg(x, 34)).join('')}</div><div class="pt">Aujourd’hui, ${esc(nm.length > 1 ? nm.slice(0, -1).join(', ') + ' et ' + nm[nm.length - 1] + ' partent' : nm[0] + ' part')}<small>Touche pour voir le mois</small></div><span class="ch">›</span></section>`; }
function payOpen(){ document.querySelectorAll('.payov').forEach(e => e.remove()); document.body.insertAdjacentHTML('beforeend', `<div class="pov payov"><div class="pbx">${payCardHtml()}</div><p class="pox">Touche à côté pour refermer.</p></div>`); requestAnimationFrame(() => { const o = document.querySelector('.payov'); if (o) o.classList.add('on'); }); }
document.addEventListener('click', e => { const o = e.target.closest('.payov'); if (!o || e.target.closest('.payc')) return; o.classList.remove('on'); setTimeout(() => o.remove(), 250); });
(() => { let r = null, sx = 0, sy = 0, dx = 0, hz = null;
  document.addEventListener('touchstart', e => { const w = e.target.closest('.payc .pswipe'); if (!w || e.target.closest('input,.plg')) return; r = w.querySelector('.prow'); const t = e.touches[0]; sx = t.clientX; sy = t.clientY; dx = 0; hz = null; payHold = true; }, {passive: true});
  const mv = e => { if (!r) return; const t = e.touches[0], ddx = t.clientX - sx, ddy = t.clientY - sy; if (hz === null && Math.hypot(ddx, ddy) > 8) hz = Math.abs(ddx) > Math.abs(ddy); if (!hz) return; e.preventDefault(); dx = Math.min(0, ddx); r.style.transition = 'none'; r.style.transform = `translateX(${dx}px)`; r.parentNode.classList.toggle('sw', dx < -4); r.parentNode.classList.toggle('arm', dx < -90); };
  document.addEventListener('touchmove', mv, {passive: false});
  const up = () => { if (!r) return; const row = r, id = row.dataset.prow; r = null; payHold = false; row.style.transition = 'transform .22s'; if (hz && dx < -90) { row.style.transform = 'translateX(-110%)'; setTimeout(() => payDel(id), 200); } else { row.style.transform = ''; row.parentNode.classList.remove('arm', 'sw'); } };
  document.addEventListener('touchend', up); document.addEventListener('touchcancel', up); })();
// Ce qui part chaque mois : calendrier des prélèvements (liste chiffrée dans pay.js, déchiffrée avec le jeton de l'app).
let PAYL = null, payDrag = null, paySel = null, payHold = false, payJust = 0;
async function payInit(){ if (PAYL || !window.PAYENC || !window.PERSO || !PERSO.token || !(window.crypto && crypto.subtle)) return;
  try { const raw = Uint8Array.from(atob(PAYENC), c => c.charCodeAt(0)), key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(PERSO.token)), 'AES-GCM', false, ['decrypt']);
    const L = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: raw.slice(0, 12)}, key, raw.slice(12))));
    PAYL = {}; L.forEach(x => PAYL[x.id] = x);
    if (!settings.pay) { settings = {...settings, pay: L.map(x => ({id: x.id, d: x.d}))}; saveSettings(); }
    else { const have = new Set(settings.pay.map(x => x.id)), add = L.filter(x => !have.has(x.id) && !(settings.payNo || []).includes(x.id)); if (add.length) { settings = {...settings, pay: [...settings.pay, ...add.map(x => ({id: x.id, d: x.d}))]}; saveSettings(); } }
    render(); } catch (e) {} }
const PAYC = ['#5b8def', '#e0708a', '#3fbf9b', '#f0a04b', '#9b7be8', '#e5604d', '#2fb3c9'];
function payItems(){ return (settings.pay || []).filter(x => (PAYL && PAYL[x.id]) || x.n).map(x => PAYL && PAYL[x.id] ? {...PAYL[x.id], d: x.d, a: x.a} : {id: x.id, n: x.n, d: x.d, a: x.a, c: x.c, hc: x.c, g: esc((x.n || '?').trim().charAt(0).toUpperCase())}); }
let payForm = false, payUndo = null, payTotOn = false;
function payTotHtml(L){ const R = L.filter(x => !x.projet), w = R.filter(x => x.a != null), miss = R.length - w.length; if (!w.length) return ''; const t = w.reduce((s, x) => s + Number(x.a), 0);
  return `<div class="ptot${payTotOn ? ' on' : ''}" data-act="paytot" role="button"><div><b>Total par mois</b><small>${miss ? `${miss} montant${miss > 1 ? 's' : ''} pas encore rempli${miss > 1 ? 's' : ''}` : 'tous tes prélèvements'}</small></div><span class="ptv">${t.toLocaleString('fr-FR', {minimumFractionDigits: 2, maximumFractionDigits: 2})} €</span></div>`; }
function payDel(id){ const i = (settings.pay || []).findIndex(x => x.id === id); if (i < 0) return; payUndo = {x: settings.pay[i], i, at: Date.now()}; settings = {...settings, pay: settings.pay.filter(x => x.id !== id), payNo: [...new Set([...(settings.payNo || []), id])]}; saveSettings(); render(); setTimeout(() => { if (payUndo && Date.now() - payUndo.at >= 6000) { payUndo = null; render(); } }, 6100); }
function payFormHtml(){ return `<div class="pform"><input data-pf="n" placeholder="Nom (ex. Basic-Fit)" enterkeyhint="next" autocomplete="off"><div class="pfr"><label>Le<input data-pf="d" inputmode="numeric" placeholder="jour" maxlength="2"></label><label><input data-pf="a" inputmode="decimal" placeholder="montant">€</label></div><div class="pfb"><button class="pfok" data-act="payaddok">Ajouter</button><button class="pfno" data-act="payaddno">Annuler</button></div></div>`; }
const payEur = v => v == null ? '' : Number(v).toLocaleString('fr-FR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' €';
document.addEventListener('focusin', e => { const i = e.target.dataset && e.target.dataset.pamt; if (i) { const x = (settings.pay || []).find(y => y.id === i); e.target.value = x && x.a != null ? String(x.a).replace('.', ',') : ''; } });
document.addEventListener('change', e => { const i = e.target.dataset && e.target.dataset.pamt; if (!i) return; const v = parseFloat(String(e.target.value).replace(/[^0-9,.]/g, '').replace(',', '.')); settings = {...settings, pay: (settings.pay || []).map(x => x.id === i ? {...x, a: isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : undefined} : x)}; saveSettings(); e.target.blur(); render(); });
function payLg(x, z){ const st = `width:${z}px;height:${z}px`; return x.img ? `<span class="plg" data-pid="${x.id}" style="${st};background:#000 url(${x.img}) center/cover"></span>` : `<span class="plg" data-pid="${x.id}" style="${st};background:${x.c};font-size:${Math.round(z * .3)}px;${x.wc ? 'color:' + x.wc : ''}">${x.g}</span>`; }
const payDay = d => d === 1 ? '1er' : d;
function payCardHtml(){ const L = payItems(); if (!L.length && !PAYL && !(settings.pay || []).length) return '';
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), last = new Date(y, m + 1, 0).getDate(), off = (new Date(y, m, 1).getDay() + 6) % 7, td = n.getDate();
  const on = d => L.filter(x => Math.min(x.d, last) === d);
  let g = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<div class="pdn">${x}</div>`).join('') + '<div></div>'.repeat(off);
  for (let d = 1; d <= last; d++) { const ps = on(d); g += `<div class="pd${d === td ? ' t' : ''}${d < td ? ' past' : ''}${ps.length ? ' has' : ''}${d === paySel ? ' sel' : ''}" data-pday="${d}"${ps[0] ? ` style="--c:${ps[0].hc || ps[0].c}"` : ''}><div class="pls">${ps.map(x => payLg(x, 26)).join('')}</div><span class="pn">${d}</span></div>`; }
  const mois = n.toLocaleDateString('fr-FR', {month: 'long'});
  return `<section class="card payc"><div class="phd"><h2>Ce qui part chaque mois</h2><button class="padd" data-act="payadd" aria-label="Ajouter un prélèvement"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button></div><p class="payh">Touche un jour pour voir ce qui part. Pour changer une date, touche un logo puis le nouveau jour, ou fais-le glisser. Pour un montant, touche-le dans la liste. Glisse une ligne vers la gauche pour la supprimer.</p><div class="pmo">${esc(mois.charAt(0).toUpperCase() + mois.slice(1))}</div><div class="pgrid">${g}</div><div class="ppop">${payPop()}</div><div class="pk">Chaque mois</div>${payTotHtml(L)}${payForm ? payFormHtml() : ''}${payUndo ? `<div class="pundo">${esc((payUndo.x.n) || (PAYL && PAYL[payUndo.x.id] || {}).n || '')} supprimé<button data-act="payundo">Annuler</button></div>` : ''}${[...L].sort((a, b) => a.d - b.d).map(x => `<div class="pswipe"><div class="pdel">Supprimer</div><div class="prow" data-prow="${x.id}">${payLg(x, 30)}<div class="pt">${esc(x.n)}<small>${x.projet ? 'en projet, ' : ''}le ${payDay(x.d)}</small></div><label class="pamw${x.a != null ? ' set' : ''}"><input class="pam" data-pamt="${x.id}" inputmode="decimal" enterkeyhint="done" placeholder="+ montant" value="${x.a != null ? Number(x.a).toLocaleString('fr-FR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : ''}" aria-label="Montant"><span>€</span></label></div></div>`).join('')}</section>`; }
function payPop(){ if (!paySel) return ''; const ps = payItems().filter(x => Math.min(x.d, new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate()) === paySel);
  return ps.length ? ps.map(x => `<div class="prow">${payLg(x, 34)}<div class="pt"><b>${esc(x.n)}</b><small>${x.projet ? 'en projet : tomberait' : ''} le ${payDay(x.d)} de chaque mois</small></div></div>`).join('') : `<p class="payh">Le ${payDay(paySel)} : rien ne part.</p>`; }
function payMove(id, d){ settings = {...settings, pay: (settings.pay || []).map(x => x.id === id ? {...x, d} : x)}; paySel = d; saveSettings(); render(); }
let payPick = null;
document.addEventListener('click', e => { const c = e.target.closest('.pgrid [data-pday]'); if (!c || payDrag || Date.now() - payJust < 400) return; const d = +c.dataset.pday, lg = e.target.closest('.plg'), card = c.closest('.payc');
  if (payPick) { const id = payPick; payPick = null; if (lg && lg.dataset.pid === id) { card.querySelectorAll('.plg.pick').forEach(x => x.classList.remove('pick')); card.querySelector('.ppop').innerHTML = payPop(); return; } payMove(id, d); return; }
  if (lg) { payPick = lg.dataset.pid; paySel = null; card.querySelectorAll('.pd.sel').forEach(x => x.classList.remove('sel')); lg.classList.add('pick'); const x = payItems().find(y => y.id === payPick); card.querySelector('.ppop').innerHTML = `<p class="payh" style="margin:0">Touche le nouveau jour pour ${esc(x ? x.n : '')}.</p>`; return; } paySel = paySel === d ? null : d; card.querySelectorAll('.pd').forEach(x => x.classList.toggle('sel', +x.dataset.pday === paySel)); card.querySelector('.ppop').innerHTML = payPop(); });
(() => { let tm = null, sx = 0, sy = 0, ghost = null, over = null;
  const end = () => { clearTimeout(tm); tm = null; document.querySelectorAll('.payov').forEach(o => o.style.overflow = ''); if (ghost) ghost.remove(); ghost = null; document.querySelectorAll('.pd.ov').forEach(x => x.classList.remove('ov')); };
  document.addEventListener('touchstart', e => { const l = e.target.closest('.pgrid .plg'); if (!l || e.touches.length > 1) return; const t = e.touches[0]; sx = t.clientX; sy = t.clientY; over = null; payHold = true; l.addEventListener('touchmove', mv, {passive: false}); l.addEventListener('touchend', fin); l.addEventListener('touchcancel', fin);
    tm = setTimeout(() => { payDrag = l.dataset.pid; ghost = l.cloneNode(true); ghost.className = 'plg pghost'; ghost.style.width = ghost.style.height = '44px'; ghost.style.left = (sx - 22) + 'px'; ghost.style.top = (sy - 22) + 'px'; document.body.appendChild(ghost); l.style.opacity = '.3'; document.querySelectorAll('.payov').forEach(o => o.style.overflow = 'hidden'); try { navigator.vibrate && navigator.vibrate(15); } catch (x) {} }, 320); }, {passive: true});
  const mv = e => { if (e.__pay) return; e.__pay = 1; const t = e.touches[0];  if (!payDrag) { if (tm && Math.hypot(t.clientX - sx, t.clientY - sy) > 10) { clearTimeout(tm); tm = null; } return; }
    e.preventDefault(); ghost.style.left = (t.clientX - 22) + 'px'; ghost.style.top = (t.clientY - 22) + 'px';
    const el = document.elementFromPoint(t.clientX, t.clientY), c = el && el.closest('.pgrid [data-pday]'); document.querySelectorAll('.pd.ov').forEach(x => x !== c && x.classList.remove('ov')); if (c) c.classList.add('ov'); over = c ? +c.dataset.pday : null; }; document.addEventListener('touchmove', mv, {passive: false});
  const fin = e => { if (e && e.__pay) return; if (e) e.__pay = 1; payHold = false; const id = payDrag; end(); if (!id) return; payDrag = null; payJust = Date.now(); if (over) payMove(id, over); else render(); };
  document.addEventListener('touchend', fin); document.addEventListener('touchcancel', fin); document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest('.pgrid')) e.preventDefault(); }); })();

})();