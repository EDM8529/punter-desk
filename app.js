// Bidii ni Ukarimu phone app: shows the Match Predictions of both desks from data.json.
const APP_NAME = 'Bidii ni Ukarimu';
// All model work happens on the PC (App/background_update.py); this page only picks, ranks and displays.
'use strict';
const $ = id => document.getElementById(id);
const store = { get(k, d) { try { const v = localStorage.getItem('pd.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
                set(k, v) { try { localStorage.setItem('pd.' + k, JSON.stringify(v)); } catch (e) {} } };
let DATA = null, view = store.get('view', 'dash'), desk = store.get('desk', 0), lastFetch = 0, openRow = null;

// time in East Africa (UTC+3) regardless of the phone's own time zone
const eatNow = () => new Date(Date.now() + 3 * 3600e3);
const isoDay = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => isoDay(new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5));
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const fmtDT = s => { if (!s) return null; const [d, t] = s.replace('T', ' ').split(' '); const [y, m, dd] = d.split('-'); return `${+dd} ${MON[+m - 1]}${t ? ' ' + t.slice(0, 5) : ''}`; };
const pct = x => Math.round(x * 100) + '%';
const odds = x => x.toFixed(2);
const sgn = x => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(Math.round(x * 100)) + '%';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function level(c, b) {
  if (c == null || b == null) return '';
  const [HI, MD] = (DATA && DATA.lift) || [0.4, 0.16];
  return c >= b + HI * (1 - b) ? 'High' : c >= b + MD * (1 - b) ? 'Medium' : 'Low';
}

async function load(force) {
  const btn = $('refresh'); btn.classList.add('spin');
  try {
    const r = await fetch('data.json' + (force ? '?t=' + Date.now() : ''), { cache: force ? 'reload' : 'no-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    DATA = await r.json(); lastFetch = Date.now();
    $('status').textContent = 'Data built ' + fmtDT(DATA.built) + ' EAT. Pull fresh data with the button at the top.';
  } catch (e) {
    $('status').textContent = DATA ? 'Offline: showing the data already on this phone.' : 'Could not load the data. Check the connection and tap refresh.';
  } finally { btn.classList.remove('spin'); }
  if (DATA) render(true);
}

function deskData() { return DATA.desks[Math.min(desk, DATA.desks.length - 1)]; }

function setDesk(i) {
  desk = i; store.set('desk', i); openRow = null;
  document.querySelectorAll('.seg button[data-desk]').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.desk === i)));
  render(true);
}

// dark mode: off until this phone's user turns it on (index.html applies the saved choice before the first paint)
function paintBar() { document.querySelector('meta[name=theme-color]').setAttribute('content', getComputedStyle(document.body).getPropertyValue('--page').trim()); }
function setDark(on) { if (on) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme; $('dark').setAttribute('aria-checked', String(on)); paintBar(); }
$('dark').addEventListener('click', () => { const on = $('dark').getAttribute('aria-checked') !== 'true'; store.set('theme', on ? 'dark' : 'light'); setDark(on); });
setDark(store.get('theme', 'light') === 'dark');

function render(resetDates) {
  const D = deskData();
  document.body.className = D.name.toLowerCase() + ' v-' + view;
  paintBar();
  $('title').textContent = APP_NAME; $('models').textContent = D.models;
  $('fxlab').firstChild.textContent = D.name === 'Basketball' ? 'Game' : 'Fixture';
  // freshness strip, as in the workbooks: amber after 2 days, red after 4
  const age = (Date.now() + 3 * 3600e3 - Date.parse(DATA.built + ':00Z')) / 864e5;
  const f = $('fresh');
  f.textContent = `Ratings to ${fmtDT(D.ratings)}  ·  Built ${fmtDT(DATA.built)} EAT  ·  Team news ${D.news ? 'checked ' + fmtDT(D.news) : 'not checked yet'}` +
    (age > 4 ? '  ·  Stale: update before betting' : age > 2 ? '  ·  Over 2 days old' : '');
  f.className = 'fresh' + (age > 4 ? ' red' : age > 2 ? ' amber' : '');
  if (resetDates) loadDates();
  fillLeagues();
  fillWildFilters();
  fillBuilder();
  fillDaily();
}

// dates: Wild Card opens on today only (basketball: today and tomorrow); Match Predictions on today to today + 7 (football) or + 2 (basketball). Each keeps its own choice for the day
const datesKey = () => (view === 'wild' ? 'wdates.' : 'dates.') + deskData().name;
function loadDates() {
  const today = isoDay(eatNow()), saved = store.get(datesKey(), null);
  const dts = saved && saved.day === today ? saved : { day: today, from: today, to: addDays(today, view === 'wild' ? (deskData().name === 'Basketball' ? 1 : 0) : deskData().days) };
  $('from').value = dts.from; $('to').value = dts.to;
}

function inRange() {
  const D = deskData(), a = $('from').value, b = $('to').value;
  return D.fixtures.filter(x => x.t.slice(0, 10) >= a && x.t.slice(0, 10) <= b);
}

function fillLeagues() {
  const D = deskData(), fx = inRange(), lgs = [...new Set(fx.map(x => x.lg))], sel = $('league');
  const want = store.get('league.' + D.name, null);
  sel.innerHTML = lgs.map(l => `<option>${esc(l)}</option>`).join('');
  if (!lgs.length) { $('warn').textContent = `No ${D.name.toLowerCase()} fixtures between these dates. Widen the dates.`; $('warn').hidden = false; $('fixture').innerHTML = ''; show(null); return; }
  sel.value = lgs.includes(want) ? want : lgs.includes(D.main) ? D.main : lgs[0];
  fillFixtures();
}

function fillFixtures() {
  const D = deskData(), lg = $('league').value, fx = inRange().filter(x => x.lg === lg), sel = $('fixture');
  sel.innerHTML = fx.map((x, i) => `<option value="${i}">${esc(x.lab)}</option>`).join('');
  $('warn').hidden = true;
  const want = store.get('fixture.' + D.name, null), now = eatNow().toISOString().slice(0, 16);
  let i = fx.findIndex(x => x.id === want);
  if (i < 0) i = Math.max(0, fx.findIndex(x => x.t >= now));
  sel.value = String(i);
  show(fx[i] || null, fx);
}

function show(F) {
  for (const id of ['match', 'picks', 'outcomes']) $(id).hidden = !F;
  showPlayers(F);
  if (!F) return;
  const D = deskData();
  $('head').textContent = F.head; $('sub').textContent = F.sub;
  $('stories').hidden = !F.nw; $('stories').innerHTML = (F.nw || []).map(([t, h, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(h)}</a> <span>${esc(new URL(u).hostname.replace('www.', ''))}, ${whenTxt(t)}</span></li>`).join('');
  $('note').textContent = D.note;
  const minOdds = parseFloat($('minodds').value) || 1.3;
  const rows = F.x.map(([o, p, k, c, b, bk, m1, m2, r, w = 1, ty], i) => {
    const fair = c ? 1 / c : null, edge = c && bk ? c * bk - 1 : null;
    return { i, o, p, k, c, b, bk, m1, m2, r, w, ty: ty ?? 'row ' + i, fair, edge, lv: level(c, b) };
  });
  // Top picks, same ranking as the workbooks: confidence x the weight of the type's win rate, one of each type first, picks below the minimum odds last
  const score = x => x.c == null ? -9 : x.c * x.w - (x.fair >= minOdds ? 0 : 2);
  const byScore = (a, b) => b[0] - a[0], types = new Set();
  const top = rows.filter(x => x.r).map(x => [score(x) + x.i / 1e6, x]).sort(byScore)
    .map(([s, x]) => { const again = types.has(x.ty); types.add(x.ty); return [s - (again ? 1 : 0), x]; }).sort(byScore).slice(0, 3).map(x => x[1]);
  $('tiles').innerHTML = top.map((x, n) => `<div class="tile"><span class="t1">#${n + 1}  ${esc(x.o)}</span><span class="t2">${esc(x.k)}</span>` +
    `<span class="t3">${pct(x.c)}</span><span class="t4">Fair ${odds(x.fair)}${x.bk ? `  ·  Book ${odds(x.bk)}  ·  Edge ${sgn(x.edge)}` : '  ·  no book price'}</span></div>`).join('');
  const [n1, n2] = D.mnames;
  $('rows').innerHTML = rows.map(x => {
    const proj = x.p === '' || x.p == null ? '' : typeof x.p === 'number' ? `Projection <b>${x.p}</b>` : `Projection <b>${esc(x.p)}</b>`;
    const meta = [proj, x.fair ? `Fair <b>${odds(x.fair)}</b>` : '',
      x.c == null ? '' : x.bk ? `Book <b>${odds(x.bk)}</b>` : '<span class="nobook">No book price</span>',
      x.edge != null ? `Edge <b class="${x.edge > 0 ? 'up' : x.edge < 0 ? 'down' : ''}">${sgn(x.edge)}</b>` : '',
      x.lv ? `<span class="lv ${x.lv}">${x.lv}</span>` : ''].filter(Boolean).join('');
    const split = x.m1 != null && Math.abs(x.m1 - x.m2) > 0.15 && Math.abs(x.c - (x.m1 + x.m2) / 2) < 0.001;   // only where the confidence is the average of both
    const det = x.m1 != null ? `${esc(n1)} ${pct(x.m1)}  ·  ${esc(n2)} ${pct(x.m2)}${split ? '  <span class="split">Models split</span>' : ''}` : 'No model breakdown for this row.';
    return `<li><button class="r" aria-expanded="${openRow === x.i}" data-i="${x.i}"><span class="o">${esc(x.o)}</span><span class="k">${esc(x.k)}</span>` +
      `<span class="c">${x.c == null ? (x.r ? 'n/a' : '') : `<span class="pct">${pct(x.c)}</span><span class="meter"><i style="width:${Math.max(0, Math.min(100, (x.c - 0.3) / 0.7 * 100))}%"></i></span>`}</span>` +
      `<span class="meta">${meta}</span></button><div class="detail" ${openRow === x.i ? '' : 'hidden'}>${det}</div></li>`;
  }).join('');
}

// basketball: each team's main scorers, season averages with the last five games below, and who is out
function showPlayers(F) {
  const P = F && deskData().pl || {}, T = F ? [F.h, F.a].map(t => [t, P[F.lg + '|' + t]]).filter(x => x[1] && x[1].p.length) : [], n1 = v => v == null ? '' : v.toFixed(1);
  $('players').hidden = !T.length; if (!T.length) return;
  $('plist').innerHTML = T.map(([t, x]) => `<div class="card ptab"><table><thead><tr><th scope="col">${esc(t)}</th><th scope="col">Min</th><th scope="col">Pts</th><th scope="col">Reb</th><th scope="col">Ast</th></tr></thead><tbody>` +
    x.p.map(([n, m, p, r, a, p5, r5, a5, st]) => { const off = /Out|Doubtful|Suspension/.test(st);
      return `<tr${off ? ' class="off"' : ''}><th scope="row">${esc(n)}${st ? ` <span class="pst${off ? ' bad' : ''}">${esc(st)}</span>` : ''}${p5 == null ? '' : '<small>Last 5 games</small>'}</th><td>${n1(m)}</td>` +
        [[p, p5], [r, r5], [a, a5]].map(([s, l]) => `<td>${n1(s)}${l == null ? '' : `<small>${n1(l)}</small>`}</td>`).join('') + '</tr>'; }).join('') +
    `</tbody></table>${x.o ? `<p class="muted small">${esc(x.o)}</p>` : ''}</div>`).join('');
  $('pnote').textContent = F.lg === 'China CBA' ? 'Season averages per game. The China CBA has no injury report or last five games here.' : 'Season averages per game, most points first. Status is from the latest injury report.';
}

function current() {
  const lg = $('league').value, fx = inRange().filter(x => x.lg === lg);
  return fx[+$('fixture').value] || null;
}

// events
document.querySelectorAll('.seg button[data-desk]').forEach(b => b.addEventListener('click', () => setDesk(+b.dataset.desk)));
$('refresh').addEventListener('click', () => load(true));
for (const id of ['from', 'to']) $(id).addEventListener('change', () => {
  if ($('from').value > $('to').value) $(id === 'from' ? 'to' : 'from').value = $(id).value;
  store.set(datesKey(), { day: isoDay(eatNow()), from: $('from').value, to: $('to').value }); fillLeagues(); showWild();
});
$('league').addEventListener('change', () => { store.set('league.' + deskData().name, $('league').value); openRow = null; fillFixtures(); });
$('fixture').addEventListener('change', () => { const F = current(); if (F) store.set('fixture.' + deskData().name, F.id); openRow = null; show(F); });
$('minodds').value = store.get('minodds', 1.3);
$('minodds').addEventListener('change', () => { let v = parseFloat($('minodds').value); if (!(v >= 1.01 && v <= 20)) v = 1.3; $('minodds').value = v; store.set('minodds', v); show(current()); });
$('rows').addEventListener('click', e => {
  const b = e.target.closest('button.r'); if (!b) return;
  const i = +b.dataset.i; openRow = openRow === i ? null : i;
  document.querySelectorAll('#rows li').forEach(li => { const bb = li.querySelector('button.r'), on = +bb.dataset.i === openRow; bb.setAttribute('aria-expanded', on); li.querySelector('.detail').hidden = !on; });
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastFetch > 10 * 60e3) load(false); else if (!document.hidden && DATA && SH.dcount !== dpFixtures().length) fillDaily(); });
document.querySelectorAll('.seg button[data-desk]').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.desk === desk)));

// ---------------- Wild Card: same filters and ranking as the workbooks' Wild Card tab ----------------
// pool row: [kick-off, league, fixture, selection, model 1, model 2, market type, default pick, default priority, book odds, track record, weak, streak, streak rank]
function wkey(k) { return 'w.' + k + '.' + deskData().name; }
function fillWildFilters() {
  const D = deskData();
  $('wmarket').innerHTML = ['All markets', ...D.markets].map(m => `<option>${esc(m)}</option>`).join('');
  const mk = store.get(wkey('market'), 'All markets'); $('wmarket').value = ['All markets', ...D.markets].includes(mk) ? mk : 'All markets';
  const top = Math.round((D.whi || 0.95) * 100), was = store.get(wkey('min'), D.wlo || 0.8);   // basketball: only the range bookmakers offer (D.wlo to D.whi)
  $('wmin').innerHTML = Array.from({ length: top - 59 }, (_, i) => `<option value="${(60 + i) / 100}">${60 + i}%</option>`).join('');
  $('wmin').value = String(D.whi && was > D.whi ? D.wlo : was);
  $('wn').innerHTML = Array.from({ length: 20 }, (_, i) => `<option>${i + 1}</option>`).join('');
  $('wn').value = String(store.get(wkey('n'), 20));
  $('wodds').value = store.get(wkey('odds'), 1.1);
  const lgs = [...new Set(D.wild.map(w => w[1]))].sort(), off = store.get(wkey('off'), []);
  $('wleagues').innerHTML = lgs.map(l => `<button type="button" class="chip" aria-pressed="${!off.includes(l)}">${esc(l)}</button>`).join('');
  showWild();
}
const wConf = w => w[14] != null ? w[14] : (w[4] + w[5]) / 2;   // football results and goals: the main model alone
function wildOff() { return [...document.querySelectorAll('#wleagues .chip')].filter(c => c.getAttribute('aria-pressed') !== 'true').map(c => c.textContent); }
function showWild() {
  if (!DATA) return;
  const D = deskData(), a = $('from').value, b = $('to').value, mk = $('wmarket').value, mn = +$('wmin').value, n = +$('wn').value,
        mo = parseFloat($('wodds').value) || 1.1, off = new Set(wildOff()), now = eatNow().toISOString().slice(0, 16), all = mk === 'All markets';
  const pass = D.wild.filter(w => { const c = wConf(w), d = w[0].slice(0, 10);
    return d >= a && d <= b && w[0] >= now && !off.has(w[1]) && (all ? w[7] === 1 : w[6] === mk) && c >= mn && 1 / c >= mo; });
  const rank = w => all ? -w[8] : mk === 'Streaks' ? -w[13] : wConf(w) * 1000 - 500 * w[11];
  const picks = pass.map((w, i) => [rank(w) - i / 1e7, w]).sort((x, y) => y[0] - x[0]).slice(0, n).map(x => x[1])
    .sort((x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0);   // the best picks, shown by date and kick-off
  const cs = picks.map(wConf), prod = cs.reduce((p, c) => p * c, 1);
  $('wtiles').innerHTML = `<div>Selections<b>${picks.length}</b></div><div>Average confidence<b>${picks.length ? pct(cs.reduce((p, c) => p + c, 0) / cs.length) : '0%'}</b></div>` +
    `<div>All together: chance<b>${picks.length ? pct(prod) : '0%'}</b></div><div>All together: fair odds<b>${picks.length ? (1 / prod < 1000 ? odds(1 / prod) : Math.round(1 / prod).toLocaleString()) : ''}</b></div>`;
  $('wwarn').textContent = picks.length ? '' : 'No selections match these filters. Widen the dates, tick more leagues, pick All markets, or lower the minimum confidence or fair odds.';
  const [n1, n2] = D.mnames;
  $('wrows').innerHTML = picks.map((w, i) => {
    const c = wConf(w), fair = 1 / c, edge = w[9] ? c * w[9] - 1 : null;
    const lv = Math.abs(w[4] - w[5]) > 0.15 && Math.abs(c - (w[4] + w[5]) / 2) < 0.001 ? 'Models split' : D.wlo ? (c >= 0.7 ? 'High' : 'Medium') : c >= 0.9 ? 'Very high' : c >= 0.85 ? 'High' : 'Solid';
    const [d, t] = w[0].split('T'), dd = new Date(d + 'T00:00:00Z');
    const when = `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dd.getUTCDay()]} ${dd.getUTCDate()} ${MON[dd.getUTCMonth()]} ${t}`;
    const track = w[10] ? (w[11] ? `<span class="weak">${esc(w[10])}</span>` : `Track record: ${esc(w[10])}`) : '';
    const meta = [`${esc(n1)} <b>${pct(w[4])}</b>`, `${esc(n2)} <b>${pct(w[5])}</b>`, `Fair <b>${odds(fair)}</b>`,
      w[9] ? `Book <b>${odds(w[9])}</b>` : '', edge != null ? `Edge <b class="${edge > 0 ? 'up' : edge < 0 ? 'down' : ''}">${sgn(edge)}</b>` : '',
      `<span class="lv ${lv.replace(' ', '-')}">${lv}</span>`, track].filter(Boolean).join('');
    return `<li><div class="r"><span class="o">#${i + 1}  ${esc(w[2])}</span><span class="k">${esc(w[3])}</span>` +
      `<span class="c"><span class="pct">${pct(c)}</span><span class="meter"><i style="width:${Math.max(0, Math.min(100, (c - (D.wlo ? 0.4 : 0.7)) / (D.wlo ? 0.4 : 0.3) * 100))}%"></i></span></span>` +
      `<span class="meta"><span class="when">${when} EAT · ${esc(w[1])} · ${esc(w[6])}</span></span><span class="meta">${meta}</span>${w[12] ? `<span class="meta"><span>${esc(w[12])}</span></span>` : ''}</div></li>`;
  }).join('');
  $('wnote').textContent = D.wnote;
}
function setView(v) {
  view = v; store.set('view', v);
  document.querySelectorAll('.seg.view button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  if (DATA) document.body.className = deskData().name.toLowerCase() + ' v-' + view;
  if (DATA) { loadDates(); fillLeagues(); showWild(); }   // Wild Card has its own dates
  window.scrollTo(0, 0);
}
document.querySelectorAll('.seg.view button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
document.querySelectorAll('.seg.view button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.view === view)));
$('wmarket').addEventListener('change', () => { store.set(wkey('market'), $('wmarket').value); showWild(); });
$('wmin').addEventListener('change', () => { store.set(wkey('min'), +$('wmin').value); showWild(); });
$('wn').addEventListener('change', () => { store.set(wkey('n'), +$('wn').value); showWild(); });
$('wodds').addEventListener('change', () => { let v = parseFloat($('wodds').value); if (!(v >= 1.01 && v <= 5)) v = 1.1; $('wodds').value = v; store.set(wkey('odds'), v); showWild(); });
$('wleagues').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return;
  c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true')); store.set(wkey('off'), wildOff()); showWild(); });
for (const [id, on] of [['lgall', true], ['lgnone', false]]) $(id).addEventListener('click', () => {
  document.querySelectorAll('#wleagues .chip').forEach(c => c.setAttribute('aria-pressed', String(on))); store.set(wkey('off'), wildOff()); showWild(); });

// ---------------- 3-match bet builder: one Bet Builder per match ----------------
// Football: goals leg + corners leg + bookings leg. Basketball: money line + match total, the same rules as dashboard/bb_builder.py (change both).
// leg = [pick, kind, model 1, model 2] and in basketball also the chance (bookmaker's line once it is out, else our models) and the book odds
const bbBall = () => deskData().name === 'Basketball';
const bkey = k => (bbBall() ? 'b.bk.' : 'b.') + k;                 // each sport keeps its own choices
const bbDef = () => bbBall() ? { lo: 20, hi: 30, leg: 0.55 } : { lo: 20, hi: 30, leg: 0.55 };
const bbConf = l => l.length > 4 ? l[4] : (l[2] + l[3]) / 2;
const bbDay = f => bbBall() ? new Date(Date.parse(f.t.slice(0, 16) + ':00Z') - 8 * 3600e3).toISOString().slice(0, 10) : f.t.slice(0, 10);   // basketball days run from 08:00 to 08:00: tonight's NBA games belong to today
const bbName = f => bbBall() ? dpName(f) : `${f.h} v ${f.a}`;
function bbFixtures() { const now = eatNow(), a = now.toISOString().slice(0, 16), z = bbBall() ? new Date(+now + 7 * 864e5).toISOString().slice(0, 16) : '9';
  return deskData().fixtures.filter(f => f.bb && f.t >= a && f.t.slice(0, 16) <= z); }
function fillBuilder() {
  if (!DATA) return;
  const D = bbDef(), ball = bbBall(), days = {}; bbFixtures().forEach(f => { const d = bbDay(f); days[d] = (days[d] || 0) + 1; });
  const ds = Object.keys(days).filter(d => days[d] >= 3).sort();
  $('bdate').innerHTML = ds.map(d => { const dd = new Date(d + 'T00:00:00Z');
    return `<option value="${d}">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dd.getUTCDay()]} ${dd.getUTCDate()} ${MON[dd.getUTCMonth()]} (${days[d]} ${ball ? 'games' : 'matches'})</option>`; }).join('');
  const want = store.get(bkey('date'), null); $('bdate').value = ds.includes(want) ? want : (ds[0] || '');
  $('blo').value = store.get(bkey('lo'), D.lo); $('bhi').value = store.get(bkey('hi'), D.hi);
  $('bleg').innerHTML = [50, 55, 60, 65, 70].map(x => `<option value="${x / 100}">${x}%</option>`).join('');
  $('bleg').value = String(store.get(bkey('leg'), D.leg));
  $('baim').value = store.get(bkey('aim'), ball ? 'safe' : 'top'); $('bcor').value = store.get('b.cor', 'total');
  showBuilder();
}
function bbLegs(f) { return $('bcor').value === 'most' ? f.bb.filter(l => l[1] !== 'c').concat(f.bm || []) : f.bb; }   // corners leg: the total, or the team with most corners
// legs that have won more often go first (dashboard/win_rates.py), as in the workbook: only with the total corners leg
function bbWeight(l) { return $('bcor').value === 'most' ? 1 : (deskData().bw || {})[l[0]] ?? 1; }
// both teams scoring goes with more cards: the same as builder() in dashboard/same_match.py (change both)
function bbLink(g, k) {
  const side = g[0].startsWith('GG') ? 1 : g[0].startsWith('NG') ? -1 : 0, r = deskData().gk || 0; if (!side || !r) return 1;
  const a = bbConf(g), b = bbConf(k); return 1 + r * (k[0].startsWith('Over') ? side : -side) * Math.sqrt((1 - a) * (1 - b) / (a * b));
}
function builders(f, minLeg) {
  // every goals x corners x bookings combination; the price of a builder is the product of its legs
  if (bbBall()) {
    const out = [], ls = f.bb;      // minLeg is for the money line: the total is the bookmaker's main line, near 50%
    for (const a of ls) if (a[1] === 'm' && a[4] >= minLeg) for (const b of ls) if (b[1] === 't') {
      const conf = a[4] * b[4], pd = a[2] * b[2], pe = a[3] * b[3];
      out.push({ legs: [a, b], pd: conf, pe: conf, conf, low: conf * (1 + 0.001 * Math.min(pd, pe)), odds: 1 / conf });      // our own models only break ties
    }
    return out;
  }
  const by = { g: [], c: [], k: [] };
  bbLegs(f).forEach(l => { l.w = bbWeight(l); if ((l[2] + l[3]) / 2 >= minLeg) by[l[1]].push(l); });
  const out = [];
  for (const g of by.g) for (const c of by.c) for (const k of by.k) {
    const pd = g[2] * c[2] * k[2], pe = g[3] * c[3] * k[3], conf = (pd + pe) / 2;
    const up = bbLink(g, k), a = pd * up, z = pe * up;      // odds = the legs multiplied, which is how SportyBet prices a builder; the chance has the GG and cards link
    out.push({ legs: [g, c, k], pd: a, pe: z, conf: (a + z) / 2, low: Math.min(a, z) * (g.w * c.w * k.w), odds: 1 / conf });
  }
  return out;
}
function showBuilder() {
  if (!DATA) return;
  const ball = bbBall(), D = bbDef(), day = $('bdate').value, lo = parseFloat($('blo').value) || D.lo, hi = parseFloat($('bhi').value) || D.hi, minLeg = +$('bleg').value, floor = $('baim').value === 'top' ? hi - (hi - lo) * 0.2 : lo;
  const fx = bbFixtures().filter(f => bbDay(f) === day);
  const W = 0.02, bin = o => Math.round(Math.log(o) / W);
  // per match: best builder (highest cautious chance) in each odds band
  let M = fx.map(f => { const best = new Map();
    for (const b of builders(f, minLeg)) { if (b.odds < 1.3 || b.odds > hi) continue; const k = bin(b.odds), cur = best.get(k); if (!cur || b.low > cur.low) best.set(k, b); }
    return { f, list: [...best.values()].sort((a, b) => a.odds - b.odds) }; }).filter(m => m.list.length);
  if (M.length > 30) M = M.map(m => [Math.max(...m.list.map(b => b.low * b.odds)), m]).sort((a, b) => b[0] - a[0]).slice(0, 30).map(x => x[1]);
  const found = [];
  for (let i = 0; i < M.length; i++) for (let j = i + 1; j < M.length; j++) {
    // best pair for each combined odds band
    const pair = new Map();
    for (const a of M[i].list) for (const b of M[j].list) { const o = a.odds * b.odds; if (o * 1.3 > hi) continue;
      const k = bin(o), cur = pair.get(k), lw = a.low * b.low; if (!cur || lw > cur.lw) pair.set(k, { a, b, o, lw }); }
    const pairs = [...pair.values()];
    for (let k = j + 1; k < M.length; k++) {
      let best = null;
      for (const c of M[k].list) for (const p of pairs) { const o = p.o * c.odds; if (o < floor || o > hi) continue;
        const lw = p.lw * c.low; if (!best || lw > best.lw) best = { ms: [[M[i].f, p.a], [M[j].f, p.b], [M[k].f, c]], o, lw }; }
      if (best) found.push(best);
    }
  }
  found.sort((a, b) => b.lw - a.lw);
  // three slips, each with at least two matches the slips above don't use together
  const slips = [];
  for (const s of found) { const ids = s.ms.map(m => m[0].id);
    if (slips.every(t => t.ms.filter(m => ids.includes(m[0].id)).length <= 1)) slips.push(s); if (slips.length === 3) break; }
  SH.slips = slips;
  $('bwarn').textContent = !fx.length ? (ball ? 'No day with at least 3 games still to start in the next 7 days.' : 'No football fixtures with corner and booking numbers on this day.') :
    slips.length ? '' : `No 3-${ball ? 'game' : 'match'} slip lands between ${odds(floor)} and ${hi} with every ${ball ? 'money line' : 'leg'} at ${pct(minLeg)} or more. Widen the odds range or lower the minimum ${ball ? '' : 'leg '}chance.`;
  const t = s => ball ? whenTxt(s.t) : s.t.slice(11, 16) + ' EAT';
  const px = bbPrices();
  $('bslips').innerHTML = slips.map((s, n) => {
    const pd = s.ms.reduce((p, m) => p * m[1].pd, 1), pe = s.ms.reduce((p, m) => p * m[1].pe, 1), conf = (pd + pe) / 2;
    return `<article class="slip" data-n="${n}"><header><button type="button" class="icon sshare" data-n="${n}" aria-label="Share slip ${n + 1}" title="Share slip">${SHARE_SVG}</button>Slip ${n + 1} · ${ball ? 'Fair odds' : 'Odds'} <b>${odds(s.o)}</b><div class="s2">Chance ${(conf * 100).toFixed(1)}%</div></header>` +
      s.ms.map(([f, b], m) => `<div class="bm"><div class="bmtop"><span>${esc(bbName(f))}</span><span>Bet Builder ${odds(b.odds)}</span></div>` +
        `<div class="when">${t(f)} · ${esc(f.lg)}${ball ? (f.bs ? ' · chances from the bookmaker\'s line' : ' · chances from our models') : ''}</div><ul>` +
        b.legs.map(l => `<li><span>${esc(l[0])}</span><span>${pct(bbConf(l))} · ${odds(1 / bbConf(l))}</span></li>`).join('') +
        `</ul><label class="sp">SportyBet price <input type="number" step="0.01" min="1.01" inputmode="decimal" data-m="${m}" data-c="${b.conf}" data-k="${esc(bbKey(f, b))}" value="${px[bbKey(f, b)] || ''}"></label></div>`).join('') +
      `<footer data-conf="${conf}">Type the three SportyBet prices to see the real total and edge.</footer></article>`;
  }).join('');
  document.querySelectorAll('#bslips .slip').forEach(bbTotal);
}
// SportyBet prices typed here stay on this phone until the match has started
function bbKey(f, b) { return f.t + '|' + f.id + '|' + b.legs.map(l => l[0]).join('|'); }
function bbPrices() { const now = eatNow().toISOString().slice(0, 16); return Object.fromEntries(Object.entries(store.get('b.px', {})).filter(x => x[0].slice(0, 16) >= now)); }
$('bslips').addEventListener('input', e => {
  const art = e.target.closest('.slip'), k = e.target.dataset.k; if (!art || !k) return;
  const px = bbPrices(), v = parseFloat(e.target.value); if (v > 1) px[k] = v; else delete px[k]; store.set('b.px', px);
  document.querySelectorAll('#bslips input').forEach(i => { if (i !== e.target && i.dataset.k === k) { i.value = e.target.value; bbTotal(i.closest('.slip')); } });   // the same builder in another slip
  bbTotal(art);
});
function bbTotal(art) {
  const ins = [...art.querySelectorAll('input')], ps = ins.map(i => parseFloat(i.value)), conf = +art.querySelector('footer').dataset.conf;
  const ft = art.querySelector('footer');
  if (ps.every(p => p > 1)) { const tot = ps.reduce((a, b) => a * b, 1), edge = conf * tot - 1;
    ft.innerHTML = `SportyBet total <b>${odds(tot)}</b>  ·  Edge <b class="${edge > 0 ? 'up' : 'down'}">${sgn(edge)}</b>${tot < (parseFloat($('blo').value) || bbDef().lo) ? '  ·  below your range' : ''}`; }
  else ft.textContent = 'Type the three SportyBet prices to see the real total and edge.';
}
for (const [id, k] of [['bdate', 'date'], ['blo', 'lo'], ['bhi', 'hi'], ['bleg', 'leg'], ['baim', 'aim'], ['bcor', 'cor']]) $(id).addEventListener('change', () => {
  let v = $(id).value; if (id !== 'bdate' && id !== 'baim' && id !== 'bcor') { v = parseFloat(v); if (!(v > 1)) v = bbDef()[k]; }
  if (id === 'blo' && v > parseFloat($('bhi').value)) $('bhi').value = v; if (id === 'bhi' && v < parseFloat($('blo').value)) $('blo').value = v;
  store.set(bkey(k), v); store.set(bkey('lo'), parseFloat($('blo').value)); store.set(bkey('hi'), parseFloat($('bhi').value)); showBuilder(); });
// ---------------- Daily picks: several slips of about 4 to 5 odds, one pick per match (both desks) ----------------
// Same steps as search() and slips() in dashboard/daily_picks.py; the settings come with the data (D.dp). Change the rules in both places.
// leg: [selection, market type index, model 1, model 2, book odds, weak track record]
// leg = [pick, market type, model 1, model 2, book odds, weak, strategy, chance, streak 0 to 1, weight of its type by win rate]
const dpConf = l => l.length > 7 ? l[7] : (l[2] + l[3]) / 2;
function dpQuality(l, S) {
  const main = S.stat.length && !S.stat.includes(l[1]);   // football results and goals: the Experienced model has no say
  const c = main ? dpConf(l) : (l[2] + l[3]) / 2; let q = main ? 1 : Math.min(l[2], l[3]) / c;
  if (l[4]) q = q * Math.max(0.9, Math.min(1.05, c * l[4]));
  if (l[5]) q = q * 0.9;
  if (S.stat.includes(l[1])) q = q * 0.95;
  if (S.tier && l.length > 6) q = q * S.tier[l[6]];
  if (S.streak && l.length > 8) q = q * (1 + S.streak * l[8]);
  if (S.lift && S.lift[l[1]]) q = q * (1 + S.lift[l[1]]);
  if (l.length > 9) q = q * l[9];
  return q;
}
// low = the 2.5 to 4 range of football, only for slips with double chance (S.lowf). Gives [how good, slip] or null.
function dpSearch(ms, n, S, usedM, usedP, lo, low) {
  const T = (low ? S.lowt : S.target)[n], hi = low ? S.low[1] : S.hi, c = [];
  ms.forEach((f, i) => { if (usedM.has(i)) return;
    for (const l of f.dp) if (!usedP.has(i + '|' + l[1]) && Math.abs(dpConf(l) - T) <= S.band && (Math.abs(l[2] - l[3]) <= S.gap || S.stat.length && !S.stat.includes(l[1]))) c.push([dpQuality(l, S) - 0.25 * Math.abs(dpConf(l) - T), i, l]); });
  c.sort((a, b) => b[0] - a[0]);
  const pool = [], pm = {}, pf = {};
  for (const [, i, l] of c) {
    if ((pm[i] || 0) >= 2 || (pf[l[1]] || 0) >= 5) continue;
    pool.push([i, l, dpConf(l), dpQuality(l, S)]); pm[i] = (pm[i] || 0) + 1; pf[l[1]] = (pf[l[1]] || 0) + 1;
    if (pool.length === S.pool) break;
  }
  let bestQ = 0, best = null; const pick = [];
  const go = (k, p, q) => {
    if (pick.length === n) { if (p <= 1 / lo && q > bestQ && (!low || pick.some(x => x[1][1] === S.lowf))) { bestQ = q; best = pick.slice(); } return; }
    for (let j = k; j < pool.length; j++) {
      const [i, l, cf, ql] = pool[j];
      if (p * cf < 1 / hi) continue;
      if (pick.some(x => x[0] === i) || pick.filter(x => x[1][1] === l[1]).length >= S.fam) continue;
      if (S.stat.includes(l[1]) && pick.some(x => S.stat.includes(x[1][1]))) continue;
      pick.push([i, l]); go(j + 1, p * cf, q * ql); pick.pop();
    }
  };
  go(0, 1, 1);
  return best && [bestQ, best];
}
function dpSlips(ms, size, S) {
  const out = [], usedM = new Set(), usedP = new Set();
  for (const n of size === 'Mix' ? S.mix : Array(S.n).fill(+size)) {
    const none = new Set(); let s = dpSearch(ms, n, S, usedM, usedP, S.aim) || dpSearch(ms, n, S, usedM, usedP, S.lo) || dpSearch(ms, n, S, none, usedP, S.aim) || dpSearch(ms, n, S, none, usedP, S.lo);
    if (S.low) { const b = dpSearch(ms, n, S, usedM, usedP, S.low[0], true) || (s ? null : dpSearch(ms, n, S, none, usedP, S.low[0], true)); if (b && (!s || b[0] > s[0])) s = b; }
    if (!s) continue;
    s = s[1]; out.push(s.sort((a, b) => a[0] - b[0]));
    for (const [i, l] of s) { usedM.add(i); usedP.add(i + '|' + l[1]); }
  }
  return out;
}
const dkey = k => 'd.' + k + '.' + deskData().name;
const dpName = f => f.fx || `${f.h} v ${f.a}`;
function dpFixtures() { const now = eatNow().toISOString().slice(0, 16);
  return deskData().fixtures.filter(f => f.dp && f.t.slice(0, 16) >= now).sort((a, b) => a.t < b.t ? -1 : a.t > b.t ? 1 : dpName(a) < dpName(b) ? -1 : dpName(a) > dpName(b) ? 1 : 0); }
function fillDaily() {
  const D = deskData(), days = {}, word = D.name === 'Basketball' ? 'games' : 'matches';
  dpFixtures().forEach(f => { const d = f.t.slice(0, 10); days[d] = (days[d] || 0) + 1; });
  const ds = Object.keys(days).filter(d => days[d] >= 3).sort();
  $('ddate').innerHTML = ds.map(d => { const dd = new Date(d + 'T00:00:00Z');
    return `<option value="${d}">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dd.getUTCDay()]} ${dd.getUTCDate()} ${MON[dd.getUTCMonth()]} (${days[d]} ${word})</option>`; }).join('');
  // a chosen day is kept for today only, so tomorrow opens on tomorrow's picks
  const want = store.get(dkey('date'), null); $('ddate').value = want && want.on === isoDay(eatNow()) && ds.includes(want.day) ? want.day : (ds[0] || '');
  $('dsize').value = String(store.get(dkey('size'), 'Mix'));
  fillDailyLeagues();
}
function fillDailyLeagues() {
  const day = $('ddate').value, off = store.get(dkey('off'), []), lgs = [...new Set(dpFixtures().filter(f => f.t.slice(0, 10) === day).map(f => f.lg))].sort();
  $('dleagues').innerHTML = lgs.map(l => `<button type="button" class="chip" aria-pressed="${!off.includes(l)}">${esc(l)}</button>`).join('');
  showDaily();
}
function showDaily() {
  const D = deskData(), S = D.dp, day = $('ddate').value, off = store.get(dkey('off'), []), word = D.name === 'Basketball' ? 'games' : 'matches';
  const ms = dpFixtures().filter(f => f.t.slice(0, 10) === day && !off.includes(f.lg));
  SH.dcount = dpFixtures().length;   // coming back to the app redraws the slips only when a match has started, so typed odds stay
  const slips = S && ms.length >= 3 ? dpSlips(ms, $('dsize').value, S) : [];
  SH.daily = slips.map(s => s.map(([i, l]) => [ms[i], l]));
  $('dwarn').textContent = !S ? 'Daily picks arrive with the next data update from your PC.' : !day ? `No day with at least 3 ${word} still to start in the next 7 days.` : slips.length ? '' :
    `No slip lands between ${S.low ? S.low[0] : S.lo} and ${S.hi} odds. Tick more leagues, choose Mix or pick another day.`;
  const [n1, n2] = D.mnames;
  $('dslips').innerHTML = SH.daily.map((s, n) => {
    const p = s.reduce((x, [, l]) => x * dpConf(l), 1), p1 = s.reduce((x, [, l]) => x * l[2], 1), p2 = s.reduce((x, [, l]) => x * l[3], 1);
    return `<article class="slip"><header><button type="button" class="icon sshare" data-n="${n}" aria-label="Share slip ${n + 1}" title="Share slip">${SHARE_SVG}</button>Slip ${n + 1} · ${s.length} picks · Odds <b>${odds(1 / p)}</b>` +
      `<div class="s2">Chance ${pct(p)}  ·  ${esc(n1)} ${pct(p1)}  ·  ${esc(n2)} ${pct(p2)}</div></header>` +
      s.map(([f, l]) => `<div class="dp"><span class="fx">${esc(dpName(f))}</span><span class="od">${odds(1 / dpConf(l))}</span><span class="sel">${esc(l[0])}</span><span class="pc">${pct(dpConf(l))}</span>` +
        `<span class="when">${f.t.slice(11, 16)} EAT · ${esc(f.lg)} · ${esc(S.fams[l[1]])}${l[4] ? ` · Book ${odds(l[4])}` : ''}${S.strats && l[6] ? ` · <b>${esc(S.strats[l[6]])}</b>` : ''}</span></div>`).join('') +
      `<footer data-conf="${p}"><label class="sp">SportyBet total odds <input type="number" step="0.01" min="1.01" inputmode="decimal"></label><div class="res"></div></footer></article>`;
  }).join('');
  $('dnote').textContent = S ? `Odds are the models' fair odds, multiplied, one pick per ${word === 'games' ? 'game' : 'match'}. SportyBet's total usually comes out lower because of its margin, so type it in to see your edge. A slip at ${S.lo} to ${S.hi} still loses about three times in four${S.low ? `, and one at ${S.low[0]} to ${S.low[1]} about two times in three` : ''}. Nothing here is a lock.${S.note ? ' ' + S.note : ''}` : '';
}
function dailyText(n) {
  const s = (SH.daily || [])[n]; if (!s) return null;
  const p = s.reduce((x, [, l]) => x * dpConf(l), 1);
  return [`${deskData().name} daily picks, slip ${n + 1}: ${s.length} picks, fair odds ${odds(1 / p)}, chance ${pct(p)}`,
    ...s.map(([f, l], i) => `${i + 1}. ${dpName(f)} (${f.lg}, ${whenTxt(f.t)}): ${l[0]}  ${odds(1 / dpConf(l))}`)].join('\n');
}
$('dslips').addEventListener('input', e => { const ft = e.target.closest('footer'); if (!ft) return;
  const v = parseFloat(e.target.value), edge = +ft.dataset.conf * v - 1, S = deskData().dp, lo = S.low && 1 / +ft.dataset.conf < S.lo ? S.low[0] : S.lo;
  ft.querySelector('.res').innerHTML = v > 1 ? `Edge <b class="${edge > 0 ? 'up' : 'down'}">${sgn(edge)}</b>${v < lo ? `  ·  below ${lo}` : ''}` : ''; });
$('dslips').addEventListener('click', e => { const b = e.target.closest('.sshare'); if (b) shareText(dailyText(+b.dataset.n), 'Daily picks slip ' + (+b.dataset.n + 1)); });
$('ddate').addEventListener('change', () => { store.set(dkey('date'), { on: isoDay(eatNow()), day: $('ddate').value }); fillDailyLeagues(); });
$('dsize').addEventListener('change', () => { store.set(dkey('size'), $('dsize').value); showDaily(); });
// leagues hidden on other days stay as they were
function saveDailyLeagues() { const chips = [...document.querySelectorAll('#dleagues .chip')], here = chips.map(c => c.textContent);
  store.set(dkey('off'), [...store.get(dkey('off'), []).filter(l => !here.includes(l)), ...chips.filter(c => c.getAttribute('aria-pressed') !== 'true').map(c => c.textContent)]); showDaily(); }
$('dleagues').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true')); saveDailyLeagues(); });
for (const [id, on] of [['dlgall', true], ['dlgnone', false]]) $(id).addEventListener('click', () => { document.querySelectorAll('#dleagues .chip').forEach(c => c.setAttribute('aria-pressed', String(on))); saveDailyLeagues(); });

// ---------------- Share: the phone's share sheet (WhatsApp, Telegram, SMS...) or copy to clipboard ----------------
const SH = {}, APP_URL = 'https://edm8529.github.io/punter-desk/';
const SHARE_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11A2.99 2.99 0 0 0 21 5a3 3 0 1 0-5.91.7L8.04 9.81A3 3 0 1 0 6 15c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65A2.92 2.92 0 1 0 18 16.08z"/></svg>';
function whenTxt(iso) { const [d, t] = iso.split('T'), dd = new Date(d + 'T00:00:00Z');
  return `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][dd.getUTCDay()]} ${dd.getUTCDate()} ${MON[dd.getUTCMonth()]}${t && t !== '00:00' ? ' ' + t.slice(0, 5) + ' EAT' : ''}`; }
function slipText(n) {
  const s = (SH.slips || [])[n]; if (!s) return null;
  const pd = s.ms.reduce((p, m) => p * m[1].pd, 1), pe = s.ms.reduce((p, m) => p * m[1].pe, 1), conf = (pd + pe) / 2;
  const out = [`3-${bbBall() ? 'game basketball' : 'match'} bet builder, slip ${n + 1}: ${bbBall() ? 'fair odds' : 'odds'} ${odds(s.o)}, chance ${(conf * 100).toFixed(1)}%`];
  s.ms.forEach(([f, b], m) => { out.push('', `${m + 1}. ${bbName(f)} (${f.lg}, ${whenTxt(f.t)}): Bet Builder ${odds(b.odds)}`);
    b.legs.forEach(l => out.push(`   - ${l[0]}  ${pct(bbConf(l))}`)); });
  return out.join('\n');
}
function toast(msg) { const t = $('toast'); (document.querySelector('dialog[open]') || document.querySelector('main')).appendChild(t);   // inside the codes or chat screen while it is open, or it would sit behind it
  t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 2500); }
async function shareText(text, title, addLink = true) {
  if (!text) { toast('Nothing to share on this screen yet.'); return; }
  const body = addLink ? text + '\n\n' + APP_NAME + ': ' + APP_URL : text;
  if (navigator.share) { try { await navigator.share({ title, text: body }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(body); toast('Copied. Paste it into any chat.'); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = body; (document.querySelector('dialog[open]') || document.body).appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Copied. Paste it into any chat.'); } catch (_) { toast('Sharing is not available on this browser.'); } ta.remove(); }
}
// The share button at the top sends the app itself; each slip has its own share button for its picks.
$('share').addEventListener('click', () => shareText(APP_NAME + ': free football and basketball predictions on your phone.\nOpen this link, then choose "Add to Home screen" to install the app:\n' + APP_URL, APP_NAME, false));
$('bslips').addEventListener('click', e => { const b = e.target.closest('.sshare'); if (b) shareText(slipText(+b.dataset.n), 'Bet builder slip ' + (+b.dataset.n + 1)); });

// ---------------- Bet slip codes: posted by the owner, seen by everyone who opens the app ----------------
// The list is one file, codes.json, on its own branch "codes" of the app's GitHub repository, so the PC's hourly publish (branch main) never touches it.
// Everyone reads it from GitHub's public file address (up to 5 minutes old). Posting needs the owner's GitHub key, which is only in this phone's storage.
const BOOKS = { SportyBet: 'sportybet.com', betPawa: 'betpawa.com' };
const REPO = 'EDM8529/punter-desk', API = `https://api.github.com/repos/${REPO}/`;
let cbook = store.get('codebook', 'SportyBet'), codes = store.get('codes', []), gone = null, cbusy = false;   // gone = the code just deleted, for Undo
const goodCodes = L => (Array.isArray(L) ? L : []).filter(c => c && BOOKS[c.book] && c.code && c.at).map(c => ({ book: c.book, code: String(c.code), odds: String(c.odds || ''), note: String(c.note || ''), at: String(c.at) }));
async function gh(path, method, body) {
  const r = await fetch(API + path, { method: method || 'GET', cache: 'no-store', headers: { Authorization: 'Bearer ' + store.get('codekey', ''), Accept: 'application/vnd.github+json' }, body: body && JSON.stringify(body) });
  if (!r.ok) throw Object.assign(new Error('GitHub ' + r.status), { status: r.status }); return r.json();
}
async function readCodes() {
  let L;
  if (store.get('codekey', '')) {
    try { const f = await gh('contents/codes.json?ref=codes'); L = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(f.content.replace(/\s/g, '')), c => c.charCodeAt(0)))); }
    catch (e) { if (e.status !== 404) throw e; L = []; }
  } else {
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/codes/codes.json`, { cache: 'no-cache' });
    if (!r.ok && r.status !== 404) throw new Error('codes ' + r.status); L = r.ok ? await r.json() : [];
  }
  codes = goodCodes(L); store.set('codes', codes);
}
// change(list) gives the new list. It starts from the newest published list and replaces the branch with one fresh commit, so deleted codes leave no history on it.
async function writeCodes(change) {
  await readCodes(); const L = change(codes.slice()).slice(0, 50);
  const t = await gh('git/trees', 'POST', { tree: [{ path: 'codes.json', mode: '100644', type: 'blob', content: JSON.stringify(L) }] });
  const c = await gh('git/commits', 'POST', { message: 'Bet slip codes', tree: t.sha, parents: [] });
  try { await gh('git/refs/heads/codes', 'PATCH', { sha: c.sha, force: true }); }
  catch (e) { if (e.status !== 422 && e.status !== 404) throw e; await gh('git/refs', 'POST', { ref: 'refs/heads/codes', sha: c.sha }); }   // first time: the branch does not exist yet
  codes = L; store.set('codes', L);
}
const whyNot = e => e.status === 401 ? 'GitHub did not accept the key. It may have expired. Remove it and set it up again.' : e.status === 403 || e.status === 404 ? 'The key cannot post to punter-desk. Make a new one and pick punter-desk under Repository access.' : 'Not posted. Check your connection and try again.';
async function changeCodes(change, done) {                              // true when it was published
  if (cbusy) return false; cbusy = true; showCodes();
  try { await writeCodes(change); toast(done); return true; } catch (e) { toast(whyNot(e)); return false; } finally { cbusy = false; showCodes(); }
}
// a code whose slip is under My slips shows that slip's real total, worked out from its selections, instead of the typed one
const codeOdds = c => { const s = slipOf(c); return s && !s.partial && s.legs.every(l => +l.o > 1) ? odds(s.legs.reduce((p, l) => p * l.o, 1)) : c.odds; };
// The list on top holds the codes that can still be used: the posted ones (n = place in the posted list) and those of open slips under My slips, which the owner need not type.
// Once every match of a slip has ended, its code moves down to that slip.
const ended = s => s.legs.every(l => !l.live && (RES[l.r] || l.sc)), slipOf = c => mine.find(s => s.code === c.code && s.book === c.book);
const allCodes = () => [...mine.filter(s => s.code && BOOKS[s.book] && !ended(s) && !codes.some(same(s))).map(s => ({ book: s.book, code: s.code, odds: '', note: '', at: s.at, n: -1 })),
  ...codes.map((c, n) => ({ ...c, n })).filter(c => { const s = slipOf(c); return !s || !ended(s); })];
const codeText = c => [`${c.book} bet slip code: ${c.code}`, codeOdds(c) ? `Total odds: ${codeOdds(c)}` : '', c.note, `Enter the code on ${BOOKS[c.book]} to load the slip.`].filter(Boolean).join('\n');
const COPY_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z"/></svg>';
const BIN_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>';
function showCodes() {
  const list = allCodes();
  const own = !!store.get('codekey', ''), off = cbusy ? ' disabled' : '';
  document.querySelectorAll('.cbook button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.book === cbook)));
  $('cinfo').textContent = own ? 'Everyone who opens the app sees the codes you post, within about 5 minutes.' : list.length ? 'Copy a code and enter it at the bookmaker to load the slip.' : 'No open codes right now.';
  $('cform').hidden = !own; $('cforget').hidden = !own; if (own) $('ckey').hidden = true;
  $('cpost').disabled = cbusy; $('cpost').textContent = cbusy ? 'Posting…' : 'Post code';
  $('clist').innerHTML = list.map((c, i) => `<div class="card ccard"><div class="cbody"><span class="when">${esc(c.book)} · ${esc(whenTxt(c.at))}</span><b class="ccode">${esc(c.code)}</b>` +
    `${codeOdds(c) ? `<span class="when">Total odds ${esc(codeOdds(c))}</span>` : ''}${c.note ? `<span>${esc(c.note)}</span>` : ''}</div>` +
    `<div class="cacts"><button class="icon" data-act="share" data-i="${i}" aria-label="Share ${esc(c.code)}">${SHARE_SVG}</button><button class="icon" data-act="copy" data-i="${i}" aria-label="Copy ${esc(c.code)}">${COPY_SVG}</button>` +
    `${own && c.n >= 0 ? `<button class="icon" data-act="del" data-i="${i}" aria-label="Delete ${esc(c.code)}"${off}>${BIN_SVG}</button>` : ''}</div></div>`).join('') + (own && gone ? `<button id="cundo" type="button" class="link"${off}>Undo delete</button>` : '');
  $('call').hidden = list.length < 2;
}
const cdlg = $('cdlg'), same = a => b => a.book === b.book && a.code === b.code;
$('cmake').href = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({ name: 'Punter desk slip codes', target_name: 'EDM8529', expires_in: '366', contents: 'write' });
$('codes').addEventListener('click', () => { gone = null; $('ckey').hidden = true; showCodes(); showMine(); cdlg.showModal(); readMine().then(readLive); history.pushState({ codes: 1 }, '');
  readCodes().then(() => { if (!cbusy) showCodes(); }).catch(() => toast('Could not check for new codes. These are the last ones seen.')); });
$('cclose').addEventListener('click', () => cdlg.close());
cdlg.addEventListener('close', () => { if (history.state && history.state.codes) history.back(); });
window.addEventListener('popstate', () => { if (cdlg.open) cdlg.close(); });     // the phone's back button closes the screen, not the app
document.querySelector('.cbook').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cbook = b.dataset.book; store.set('codebook', cbook); showCodes(); });
let taps = [];                                                                    // the owner's way in: five quick taps on the title open the key form
$('ctitle').addEventListener('click', () => { const n = Date.now(); taps = [...taps.filter(t => n - t < 3000), n]; if (taps.length < 5 || store.get('codekey', '')) return;
  taps = []; $('ckey').hidden = false; showCodes(); $('ckey').scrollIntoView(); });
$('ckey').addEventListener('submit', async e => { e.preventDefault(); const k = $('ctok').value.trim();
  if (!k.startsWith('github_pat_')) { toast('That is not the right key. It starts with github_pat_'); return; }
  store.set('codekey', k); if (await changeCodes(L => L, 'Ready. You can post codes now.')) $('ctok').value = '';
  else { store.set('codekey', ''); $('ckey').hidden = false; showCodes(); } });   // a key that cannot post is not kept
$('cforget').addEventListener('click', () => { store.set('codekey', ''); gone = null; showCodes(); toast('Key removed. Posted codes stay up.'); });
$('cform').addEventListener('submit', async e => { e.preventDefault();
  const code = $('ccode').value.replace(/\s+/g, ''); if (!code) { toast('Type the slip code first.'); return; }
  const c = { book: cbook, code, odds: $('codds').value.trim(), note: $('cnote').value.trim(), at: eatNow().toISOString().slice(0, 16) };
  if (codes.some(same(c))) { toast('That code is already in the list.'); return; }
  document.activeElement.blur(); if (await changeCodes(L => [c, ...L.filter(x => !same(c)(x))], 'Code posted.')) { gone = null; $('cform').reset(); showCodes(); } });
$('clist').addEventListener('click', async e => {
  if (e.target.closest('#cundo')) { const g = gone; if (await changeCodes(L => { L.splice(g.i, 0, g.c); return L; }, 'Code posted again.')) { gone = null; showCodes(); } return; }
  const b = e.target.closest('[data-act]'); if (!b) return; const c = allCodes()[+b.dataset.i]; if (!c) return; const i = c.n, posted = codes[i];
  if (b.dataset.act === 'share') shareText(codeText(c), c.book + ' bet slip code');
  else if (b.dataset.act === 'copy') { try { await navigator.clipboard.writeText(c.code); toast('Code copied.'); } catch (_) { toast('Copying is not available on this browser.'); } }
  else if (await changeCodes(L => L.filter(x => !same(c)(x)), 'Code removed.')) { gone = { i, c: posted }; showCodes(); } });
$('call').addEventListener('click', () => shareText(allCodes().map(codeText).join('\n\n'), 'Bet slip codes'));

// ---------------- My slips: the owner's own bets, typed in from slip photos and settled on the PC (App\bet_slips.py writes slips.json) ----------------
// The newest 10 are shown with their win rate, slips with matches to come first; older ones go to the archive. The file holds no stakes or winnings.
const MINE = 10, RES = { won: 'Won', lost: 'Lost', void: 'Void' };
let posted = store.get('mine', []), mine = posted, games = {}, livet = 0;          // posted = as the PC wrote it, mine = the same with the live scores filled in
// Live scores: while this screen is open the phone itself asks ESPN about the matches being played, so a selection gets its mark without waiting for the PC.
// Only goals or points are counted here; corners, cards and football halves that are over wait for the PC.
const liveUrl = e => { const [sp, lg, id] = e.split('/'); return `https://site.api.espn.com/apis/site/v2/sports/${sp}/${lg}/scoreboard/${id}`; };
const toCheck = () => [...new Set(posted.flatMap(s => s.legs).filter(l => { const h = (eatNow() - new Date(l.t + 'Z')) / 36e5; return l.e && !l.sc && !l.e.startsWith('livescore/') && h >= 0 && h < 120; }).map(l => l.e))].filter(e => !(games[e] && games[e].done));
function readGame(d, e) {
  const c = d.competitions[0], st = d.status || c.status, side = k => c.competitors.find(x => x.homeAway === k), h = side('home'), a = side('away'), t = st.type;
  if (t.state === 'pre' || !h || !a || !/^\d+$/.test(h.score) || !/^\d+$/.test(a.score)) return null;
  const parts = x => (x.linescores || []).map(p => +(p.displayValue || p.value) || 0);
  return { soccer: e.startsWith('soccer/'), name: t.name, done: !!t.completed, period: st.period, half: t.name === 'STATUS_HALFTIME', off: !t.completed && t.state === 'post', score: [+h.score, +a.score], parts: [parts(h), parts(a)],
    now: t.name === 'STATUS_HALFTIME' ? 'Half-time' : t.shortDetail || st.displayClock || '' };
}
function tally(rule, g) {                                                         // [home, away, finished?] of what the rule counts, or null when the phone cannot know it
  const p = rule.part, over = g.done || g.half && p === '1h';
  if (rule.on || g.off) return null;
  if (g.soccer) {                                                                 // bets count 90 minutes
    if (p === '1h') return g.half || !g.done && g.period === 1 ? [...g.score, over] : null;
    return p || (g.done ? g.name !== 'STATUS_FULL_TIME' : g.period > 2) ? null : [...g.score, over];
  }
  if (!p) return [...g.score, over];
  const [a, b] = { '1h': [0, 2], '2h': [2, 4], reg: [0, 4] }[p] || [0, 0]; if (!b || g.parts.some(x => x.length > 4 && x.length < g.period) || !g.parts[0].length) return null;
  return [...g.parts.map(x => x.slice(a, b).reduce((m, n) => m + n, 0)), over || g.period > b];
}
function judge(rule, g) {                                                         // same rules as bet_slips.py, plus what is certain before the end: a total passed, both teams scored
  const v = rule && g && tally(rule, g); if (!v) return null; const [h, a, end] = v, t = rule.type, k = rule.pick, line = +(rule.line || 0);
  if (t === 'total') { const n = rule.team === 'H' ? h : rule.team === 'A' ? a : h + a; if (line * 2 % 1) return null;
    if (n > line) return k === 'over' ? 'won' : 'lost'; return !end ? null : n === line ? 'void' : k === 'over' ? 'lost' : 'won'; }
  if (t === 'btts') return h && a ? (k === 'yes' ? 'won' : 'lost') : !end ? null : k === 'yes' ? 'lost' : 'won';
  if (!end) return null;
  if (t === '1x2') return k === (h > a ? 'H' : a > h ? 'A' : 'D') ? 'won' : 'lost';
  if (t === 'dc') return k.includes(h > a ? '1' : a > h ? '2' : 'X') ? 'won' : 'lost';
  if (t !== 'dnb' && t !== 'hcap' || line * 2 % 1) return null;
  const d = (k === 'H' ? h - a : a - h) + (t === 'hcap' ? line : 0); return d > 0 ? 'won' : d < 0 ? 'lost' : 'void';
}
const joined = rs => rs.includes('lost') ? 'lost' : !rs.length || rs.some(r => !r) ? null : rs.includes('won') ? 'won' : 'void';
function withLive(s) {
  const legs = s.legs.map(l => { const g = l.e && !l.sc && games[l.e]; if (!g || g.off) return l;
    const n = { ...l }; if (l.sub) n.sub = l.sub.map(x => ({ ...x, r: x.r || judge(x.rule, g) }));
    n.r = l.r || (l.sub ? joined(n.sub.map(x => x.r)) : judge(l.rule, g));
    if (g.done) n.sc = g.score.join('-'); else { n.live = true; n.now = g.now + ' · ' + g.score.join('-'); } return n; });
  let r = joined(legs.map(l => l.live ? null : l.r)); if (s.partial && r !== 'lost') r = null;   // the slip itself is called only on finished matches
  return { ...s, legs, r: s.r || r };
}
async function readLive() {
  clearTimeout(livet); if (!cdlg.open) return;
  const es = document.hidden ? [] : toCheck();
  await Promise.all(es.map(async e => { try { const r = await fetch(liveUrl(e), { cache: 'no-store', credentials: 'omit' }); if (r.ok) { const g = readGame(await r.json(), e); if (g) games[e] = g; } } catch (_) { /* the last score stays */ } }));
  if (es.length) { mine = posted.map(withLive); showMine(); if (!cbusy) showCodes(); }
  clearTimeout(livet); if (cdlg.open) livet = setTimeout(readLive, 45000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && cdlg.open) readLive(); });
async function readMine() {
  try { const r = await fetch('slips.json', { cache: 'no-cache' }); if (!r.ok && r.status !== 404) throw new Error('slips ' + r.status);
    posted = r.ok ? ((await r.json()).slips || []) : []; store.set('mine', posted); mine = posted.map(withLive); showMine(); if (!cbusy) showCodes(); } catch (e) { /* offline: the last copy stays */ }
}
const svg = d => `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
const MARK = { won: svg('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-2 15-5-5 1.4-1.4L10 14.2l7.6-7.6L19 8l-9 9z'),
  lost: svg('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm5 13.6L15.6 17 12 13.4 8.4 17 7 15.6l3.6-3.6L7 8.4 8.4 7l3.6 3.6L15.6 7 17 8.4 13.4 12l3.6 3.6z'),
  void: svg('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm5 11H7v-2h10v2z'), '': svg('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7V7z') };
const mark = r => `<span class="mk ${RES[r] ? r : ''}" role="img" aria-label="${RES[r] || 'Not finished yet'}">${MARK[RES[r] ? r : '']}</span>`;
function mineCard(s) {
  const tot = s.legs.reduce((p, l) => p * (l.r === 'void' ? 1 : +l.o || 1), 1), priced = !s.partial && s.legs.every(l => +l.o > 1);     // a void selection counts as odds 1, as at the bookmaker
  return `<article class="slip mslip"><header><span class="mres ${RES[s.r] ? s.r : ''}">${RES[s.r] || 'Running'}</span><b>${priced ? 'Total odds ' + odds(tot) : esc(s.book || 'Slip')}</b>` +
    `${s.code ? `<div class="mcode">Code <b>${esc(s.code)}</b></div>` : ''}<div class="s2">${esc(s.book || '')} · ${s.partial ? 'first ' : ''}${s.legs.length} selection${s.legs.length === 1 ? '' : 's'}${s.partial ? ', more to be added' : ''} · posted ${esc(fmtDT(s.at))}</div></header>` +
    s.legs.map(l => `<div class="mleg">${mark(l.r)}<div class="mb"><div class="mtop"><b>${esc(l.s)}</b><b>${+l.o > 1 ? odds(+l.o) : ''}</b></div>` +
      `${l.m ? `<div class="when">${esc(l.m)}</div>` : ''}${(l.sub || []).map(x => `<div class="msub">${mark(x.r)}<span>${esc(x.s)}${x.m ? ` <span class="when">${esc(x.m)}</span>` : ''}</span></div>`).join('')}` +
      `<div>${esc(l.fx)}</div>${l.live ? `<div class="mlive">Live ${esc(l.now)}</div>` : ''}<div class="when">${[l.lg, l.live ? '' : l.sc ? 'Final ' + l.sc : l.t && whenTxt(l.t)].filter(Boolean).map(esc).join(' · ')}</div></div></div>`).join('') + '</article>';
}
function showMine() {
  const top = mine.slice(0, MINE).sort((a, b) => ended(a) - ended(b)), old = mine.slice(MINE), n = k => top.filter(s => s.r === k).length, won = n('won'), lost = n('lost'), run = top.filter(s => !RES[s.r]).length;
  $('mrate').hidden = !top.length;
  $('mrate').innerHTML = `<div><span>Win rate</span><span class="when">${top.length < MINE ? `Last ${MINE} slips (${top.length} posted so far)` : `Last ${MINE} slips`}</span></div><b>${won + lost ? pct(won / (won + lost)) : '–'}</b>` +
    `<div class="mcount">${[`${won} won`, `${lost} lost`, run ? `${run} running` : '', n('void') ? `${n('void')} void` : ''].filter(Boolean).join(' · ')}</div>`;
  $('mlist').innerHTML = top.length ? top.map(mineCard).join('') : '<p class="muted">No slips posted yet.</p>';
  $('marc').hidden = !old.length; $('marcs').textContent = `Archive (${old.length} older slip${old.length === 1 ? '' : 's'})`; $('marcl').innerHTML = old.map(mineCard).join('');
}

// ---------------- Community chat: anyone with a username can post, everyone sees the newest 20 ----------------
// The comments live in a Google Sheet in the owner's account; CHAT is the address of the small Google script in front of it (App\Community chat script.txt).
// The address is public by design. The script itself checks length, usernames, speed and the owner code, and archives everything after the newest 20.
const CHAT = 'https://script.google.com/macros/s/AKfycbw2VFypsuM4Q5DFzUvgo39_qQPDPcxBS-4Ah55niLWBmaFuCp_RXcAaVFkwAxJqYRzvQw/exec';   // empty = the chat button stays hidden
const CHAT_MAX = 120, hdlg = $('hdlg');
let hmsgs = store.get('chat', []), hbusy = false, hedit = false, hstate = '', hseq = 0;
const goodMsgs = L => (Array.isArray(L) ? L : []).filter(c => c && c.id && c.user && c.text && c.at).slice(0, 20).map(c => ({ id: String(c.id), user: String(c.user), text: String(c.text), at: String(c.at) }));
const CHAT_WHY = { taken: 'That username is taken. Try another one.', name: 'Use 3 to 20 letters or numbers, no spaces.', names: 'This phone already has 3 usernames. Use one of those.', user: 'Create your username again, then post.',
  text: 'Write a comment of up to 120 characters.', link: 'Links are not allowed in the chat.', wait: 'Wait a few seconds before you post again.', busy: 'The chat is busy. Try again in a minute.', blocked: 'You can no longer post in this chat.', owner: 'That owner code is not right.' };
function chatKey() {                                                          // a random key that only this phone has; it proves the username is this phone's
  let k = store.get('chatkey', ''); if (!k) { k = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('chatkey', k); } return k;
}
async function chat(body) {
  const stop = new AbortController(), h = setTimeout(() => stop.abort(), 30000);
  try {                                                                       // a plain text body, because Google does not answer the check a browser makes before sending JSON
    const r = await fetch(CHAT, { method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'omit', signal: stop.signal, body: body && JSON.stringify(body) });
    if (!r.ok) throw new Error('chat ' + r.status); const d = await r.json();
    if (!d.ok) throw Object.assign(new Error('chat'), { why: d.why });
    return d;
  } finally { clearTimeout(h); }
}
function takeList(d) { if (d.list) { hmsgs = goodMsgs(d.list); store.set('chat', hmsgs); hstate = 'ok'; } }
async function readChat() {
  if (hbusy) return; const n = ++hseq; let d = null;
  try { d = await chat(); } catch (e) {}
  if (n !== hseq) return;                                                     // something was posted meanwhile, so this older list is dropped
  if (d) takeList(d); else hstate = 'off'; showChat();
}
function showChat() {
  const me = store.get('chatname', ''), own = !!store.get('chatowner', ''), naming = !me || hedit;
  $('hname').hidden = !naming; $('hform').hidden = naming; $('hme').textContent = me; $('hkey').hidden = own || $('hkey').hidden;
  $('hsave').disabled = $('hpost').disabled = hbusy; $('hsave').textContent = hbusy ? 'Checking…' : me ? 'Save username' : 'Create username'; $('hpost').textContent = hbusy ? 'Posting…' : 'Post comment';
  $('hown').hidden = !own;
  $('hinfo').textContent = hstate === 'off' ? 'Could not load new comments. Check your connection.' : hmsgs.length ? '' : hstate === 'ok' ? 'No comments yet. Write the first one.' : 'Loading comments…';
  $('hlist').innerHTML = hmsgs.map(c => `<div class="card ccard"><div class="cbody"><span class="when"><b>${esc(c.user)}</b> · ${esc(whenTxt(c.at))}</span><span>${esc(c.text)}</span></div>` +
    `${own ? `<div class="cacts"><button class="icon" data-id="${esc(c.id)}" aria-label="Remove comment by ${esc(c.user)}"${hbusy ? ' disabled' : ''}>${BIN_SVG}</button></div>` : ''}</div>`).join('');
}
async function chatDo(body, done) {                                           // the answer, or null when it did not work
  if (hbusy) return null; hbusy = true; hseq++; showChat();
  try { const d = await chat(body); takeList(d); toast(done); return d; }
  catch (e) { if (e.why === 'user') { store.set('chatname', ''); } toast(CHAT_WHY[e.why] || 'That did not go through. Check your connection and try again.'); return null; }
  finally { hbusy = false; showChat(); }
}
const countChat = () => { $('hcount').textContent = `${$('htext').value.length} of ${CHAT_MAX}`; };
$('chat').hidden = !CHAT;
$('chat').addEventListener('click', () => { hedit = false; $('hkey').hidden = true; showChat(); countChat(); hdlg.showModal(); history.pushState({ chat: 1 }, ''); readChat(); });
$('hclose').addEventListener('click', () => hdlg.close());
hdlg.addEventListener('close', () => { if (history.state && history.state.chat) history.back(); });
window.addEventListener('popstate', () => { if (hdlg.open) hdlg.close(); });
setInterval(() => { if (hdlg.open && !document.hidden) readChat(); }, 30000);   // new comments appear while the screen is open
$('htext').addEventListener('input', countChat);
$('hchange').addEventListener('click', () => { hedit = true; showChat(); $('huser').value = store.get('chatname', ''); $('huser').focus(); });
$('hname').addEventListener('submit', async e => { e.preventDefault(); const user = $('huser').value.trim();
  if (!/^[A-Za-z0-9_.-]{3,20}$/.test(user)) { toast(CHAT_WHY.name); return; }
  const d = await chatDo({ do: 'name', user, key: chatKey() }, 'Username saved.');
  if (d) { store.set('chatname', d.user); hedit = false; showChat(); $('htext').focus(); } });
$('hform').addEventListener('submit', async e => { e.preventDefault(); const text = $('htext').value.replace(/\s+/g, ' ').trim();
  if (!text) { toast('Write a comment first.'); return; }
  if (await chatDo({ do: 'post', user: store.get('chatname', ''), key: chatKey(), text }, 'Comment posted.')) { $('hform').reset(); countChat(); document.activeElement.blur(); } });
$('hown').addEventListener('click', () => { store.set('chatowner', ''); showChat(); });
let htaps = [];                                                               // the owner's way in, as on the codes screen: five quick taps on the title
$('htitle').addEventListener('click', () => { const n = Date.now(); htaps = [...htaps.filter(t => n - t < 3000), n]; if (htaps.length < 5 || store.get('chatowner', '')) return;
  htaps = []; $('hkey').hidden = false; showChat(); $('hkey').scrollIntoView(); });
$('hkey').addEventListener('submit', async e => { e.preventDefault(); const owner = $('hcode').value.trim();
  if (await chatDo({ do: 'remove', owner }, 'Ready. Tap the bin to remove a comment.')) { store.set('chatowner', owner); $('hcode').value = ''; showChat(); } });
$('hlist').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) chatDo({ do: 'remove', owner: store.get('chatowner', ''), id: b.dataset.id }, 'Comment removed.'); });

// ---------------- App usage: anonymous visit counts for the owner's dashboards ----------------
// Sends a random number for this phone, the kind of device, time on screen, and which screens and leagues were opened. Never names, chat usernames, picks or bets.
// They go to the same Google script as the chat (App\Community chat script.txt), which keeps only a scrambled form of the number. Nothing is sent from a copy of the page elsewhere.
const USE_ON = !!CHAT && location.hostname === 'edm8529.github.io' && !navigator.webdriver;
const USE_VIEW = { dash: 'Dashboard' /* counted under the old name of Match Predictions, so the counts stay together */, wild: 'Wild Card', daily: 'Daily picks', bb: 'Bet builder' };
const useHex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const use = { visit: '', opened: new Set(), leagues: new Set(), ms: 0, since: 0, left: 0, sent: '' };
function useNote() { use.opened.add(USE_VIEW[view] || 'Dashboard').add(desk ? 'Basketball' : 'Football'); }
function useSend() {
  if (!USE_ON || !use.visit) return;
  let phone = store.get('useid', ''); if (!/^[0-9a-f]{32}$/.test(phone)) { phone = useHex(16); store.set('useid', phone); if (store.get('useid', '') !== phone) return; }   // storage is off: it would look like a new person each time
  const ua = navigator.userAgent, body = JSON.stringify({ do: 'visit', phone, visit: use.visit, opened: [...use.opened], leagues: [...use.leagues],
    device: /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPhone' : /Windows|Macintosh|Linux|CrOS/.test(ua) ? 'Computer' : 'Other',
    installed: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, owner: !!(store.get('codekey', '') || store.get('chatowner', '')),
    secs: Math.round((use.ms + (use.since ? Date.now() - use.since : 0)) / 1000) });
  if (body === use.sent) return; use.sent = body;
  fetch(CHAT, { method: 'POST', credentials: 'omit', keepalive: true, body }).catch(() => { use.sent = ''; });
}
function useStart() {                                                         // coming back within 30 minutes carries on the same visit
  if (use.since) return; const n = Date.now();
  if (!use.visit || n - use.left > 30 * 60e3) { use.visit = useHex(8); use.opened.clear(); use.leagues.clear(); use.ms = 0; use.sent = ''; useNote(); setTimeout(() => { if (!document.hidden) useSend(); }, 4000); }
  use.since = n;
}
function useStop() { if (!use.since) return; use.left = Date.now(); use.ms += use.left - use.since; use.since = 0; useSend(); }
if (USE_ON) {
  if (!document.hidden) useStart();
  document.addEventListener('visibilitychange', () => { if (document.hidden) useStop(); else useStart(); });
  window.addEventListener('pagehide', useStop); window.addEventListener('pageshow', () => { if (!document.hidden) useStart(); });
  document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; useNote();
    if (b.id === 'codes') use.opened.add('Bet slip codes'); else if (b.id === 'chat') use.opened.add('Community chat');
    else if (b.dataset.act === 'copy') use.opened.add('Code copied'); else if (b.id === 'share' || b.id === 'call' || b.dataset.act === 'share' || /\bsshare\b/.test(b.className)) use.opened.add('Shared'); });
  for (const id of ['league', 'fixture']) $(id).addEventListener('change', () => { if (use.leagues.size < 8) use.leagues.add($('league').value); });
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
load(false);
