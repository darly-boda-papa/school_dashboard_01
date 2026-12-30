/* 우리 동네 학교: 화면 로직 */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => n.toLocaleString('ko-KR');

  const LEVELS = [
    { name: '초등학교', short: '초' }, { name: '중학교', short: '중' }, { name: '고등학교', short: '고' },
    { name: '특수학교', short: '특' }, { name: '기타', short: '기' },
  ];
  const COEDU = ['남녀공학', '남학교', '여학교'];
  const ENTRY = ['', '전기', '후기', '전기·후기'];
  const DAYTIME = ['주간', '야간', '주간·야간'];
  const ALLERGY = ['', '난류', '우유', '메밀', '땅콩', '대두', '밀', '고등어', '게', '새우', '돼지고기', '복숭아', '토마토', '아황산류', '호두', '닭고기', '쇠고기', '오징어', '조개류', '잣'];
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];

  /* ---------- 데이터 ---------- */
  const { rows, dict, date: dataDate, posDate } = window.SCHOOL_DATA;
  const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const todayYmd = NEIS.ymd(new Date());
  const schools = rows.map((r) => ({
    id: [r[0], r[1], r[2]].join('|'), edu: r[0], code: r[1], name: r[2], level: r[3],
    sido: dict.sido[r[4]], sgg: dict.sgg[r[5]], kind: dict.kind[r[6]] || '기타 학교', found: dict.found[r[7]], coedu: r[8],
    hs: dict.hs[r[9]], spec: dict.spec[r[10]], entry: r[11], daytime: r[12],
    addr: r[13], dong: r[14], tel: r[15], home: r[16], org: dict.org[r[17]], fond: r[18], open: r[19],
    pos: r[20] ? [r[20], r[21]] : null,
    planned: r[2].startsWith('(가칭)') || r[18] > todayYmd,
    hay: (r[2] + ' ' + r[13] + ' ' + r[14]).toLowerCase(),
  }));
  const byId = new Map(schools.map((s) => [s.id, s]));

  /* ---------- 저장소 ---------- */
  const store = {
    get(k, fallback) { try { return JSON.parse(localStorage.getItem('school.' + k)) ?? fallback; } catch (e) { return fallback; } },
    set(k, v) { try { localStorage.setItem('school.' + k, JSON.stringify(v)); } catch (e) { toast('브라우저 저장 공간을 쓸 수 없어 저장하지 못했습니다.'); } },
  };
  let kids = store.get('kids', []).filter((k) => byId.has(k.sid));
  let compare = store.get('compare', []).filter((id) => byId.has(id));
  let viewAlg = store.get('allergy', []);

  /* ---------- 공통 도구 ---------- */
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
  }
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const fromYmd = (s) => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
  const md = (d) => `${d.getMonth() + 1}월 ${d.getDate()}일(${DOW[d.getDay()]})`;
  const openYear = (s) => (s.fond > todayYmd ? s.fond.slice(0, 4) : '');
  const fullDate = (s) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}년 ${+s.slice(4, 6)}월 ${+s.slice(6)}일` : '');
  /* 주말에는 다음 주를 기준으로 보여 준다 */
  function monday(offset) {
    const t = today(), d = t.getDay();
    return addDays(t, (d === 0 ? 1 : d === 6 ? 2 : 1 - d) + offset * 7);
  }
  function distance(a, b) {
    const R = Math.PI / 180, x = Math.sin((b[0] - a[0]) * R / 2), y = Math.sin((b[1] - a[1]) * R / 2);
    return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a[0] * R) * Math.cos(b[0] * R) * y * y));
  }
  const km = (d) => (d < 0.995 ? Math.max(10, Math.round(d * 100) * 10) + 'm' : d < 100 ? d.toFixed(1) + 'km' : Math.round(d) + 'km');
  const pin = (s, cls = '') => `<span class="pin ${cls}" style="--c:var(--lv${s.level})" aria-hidden="true">${LEVELS[s.level].short}</span>`;
  const area = (s) => [s.sido, s.sgg].filter(Boolean).join(' ');
  const kindLabel = (s) => (s.level === 2 && s.hs ? s.hs : s.kind);

  /* 비동기 내용을 채운다. 그 사이 다른 화면으로 바뀌면 무시한다. */
  async function fill(el, load, render) {
    const token = (el._token = {});
    el.innerHTML = '<p class="state">불러오는 중…</p>';
    try {
      const data = await load();
      if (el._token === token) render(data);
    } catch (e) {
      if (el._token !== token) return;
      if (!(e instanceof NEIS.NeisError)) console.error(e);
      el.innerHTML = `<div class="state"><div>${esc(e instanceof NEIS.NeisError ? e.message : '화면을 표시하지 못했습니다.')}</div><button class="btn btn-ghost btn-sm" type="button">다시 시도</button></div>`;
      $('button', el).onclick = () => fill(el, load, render);
    }
  }

  /* ---------- 학교 찾기: 상태와 필터 ---------- */
  const saved = store.get('filter', {});
  const state = { q: '', sido: saved.sido || '', sgg: saved.sgg || '', levels: new Set([0, 1, 2, 3]), found: '', coedu: '', hs: '', sel: null, limit: 60 };
  let filtered = [];

  const sidos = [...new Set(schools.map((s) => s.sido))];
  const ORDER = '서울 경기 인천 부산 대구 대전 광주 울산 세종 강원 충북 충남 전북 전남 경북 경남 제주'.split(' ');
  sidos.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  if (!sidos.includes(state.sido)) state.sido = state.sgg = '';
  $('#fSido').innerHTML = '<option value="">전국</option>' + sidos.map((s) => `<option>${s}</option>`).join('');

  function fillSgg() {
    const el = $('#fSgg');
    const list = [...new Set(schools.filter((s) => s.sido === state.sido && s.sgg).map((s) => s.sgg))].sort((a, b) => a.localeCompare(b, 'ko'));
    if (!list.includes(state.sgg)) state.sgg = '';
    el.innerHTML = '<option value="">시군구 전체</option>' + list.map((s) => `<option>${esc(s)}</option>`).join('');
    el.disabled = !list.length;
    el.value = state.sgg;
  }

  $('#fLevel').innerHTML = LEVELS.map((l, i) => `<button class="chip" type="button" data-lv="${i}"><span class="swatch" style="--c:var(--lv${i})"></span>${l.name}</button>`).join('');

  function syncControls() {
    $('#q').value = state.q;
    $('#fSido').value = state.sido;
    fillSgg();
    $('#fFound').value = state.found; $('#fCoedu').value = state.coedu; $('#fHs').value = state.hs;
    $$('#view-find .select').forEach((s) => s.classList.toggle('set', !!s.value));
    $$('#fLevel .chip').forEach((c) => c.setAttribute('aria-pressed', state.levels.has(+c.dataset.lv)));
  }

  function applyFilter(fit) {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    filtered = schools.filter((s) =>
      state.levels.has(s.level) && (!state.sido || s.sido === state.sido) && (!state.sgg || s.sgg === state.sgg) &&
      (!state.found || s.found === state.found) && (state.coedu === '' || s.coedu === +state.coedu) &&
      (!state.hs || s.hs === state.hs) && words.every((w) => s.hay.includes(w)));
    state.limit = 60;
    store.set('filter', { sido: state.sido, sgg: state.sgg });
    syncControls();
    renderKpis();
    renderMarkers();
    if (fit) fitResults();
    renderList();
  }

  function renderKpis() {
    const n = filtered.length;
    const pct = (k) => (n ? Math.round((k / n) * 100) + '<small>%</small>' : '-');
    const counts = LEVELS.map((_, i) => filtered.filter((s) => s.level === i).length);
    const shown = LEVELS.map((l, i) => ({ ...l, i, n: counts[i] })).filter((l) => l.n);
    const coedu = filtered.filter((s) => s.coedu === 0).length, priv = filtered.filter((s) => s.found === '사립').length;
    $('#kpis').innerHTML = `
      <div class="kpi kpi-total">
        <div><div class="label">${esc([state.sido || '전국', state.sgg].filter(Boolean).join(' '))} 학교</div><div class="value">${num(n)}<small>곳</small></div></div>
        <div><div class="bar" aria-hidden="true">${shown.map((l) => `<i style="--c:var(--lv${l.i});flex:${l.n}" title="${l.name} ${num(l.n)}곳"></i>`).join('')}</div>
        <div class="legend">${shown.map((l) => `<span><i class="swatch" style="--c:var(--lv${l.i})"></i>${l.name} <b>${num(l.n)}</b></span>`).join('')}</div></div>
      </div>
      <div class="kpi"><div class="label">남녀공학</div><div class="value">${pct(coedu)}</div></div>
      <div class="kpi"><div class="label">사립</div><div class="value">${pct(priv)}</div></div>`;
  }

  /* ---------- 지도 ---------- */
  const KOREA = [[33.1, 125.9], [38.5, 129.6]];
  const map = L.map('map', { minZoom: 6, maxZoom: 18, zoomSnap: 0.5 }).fitBounds(KOREA);
  /* 창 크기나 화면 전환으로 지도 칸 크기가 바뀌면 다시 계산한다. 숨어 있다 처음 보일 때는 결과에 맞춘다. */
  let needFit = false;
  new ResizeObserver(() => {
    const el = map.getContainer();
    if (!el.clientWidth || !el.clientHeight) return;
    map.invalidateSize({ pan: false });
    if (needFit) fitResults();
  }).observe(map.getContainer());
  let tileErrors = 0, tileOk = false;
  /* OSM은 접속 사이트 주소(Referer)가 없는 요청을 차단한다. 파일로 직접 열면 주소가 없으므로 요청하지 않고 안내한다. */
  const LOCAL_FILE = !/^https?:$/.test(location.protocol);
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' })
    .on('tileload', () => { if (!tileOk) { tileOk = true; updateNote(); } })
    .on('tileerror', () => { if (++tileErrors === 4) updateNote(); });
  if (!LOCAL_FILE) tiles.addTo(map);
  const cluster = L.markerClusterGroup({
    showCoverageOnHover: false, maxClusterRadius: 56, disableClusteringAtZoom: 15, spiderfyOnMaxZoom: false,
    iconCreateFunction(c) {
      const n = c.getChildCount(), size = n < 10 ? 34 : n < 100 ? 40 : n < 1000 ? 48 : 56;
      return L.divIcon({ html: `<span class="cluster">${num(n)}</span>`, className: '', iconSize: [size, size] });
    },
  }).addTo(map);
  const markers = new Map();
  function marker(s) {
    if (!markers.has(s.id)) {
      const m = L.marker(s.pos, { icon: L.divIcon({ html: pin(s), className: '', iconSize: [26, 26] }), alt: s.name, keyboard: false });
      m.school = s;
      markers.set(s.id, m);
    }
    return markers.get(s.id);
  }
  cluster.on('click', (e) => openSchool(e.layer.school));
  cluster.on('mouseover', (e) => { if (!e.layer.getTooltip()) e.layer.bindTooltip(esc(e.layer.school.name), { direction: 'top', offset: [0, -12] }).openTooltip(); });

  function renderMarkers() {
    cluster.clearLayers();
    cluster.addLayers(filtered.filter((s) => s.pos).map(marker));
    updateNote();
  }
  function updateNote() {
    const note = $('#mapNote'), located = filtered.filter((s) => s.pos).length, missing = filtered.length - located;
    let msg = '';
    if (LOCAL_FILE) msg = '파일을 직접 열면 배경 지도가 나오지 않습니다. 올려 둔 웹 주소로 접속해 주세요.';
    else if (!tileOk && tileErrors >= 4) msg = '배경 지도를 불러오지 못했습니다. 학교 위치와 목록은 그대로 볼 수 있습니다.';
    else if (filtered.length && !located) msg = '이 학교들은 위치 정보가 없어 지도에 표시되지 않습니다. 목록에서 확인하세요.';
    else if (missing) msg = `${num(missing)}곳은 위치 정보가 없어 목록에만 표시됩니다.`;
    note.textContent = msg; note.hidden = !msg;
  }
  function fitResults() {
    const el = map.getContainer();
    needFit = !el.clientWidth || !el.clientHeight;
    if (needFit) return;
    map.invalidateSize({ pan: false });
    const pts = filtered.filter((s) => s.pos).map((s) => s.pos);
    if (!state.q && !state.sido) map.fitBounds(KOREA);
    else if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
  }

  let selMarker = null;
  function highlight(s) {
    if (selMarker) { selMarker.remove(); selMarker = null; }
    if (s && s.pos) selMarker = L.marker(s.pos, { icon: L.divIcon({ html: pin(s, 'sel'), className: '', iconSize: [38, 38] }), zIndexOffset: 2000, interactive: false }).addTo(map);
  }

  /* ---------- 목록 ---------- */
  function renderList() {
    const near = map.getZoom() >= 11 ? [map.getCenter().lat, map.getCenter().lng] : null;
    const items = filtered.map((s) => ({ s, d: near && s.pos ? distance(near, s.pos) : Infinity }));
    /* 아직 문을 열지 않은 (가칭) 학교는 항상 맨 뒤 */
    const planned = (x) => /^\(?가칭/.test(x.s.name);
    items.sort((a, b) => planned(a) - planned(b) || (a.d === b.d ? a.s.name.localeCompare(b.s.name, 'ko') : a.d - b.d));
    $('#listTitle').textContent = `${num(filtered.length)}곳`;
    $('#listSort').textContent = near ? '지도 중심에서 가까운 순' : '이름순';
    const list = $('#list');
    if (!items.length) {
      list.innerHTML = '<li class="empty"><strong>조건에 맞는 학교가 없습니다</strong>검색어를 줄이거나 필터를 초기화해 보세요.</li>';
      return;
    }
    list.innerHTML = items.slice(0, state.limit).map(({ s, d }) => `
      <li><button class="row${state.sel === s.id ? ' on' : ''}" type="button" data-id="${esc(s.id)}">${pin(s)}
        <span class="name">${esc(s.name)}</span><span class="dist">${d < Infinity && !openYear(s) ? km(d) : openYear(s) ? `<span class="muted">${openYear(s)}년 개교 예정</span>` : s.pos ? '' : '<span class="muted">위치 없음</span>'}</span>
        <span class="meta">${esc([kindLabel(s), s.found, COEDU[s.coedu], area(s) + (s.dong ? ' ' + s.dong.split(',')[0] : '')].filter(Boolean).join(' · '))}</span>
      </button></li>`).join('') + (items.length > state.limit ? `<li><button class="btn btn-ghost btn-sm more" type="button">더 보기 (${num(items.length - state.limit)}곳 남음)</button></li>` : '');
  }
  $('#list').addEventListener('click', (e) => {
    if (e.target.closest('.more')) { state.limit += 100; renderList(); return; }
    const row = e.target.closest('.row');
    if (row) openSchool(byId.get(row.dataset.id));
  });
  let moveTimer;
  map.on('moveend', () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => { renderList(); $('#list').scrollTop = 0; }, 150);
  });

  let qTimer;
  $('#q').addEventListener('input', (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.q = e.target.value; applyFilter(true); }, 250); });
  $('#fSido').onchange = (e) => { state.sido = e.target.value; state.sgg = ''; applyFilter(true); };
  $('#fSgg').onchange = (e) => { state.sgg = e.target.value; applyFilter(true); };
  $('#fFound').onchange = (e) => { state.found = e.target.value; applyFilter(); };
  $('#fCoedu').onchange = (e) => { state.coedu = e.target.value; applyFilter(); };
  $('#fHs').onchange = (e) => { state.hs = e.target.value; if (state.hs) state.levels.add(2); applyFilter(); };
  $('#fLevel').onclick = (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    const lv = +c.dataset.lv;
    if (!state.levels.delete(lv)) state.levels.add(lv);
    if (lv === 2 && !state.levels.has(2)) state.hs = '';
    applyFilter();
  };
  $('#btnReset').onclick = () => {
    Object.assign(state, { q: '', sido: '', sgg: '', found: '', coedu: '', hs: '', levels: new Set([0, 1, 2, 3]) });
    applyFilter(true);
  };
  $$('.switch button').forEach((b) => (b.onclick = () => {
    $('#explore').dataset.pane = b.dataset.pane;
    $$('.switch button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    map.invalidateSize();
  }));

  /* ---------- 학교 상세 ---------- */
  const drawer = $('#drawer');
  let current = null, detailTab = 'info', opener = null;

  function openSchool(s, tab) {
    if (!s) return;
    if (drawer.hidden) opener = document.activeElement;
    current = s; state.sel = s.id; detailTab = tab || (s.code ? detailTab : 'info');
    drawer.hidden = false; $('#scrim').hidden = false;
    renderDrawer();
    drawer.focus({ preventScroll: true });
    highlight(s);
    if (s.pos && !$('#view-find').hidden) map.setView(s.pos, Math.max(map.getZoom(), 15));
    $$('.row').forEach((r) => r.classList.toggle('on', r.dataset.id === s.id));
  }
  function closeDrawer() {
    if (drawer.hidden) return;
    drawer.hidden = true; $('#scrim').hidden = true;
    current = null; state.sel = null;
    highlight(null);
    $$('.row.on').forEach((r) => r.classList.remove('on'));
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  }
  $('#scrim').onclick = closeDrawer;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('dialog[open]')) closeDrawer(); });

  const TABS = [['info', '기본'], ['meal', '급식'], ['plan', '일정'], ['time', '시간표']];
  function renderDrawer() {
    const s = current, inCmp = compare.includes(s.id);
    drawer.innerHTML = `
      <div class="d-head">
        <div class="d-title"><h2>${esc(s.name)}</h2><button class="icon-btn" type="button" data-act="close" aria-label="닫기"><svg class="ico" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
        <div class="badges">${s.planned ? '<span class="badge warn">개교 예정</span>' : ''}<span class="badge">${esc(s.kind)}</span>${s.hs ? `<span class="badge">${esc(s.hs)}</span>` : ''}${s.found ? `<span class="badge">${esc(s.found)}</span>` : ''}<span class="badge">${COEDU[s.coedu]}</span></div>
        <div class="d-actions"><button class="btn btn-primary btn-sm" type="button" data-act="kid">우리 아이 학교로 저장</button><button class="btn btn-ghost btn-sm${inCmp ? ' on' : ''}" type="button" data-act="cmp">${inCmp ? '비교에서 빼기' : '비교에 담기'}</button></div>
        <div class="d-tabs" role="tablist">${TABS.map(([k, n]) => `<button class="d-tab" type="button" role="tab" data-tab="${k}" aria-selected="${k === detailTab}">${n}</button>`).join('')}</div>
      </div>
      <div class="d-body" role="tabpanel"></div>`;
    renderTab();
  }
  drawer.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]'), tab = e.target.closest('[data-tab]');
    if (tab) {
      detailTab = tab.dataset.tab;
      $$('.d-tab', drawer).forEach((t) => t.setAttribute('aria-selected', t === tab));
      renderTab();
    } else if (act) {
      if (act.dataset.act === 'close') closeDrawer();
      if (act.dataset.act === 'kid') openKid(null, current);
      if (act.dataset.act === 'cmp') {
        toggleCompare(current.id);
        const on = compare.includes(current.id);
        act.classList.toggle('on', on);
        act.textContent = on ? '비교에서 빼기' : '비교에 담기';
      }
    }
  });

  function renderTab() {
    const old = $('.d-body', drawer), body = old.cloneNode(false);
    old.replaceWith(body);
    if (detailTab !== 'info' && !current.code) {
      body.innerHTML = '<p class="state">아직 NEIS 학교 코드가 없는 학교라 급식과 일정을 조회할 수 없습니다.</p>';
      return;
    }
    ({ info: tabInfo, meal: tabMeal, plan: tabPlan, time: tabTime })[detailTab](body, current);
  }

  function tabInfo(body, s) {
    const facts = [
      ['주소', esc([s.addr, s.dong && `(${s.dong})`].filter(Boolean).join(' ')) + (s.planned && s.addr ? '<br><span class="muted small">개교 전 학교는 임시 주소일 수 있습니다.</span>' : '')],
      ['전화', s.tel && `<a href="tel:${esc(s.tel.replace(/[^\d+]/g, ''))}">${esc(s.tel)}</a>`],
      ['홈페이지', s.home && `<a href="${esc(s.home)}" target="_blank" rel="noopener noreferrer">${esc(s.home.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>`],
      ['고교 유형', s.level === 2 && esc([s.hs, s.spec].filter(Boolean).join(' · '))],
      ['모집 시기', s.level === 2 && ENTRY[s.entry]],
      ['수업 시간', s.daytime ? DAYTIME[s.daytime] : ''],
      [openYear(s) ? '개교 예정일' : '설립일', fullDate(s.fond)],
      ['개교기념일', fullDate(s.open)],
      ['관할', esc(s.org)],
    ].filter((f) => f[1]);
    const query = encodeURIComponent(s.addr ? s.addr + ' ' + s.name : s.name);
    body.innerHTML = `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      ${s.pos ? '' : `<p class="notice">${openYear(s) ? '아직 문을 열지 않은 학교라 위치 좌표가 없어' : '공공데이터에 이 학교의 위치 좌표가 없어'} 지도에 표시하지 못했습니다.</p>`}
      <div class="links"><a class="btn btn-ghost btn-sm" href="https://map.naver.com/p/search/${query}" target="_blank" rel="noopener noreferrer">네이버 지도에서 보기</a><a class="btn btn-ghost btn-sm" href="https://www.schoolinfo.go.kr/" target="_blank" rel="noopener noreferrer">학교알리미(학생 수·평가)</a></div>`;
  }

  function weekNav(offset, onMove) {
    const el = document.createElement('div'), mon = monday(offset), t = today();
    const rel = Math.round((mon - addDays(t, 1 - (t.getDay() || 7))) / 6048e5);
    const label = { '-1': '지난주', 0: '이번 주', 1: '다음 주' }[rel];
    el.className = 'week';
    el.innerHTML = `<button class="icon-btn" type="button" aria-label="이전 주"><svg class="ico" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg></button>
      <strong>${label ? label + ' · ' : ''}${mon.getMonth() + 1}/${mon.getDate()} ~ ${addDays(mon, 4).getMonth() + 1}/${addDays(mon, 4).getDate()}</strong>
      <button class="icon-btn" type="button" aria-label="다음 주"><svg class="ico" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></button>`;
    const [prev, next] = $$('button', el);
    prev.onclick = () => onMove(offset - 1, 0);
    next.onclick = () => onMove(offset + 1, 1);
    return el;
  }

  function dishes(meal, alg) {
    return meal.dishes.map((d) => {
      const hit = d.allergy.filter((n) => alg.includes(n));
      const names = (hit.length ? hit : d.allergy).map((n) => ALLERGY[n]).join(', ');
      return `<div class="dish${hit.length ? ' alert' : ''}"><span>${esc(d.name)}</span><span class="al">${hit.length ? '주의: ' : ''}${names}</span></div>`;
    }).join('');
  }
  const ALG_NOTE = '<p class="notice">알레르기 표시가 없는 메뉴는 학교가 정보를 적지 않은 것일 수 있습니다. 심한 알레르기가 있다면 학교에 확인하세요.</p>';
  const algChips = (on) => ALLERGY.slice(1).map((n, i) => `<button class="chip" type="button" data-al="${i + 1}" aria-pressed="${on.includes(i + 1)}">${n}</button>`).join('');

  function tabMeal(body, s) {
    const mine = kids.filter((k) => k.sid === s.id && k.alg.length);
    let offset = 0;
    const head = document.createElement('div'), out = document.createElement('div');
    if (mine.length) head.innerHTML = `<p class="small muted">${esc(mine.map((k) => k.nick).join(', '))}의 알레르기 메뉴를 강조합니다.</p>`;
    else {
      const label = () => '알레르기 강조' + (viewAlg.length ? ': ' + viewAlg.map((n) => ALLERGY[n]).join(', ') : ' 선택');
      head.innerHTML = `<details class="alg"><summary>${label()}</summary><div class="chips wrap">${algChips(viewAlg)}</div></details>`;
      head.onclick = (e) => {
        const c = e.target.closest('.chip');
        if (!c) return;
        const n = +c.dataset.al;
        viewAlg = viewAlg.includes(n) ? viewAlg.filter((x) => x !== n) : [...viewAlg, n].sort((a, b) => a - b);
        c.setAttribute('aria-pressed', viewAlg.includes(n));
        $('summary', head).textContent = label();
        store.set('allergy', viewAlg);
        show();
      };
    }
    let nav = document.createElement('div');
    body.append(head, nav, out);
    function move(o, side) { offset = o; show(); $$('button', nav)[side].focus(); }
    function show() {
      const n = weekNav(offset, move);
      nav.replaceWith(n); nav = n;
      const mon = monday(offset);
      const alg = mine.length ? [...new Set(mine.flatMap((k) => k.alg))] : viewAlg;
      fill(out, () => NEIS.meals(s, mon, addDays(mon, 6)), (meals) => {
        out.innerHTML = meals.length ? meals.map((m) => `<article class="meal${m.date === NEIS.ymd(today()) ? ' today' : ''}"><header>${md(fromYmd(m.date))} ${esc(m.type)}${m.date === NEIS.ymd(today()) ? ' <span class="badge hot">오늘</span>' : ''}<span class="muted small">${esc(m.kcal)}</span></header>${dishes(m, alg)}</article>`).join('') + ALG_NOTE
          : '<p class="state">이 주에는 등록된 급식이 없습니다.<br>방학이나 휴업일이거나, 학교가 아직 식단을 올리지 않았을 수 있습니다.</p>';
      });
    }
    show();
  }

  const loadPlan = (s) => NEIS.schedule(s, addDays(today(), -60), addDays(today(), 150)).then((evs) => evs.filter((e) => e.to >= today()));
  function dday(ev) {
    const n = Math.round((ev.from - today()) / 864e5);
    return n > 0 ? 'D-' + n : n === 0 ? '오늘' : '진행 중';
  }
  function eventRow(ev, s) {
    const max = s.level === 0 ? 6 : 3;
    const range = +ev.from === +ev.to ? md(ev.from) : `${md(ev.from)} ~ ${md(ev.to)}`;
    const g = ev.grades.filter((x) => x <= max);
    const grade = s.level > 2 || !g.length ? '' : g.length === max ? '전 학년' : g.join('·') + '학년';
    return `<li class="event"><span class="badge${ev.from <= today() ? ' hot' : ''}">${dday(ev)}</span><div><strong>${esc(ev.name)}</strong><span class="muted">${range}${grade ? ' · ' + grade : ''}</span></div></li>`;
  }
  function tabPlan(body, s) {
    fill(body, () => loadPlan(s), (evs) => {
      if (!evs.length) { body.innerHTML = '<p class="state">앞으로 5개월 안에 등록된 학사일정이 없습니다.</p>'; return; }
      const max = s.level === 0 ? 6 : s.level < 3 ? 3 : 0;
      body.innerHTML = (max ? `<select class="select sm" aria-label="학년"><option value="0">전체 학년</option>${Array.from({ length: max }, (_, i) => `<option value="${i + 1}">${i + 1}학년</option>`).join('')}</select>` : '') + '<ul></ul>';
      const draw = (g) => { $('ul', body).innerHTML = evs.filter((e) => !g || !e.grades.length || e.grades.includes(g)).map((e) => eventRow(e, s)).join('') || '<li class="state">이 학년의 일정이 없습니다.</li>'; };
      if (max) $('select', body).onchange = (e) => draw(+e.target.value);
      draw(0);
    });
  }

  const className = (c, s) => {
    const course = s.level === 3 ? c.course + ' ' : '';
    return `${course}${c.grade && c.grade !== '0' ? c.grade + '학년 ' : ''}${/^\d+$/.test(c.name) ? c.name + '반' : c.name}${c.dept && !/일반학과|^7차/.test(c.dept) ? ` (${c.dept})` : ''}`;
  };
  const sameClass = (a, b) => !!a && !!b && a.grade === b.grade && a.name === b.name && a.course === b.course && a.dept === b.dept;

  function tabTime(body, s) {
    fill(body, () => NEIS.classes(s), (classes) => {
      const list = classes.filter((c) => c.course !== '유치원');
      if (!list.length) { body.innerHTML = '<p class="state">등록된 학급 정보가 없어 시간표를 조회할 수 없습니다.</p>'; return; }
      const kid = kids.find((k) => k.sid === s.id && k.cls);
      const start = Math.max(0, list.findIndex((c) => kid && sameClass(c, kid.cls)));
      body.innerHTML = `<select class="select sm" aria-label="학년과 반">${list.map((c, i) => `<option value="${i}"${i === start ? ' selected' : ''}>${esc(className(c, s))}</option>`).join('')}</select><div style="height:14px"></div><div class="nav"></div><div class="out"></div>`;
      const out = $('.out', body);
      let nav = $('.nav', body), offset = 0;
      function move(o, side) { offset = o; show(); $$('button', nav)[side].focus(); }
      function show() {
        const n = weekNav(offset, move);
        nav.replaceWith(n); nav = n;
        const mon = monday(offset), cls = list[+$('select', body).value];
        fill(out, () => NEIS.timetable(s, cls, mon, addDays(mon, 4)), (tt) => {
          const days = Array.from({ length: 5 }, (_, i) => addDays(mon, i));
          const max = Math.max(0, ...Object.values(tt).flatMap((d) => Object.keys(d).map(Number)));
          if (!max) { out.innerHTML = '<p class="state">이 주에는 등록된 시간표가 없습니다.<br>방학이거나 아직 등록 전일 수 있습니다.</p>'; return; }
          const now = NEIS.ymd(today()), cls2 = (d) => (NEIS.ymd(d) === now ? ' class="now"' : '');
          const first = Object.values(tt).some((d) => d[0]) ? 0 : 1;
          out.innerHTML = `<table class="tt"><thead><tr><th><span aria-label="교시"></span></th>${days.map((d) => `<th${cls2(d)}>${DOW[d.getDay()]} ${d.getDate()}</th>`).join('')}</tr></thead><tbody>${
            Array.from({ length: max - first + 1 }, (_, i) => i + first).map((p) => `<tr><th>${p}</th>${days.map((d) => `<td${cls2(d)}>${esc(((tt[NEIS.ymd(d)] || {})[p] || []).join(', '))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        });
      }
      $('select', body).onchange = show;
      show();
    });
  }

  /* ---------- 우리 아이 ---------- */
  function updateCounts() {
    $('#kidCount').textContent = kids.length || '';
    $('#cmpCount').textContent = compare.length || '';
  }
  function saveKids() { store.set('kids', kids); updateCounts(); }

  function renderKids() {
    const box = $('#kids');
    $('#todayLabel').textContent = `${today().getFullYear()}년 ${md(today())}`;
    if (!kids.length) {
      box.innerHTML = '<div class="blank"><strong>아이의 학교를 저장해 보세요</strong>오늘 급식과 시간표, 다음 시험이나 방학까지 남은 날을 여기서 바로 볼 수 있습니다.<br><button class="btn btn-primary" type="button">아이 추가</button></div>';
      $('button', box).onclick = () => openKid(null);
      return;
    }
    box.innerHTML = '';
    kids.forEach((k) => {
      const s = byId.get(k.sid), el = document.createElement('article');
      el.className = 'kid';
      const stale = k.year !== NEIS.schoolYear();
      el.innerHTML = `<div class="kid-head"><h2>${esc(k.nick)}</h2><button class="btn btn-ghost btn-sm" type="button" data-k="edit">수정</button></div>
        <button class="linkish" type="button" data-k="school">${esc(s.name)}</button> <span class="muted">${k.cls ? esc(className(k.cls, s)) : '반 미지정'}</span>
        ${stale ? '<p class="notice"><span class="badge warn">새 학년도</span> 학년과 반을 다시 골라 주세요.</p>' : ''}
        <div class="kid-block"><h3>급식</h3><div data-k="meal"></div></div>
        <div class="kid-block"><h3>시간표</h3><div data-k="time"></div></div>
        <div class="kid-block"><h3>다가오는 일정</h3><ul data-k="plan"></ul></div>`;
      box.append(el);
      const part = (n) => $(`[data-k="${n}"]`, el);
      part('edit').onclick = () => openKid(k);
      part('school').onclick = () => openSchool(s, 'info');
      const t = today(), now = NEIS.ymd(t);
      const when = (d) => (d === now ? '오늘' : md(fromYmd(d)));
      const title = (n, text) => { part(n).previousElementSibling.innerHTML = text; };
      fill(part('meal'), () => NEIS.meals(s, t, addDays(t, 14)), (meals) => {
        if (!meals.length) { part('meal').innerHTML = '<span class="muted">앞으로 2주 동안 등록된 급식이 없습니다. 방학이거나 식단 등록 전일 수 있습니다.</span>'; return; }
        const day = meals[0].date, list = meals.filter((m) => m.date === day);
        title('meal', `<span>${when(day)} 급식</span>${day === now ? '' : '<span>오늘은 급식이 없습니다</span>'}`);
        part('meal').innerHTML = list.map((m) => (list.length > 1 ? `<strong class="small muted">${esc(m.type)}</strong>` : '') + dishes(m, k.alg)).join('') + (k.alg.length ? ALG_NOTE : '');
      });
      if (k.cls && !stale) {
        fill(part('time'), () => NEIS.timetable(s, k.cls, t, addDays(t, 7)), (tt) => {
          const day = Object.keys(tt).sort()[0];
          if (!day) { part('time').innerHTML = '<span class="muted">앞으로 일주일 동안 등록된 시간표가 없습니다.</span>'; return; }
          title('time', `<span>${when(day)} 시간표</span>`);
          part('time').innerHTML = `<ul class="periods">${Object.keys(tt[day]).map(Number).sort((a, b) => a - b).map((p) => `<li><b>${p}</b>${esc(tt[day][p].join(', '))}</li>`).join('')}</ul>`;
        });
      } else part('time').innerHTML = '<span class="muted">학년과 반을 고르면 시간표가 표시됩니다.</span>';
      fill(part('plan'), () => loadPlan(s), (evs) => {
        const g = k.cls && s.level < 3 ? +k.cls.grade : 0;
        const mine = evs.filter((e) => !g || !e.grades.length || e.grades.includes(g)).slice(0, 4);
        part('plan').innerHTML = mine.map((e) => eventRow(e, s)).join('') || '<li class="muted">등록된 일정이 없습니다.</li>';
      });
    });
  }

  /* 아이 추가/수정 */
  const dlg = $('#dlgKid');
  let edit = null, pick = null, pickClasses = [];
  function openKid(kid, school) {
    edit = kid; pick = null; pickClasses = [];
    $('#kidTitle').textContent = kid ? '아이 정보 수정' : '아이 추가';
    $('#kidNick').value = kid ? kid.nick : '';
    $('#kidAlg').innerHTML = algChips(kid ? kid.alg : []);
    $('#kidDelete').hidden = !kid;
    $('#kidError').hidden = true; $('#kidSuggest').hidden = true;
    $('#kidSchool').value = '';
    $('#kidClass').disabled = true;
    $('#kidClass').innerHTML = '<option value="">학교를 먼저 골라 주세요</option>';
    dlg.showModal();
    const s = kid ? byId.get(kid.sid) : school;
    if (s) choose(s);
    $('#kidNick').focus();
  }
  async function choose(s) {
    pick = s; pickClasses = [];
    $('#kidSchool').value = s.name; $('#kidSuggest').hidden = true;
    const sel = $('#kidClass');
    sel.disabled = true; sel.innerHTML = '<option value="">학급을 불러오는 중…</option>';
    let list = [], failed = false;
    try { list = await NEIS.classes(s); } catch (e) { failed = true; }
    if (pick !== s) return;
    pickClasses = list;
    /* 불러오지 못해도 이미 저장한 반은 잃지 않는다 */
    if (failed && edit && edit.sid === s.id && edit.cls) pickClasses = [edit.cls];
    sel.disabled = !pickClasses.length;
    sel.innerHTML = `<option value="">${pickClasses.length ? '선택 안 함' : failed ? '학급을 불러오지 못했습니다' : '등록된 학급이 없습니다'}</option>` +
      pickClasses.map((c, i) => `<option value="${i}"${edit && edit.sid === s.id && sameClass(c, edit.cls) ? ' selected' : ''}>${esc(className(c, s))}</option>`).join('');
  }
  $('#kidSchool').addEventListener('input', (e) => {
    pick = null;
    $('#kidClass').disabled = true;
    $('#kidClass').innerHTML = '<option value="">학교를 먼저 골라 주세요</option>';
    const words = e.target.value.trim().toLowerCase().split(/\s+/).filter(Boolean), box = $('#kidSuggest');
    if (!words.length) { box.hidden = true; return; }
    const hits = schools.filter((s) => s.code && words.every((w) => s.hay.includes(w)))
      .sort((a, b) => b.name.toLowerCase().includes(words[0]) - a.name.toLowerCase().includes(words[0]) || a.name.length - b.name.length).slice(0, 20);
    box.innerHTML = hits.map((s) => `<li><button type="button" data-id="${esc(s.id)}">${esc(s.name)}<small>${esc(s.addr || s.sido)}</small></button></li>`).join('') || '<li class="empty">찾는 학교가 없습니다</li>';
    box.hidden = false;
  });
  $('#kidSuggest').onclick = (e) => { const b = e.target.closest('button'); if (b) { choose(byId.get(b.dataset.id)); $('#kidSchool').focus(); } };
  $('#kidAlg').onclick = (e) => { const c = e.target.closest('.chip'); if (c) c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') !== 'true'); };
  $('[data-close]', dlg).onclick = () => dlg.close();
  $('#kidDelete').onclick = () => {
    if (!confirm(`${edit.nick} 정보를 삭제할까요?`)) return;
    kids = kids.filter((k) => k !== edit);
    saveKids(); dlg.close(); renderKids();
  };
  $('#formKid').onsubmit = (e) => {
    e.preventDefault();
    if (!pick) {
      $('#kidError').textContent = '검색 결과에서 학교를 골라 주세요.'; $('#kidError').hidden = false;
      $('#kidSchool').focus();
      return;
    }
    const i = $('#kidClass').value;
    const data = {
      nick: $('#kidNick').value.trim() || '우리 아이', sid: pick.id, cls: i === '' ? null : pickClasses[+i], year: NEIS.schoolYear(),
      alg: $$('#kidAlg [aria-pressed="true"]').map((c) => +c.dataset.al),
    };
    if (edit) Object.assign(edit, data); else kids.push(data);
    saveKids(); dlg.close(); closeDrawer(); showView('kids');
    toast(`${data.nick} 정보를 저장했습니다.`);
  };
  $('#btnAddKid').onclick = () => openKid(null);

  /* ---------- 비교 ---------- */
  function toggleCompare(id) {
    if (compare.includes(id)) compare = compare.filter((x) => x !== id);
    else if (compare.length >= 4) return toast('비교는 4곳까지 담을 수 있습니다.');
    else { compare.push(id); toast(`비교에 담았습니다 (${compare.length}/4)`); }
    store.set('compare', compare);
    updateCounts();
    if (!$('#view-compare').hidden) renderCompare();
  }
  function renderCompare() {
    const box = $('#compare'), list = compare.map((id) => byId.get(id));
    if (!list.length) {
      box.innerHTML = '<div class="blank"><strong>비교할 학교를 담아 보세요</strong>학교 찾기에서 학교를 고르고 ‘비교에 담기’를 누르면 여기에 나란히 표시됩니다.<br><button class="btn btn-primary" type="button">학교 찾기</button></div>';
      $('button', box).onclick = () => showView('find');
      return;
    }
    const line = (name, f) => { const cells = list.map(f); return cells.some(Boolean) ? `<tr><th scope="row">${name}</th>${cells.map((c) => `<td>${c || '<span class="muted">-</span>'}</td>`).join('')}</tr>` : ''; };
    box.innerHTML = `<div class="cmp-wrap"><table class="cmp"><thead><tr><th></th>${list.map((s) => `<td><button class="linkish" type="button" data-open="${esc(s.id)}">${esc(s.name)}</button><button class="btn btn-ghost btn-sm" type="button" data-rm="${esc(s.id)}" aria-label="${esc(s.name)} 비교에서 빼기">빼기</button></td>`).join('')}</tr></thead><tbody>
      ${line('학교급', (s) => esc(s.kind))}${line('설립', (s) => esc(s.found))}${line('남녀공학', (s) => COEDU[s.coedu])}
      ${line('고교 유형', (s) => esc([s.hs, s.spec].filter(Boolean).join(' · ')))}${line('모집 시기', (s) => ENTRY[s.entry])}
      ${line('학급 수', (s) => (s.code ? `<span data-cls="${esc(s.id)}">불러오는 중…</span>` : ''))}
      ${line('설립일', (s) => fullDate(s.fond))}${line('주소', (s) => esc(s.addr))}
      ${line('전화', (s) => s.tel && `<a href="tel:${esc(s.tel.replace(/[^\d+]/g, ''))}">${esc(s.tel)}</a>`)}
      ${line('홈페이지', (s) => s.home && `<a href="${esc(s.home)}" target="_blank" rel="noopener noreferrer">열기</a>`)}
      </tbody></table></div>`;
    $$('[data-cls]', box).forEach(async (el) => {
      const s = byId.get(el.dataset.cls);
      try {
        const list = await NEIS.classes(s), by = new Map();
        list.forEach((c) => { const k = s.level === 3 ? c.course : c.grade + '학년'; by.set(k, (by.get(k) || 0) + 1); });
        el.innerHTML = list.length ? `<strong>${list.length}개</strong><br><span class="muted small">${[...by].map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}</span>` : '<span class="muted">등록 정보 없음</span>';
      } catch (e) { el.textContent = '불러오지 못함'; }
    });
  }
  $('#compare').addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]'), r = e.target.closest('[data-rm]');
    if (o) openSchool(byId.get(o.dataset.open), 'info');
    if (r) toggleCompare(r.dataset.rm);
  });

  /* ---------- 화면 전환 ---------- */
  function showView(v) {
    closeDrawer();
    ['find', 'kids', 'compare'].forEach((n) => { $('#view-' + n).hidden = n !== v; });
    $$('.tab').forEach((t) => { const on = t.dataset.view === v; t.classList.toggle('on', on); on ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current'); });
    window.scrollTo(0, 0);
    if (v === 'find') map.invalidateSize();
    if (v === 'kids') renderKids();
    if (v === 'compare') renderCompare();
  }
  $$('.tab').forEach((t) => (t.onclick = () => showView(t.dataset.view)));

  $('#dataDate').textContent = $('#footDate').textContent = dataDate;
  $('#footPos').textContent = posDate;
  updateCounts();
  applyFilter(true);
  if (kids.length) showView('kids');
})();
