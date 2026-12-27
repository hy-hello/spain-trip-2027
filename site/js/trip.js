// 날짜별 일정 화면 — 설계도: 03-specs/02-day-view.md, 03-specs/03-private-details.md
// 링크의 #k= 열쇠로 data/trip.enc 를 풀어서 보여 준다. 열쇠가 없거나 틀리면 아무것도 보여 주지 않는다.
(() => {
  const keyMatch = location.hash.match(/(?:^#|&)k=([A-Za-z0-9_-]{43})/);
  // 내 컴퓨터 미리보기(tools/preview.mjs)에서는 열쇠를 주소 대신 이렇게 받는다
  const key = keyMatch?.[1] || window.__PREVIEW_KEY || null;

  const unlock = async (k) => {
    const raw = Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/') + '='), (c) => c.charCodeAt(0));
    const decryptKey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let buf;
    try {
      const res = await fetch('data/trip.enc', { cache: 'no-cache', signal: controller.signal, priority: 'high' });
      if (!res.ok) throw new Error('no data');
      buf = new Uint8Array(await res.arrayBuffer());
    } catch {
      document.getElementById('boarding-status').textContent = '일정을 불러오지 못했어요';
      document.getElementById('retry').hidden = false;
      return null;
    } finally {
      clearTimeout(timer);
    }
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: buf.slice(0, 12) },
      decryptKey,
      buf.slice(12)
    );
    return JSON.parse(new TextDecoder().decode(plain));
  };

  // 페이지를 열자마자 풀기 시작 (오프닝이 도는 동안 준비)
  if (key) {
    document.getElementById('boarding').hidden = false;
    const world = document.getElementById('world');
    if (!world.hasAttribute('href')) world.setAttribute('href', 'assets/images/world-night.svg');
  }
  const whenReady = key ? unlock(key).catch(() => null) : Promise.resolve(null);

  // 열쇠로 풀리면: 가족용 제목(이름 포함)으로 바꾸고, 가족용 화면 표시(.family)를 켠다
  // 공개 화면에는 이름이 나오지 않는다 (03-specs/03-private-details.md)
  whenReady.then((d) => {
    if (!d) return;
    document.documentElement.classList.add('family');
    const mapEl = document.getElementById('map');
    mapEl.setAttribute('role', 'region');
    mapEl.setAttribute('aria-label', '여행 지도: 아래 일정의 번호와 지도 핀 번호가 같아요');
    if (d.title) {
      document.querySelector('#title h1').textContent = d.title; // 줄바꿈(\n)은 CSS에서 두 줄로
      document.title = d.title.replace(/\s*\n\s*/g, ' ');
    }
    fitTitle();
    document.fonts?.ready.then(fitTitle);
  });

  // 가족용 제목을 한 줄에 맞춤: 폭에 넘치면 글씨를 조금씩 줄인다 (25px → 최소 16px)
  function fitTitle() {
    if (!document.documentElement.classList.contains('family')) return;
    const h1 = document.querySelector('#title h1');
    let size = 25;
    h1.style.fontSize = `${size}px`;
    while (h1.scrollWidth > h1.clientWidth + 0.5 && size > 16) {
      size -= 0.5;
      h1.style.fontSize = `${size}px`;
    }
  }

  const $ = (id) => document.getElementById(id);
  const sheet = $('sheet');
  const sheetHead = $('sheet-head');
  const dayN = $('day-n');
  const dayTheme = $('day-theme');
  const timeline = $('timeline');
  const daybar = $('daybar');
  const tools = $('map-tools');
  const dateTile = sheetHead.querySelector('.date-tile');
  const foldBtn = sheetHead.querySelector('.fold');
  const topCover = document.querySelector('.top-cover');
  const I = window.TripIcons;
  tools.querySelector('button').innerHTML = I.info;
  foldBtn.innerHTML = I.close + I.up;

  let data = null;
  let current = 0;
  let pins = [];
  let level = 'mid';

  // 지도가 늦어져도 일정과 여행 정보를 먼저 열 수 있다.
  let map = null;
  let home = null;
  let info = null;
  const escapeHtml = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );

  // ---------- 일정판 높이 ----------
  const daybarH = () => parseFloat(getComputedStyle(daybar).height);
  // 화면 위쪽 안전 영역(다이나믹 아일랜드) 아래 끝
  const topEdge = () => parseFloat(getComputedStyle(tools).top) || 12;
  const heights = () => {
    const H = window.innerHeight;
    const headH = sheetHead.getBoundingClientRect().height;
    const mid = Math.round(H * 0.5);
    const high = Math.round(H - daybarH() - topEdge());
    // 가로 화면처럼 세로가 짧으면 '크게'가 '중간'보다 작아지지 않게
    return { low: headH, mid: Math.min(mid, Math.max(headH, high)), high: Math.max(high, headH) };
  };
  const setHeight = (px, animate = true) => {
    sheet.classList.toggle('dragging', !animate);
    sheet.style.height = `${px}px`;
  };
  const setLevel = (name) => {
    level = name;
    sheet.dataset.level = name;
    foldBtn.setAttribute('aria-label', name === 'low' ? '일정 펼치기' : '일정 접고 지도 크게 보기');
  };
  const snapTo = (name) => {
    setLevel(name);
    setHeight(heights()[name]);
    fitDay(true);
  };

  // ---------- 지도 ----------
  const padding = () => ({
    top: topEdge() + 24,
    bottom: heights()[level] + daybarH() + 28,
    left: 36,
    right: 84, // 오른쪽 상세정보 버튼 자리
  });

  // 지도 이동: 위로 튀었다 내려오는 비행(flyTo) 대신, 미끄러지듯 부드럽게(ease) 이동
  const MOVE_MS = 700;
  const smooth = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const fitDay = (animate, day = data.days[current], target = map) => {
    if (!target) return 0;
    const pts = day.places.map((p) => p.lnglat);
    if (!pts.length) return 0;
    const duration = animate && !reduceMotion ? MOVE_MS : 0;
    if (pts.length === 1) {
      target.easeTo({ center: pts[0], zoom: 12.5, offset: offset(), duration, easing: smooth, essential: true });
    } else {
      const b = pts.reduce((acc, p) => acc.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
      target.fitBounds(b, {
        padding: padding(),
        maxZoom: 15,
        duration,
        easing: smooth,
        linear: true,
        essential: true,
      });
    }
    return duration;
  };

  // 로딩이 끝나면 스페인 전체가 보이는 높이에서 그날 지도까지 확대한다. (2026-12-27 복원)
  const MADRID = [-3.7038, 40.4168];
  const INTRO_ZOOM = 4.6;
  let introMs = 0;
  let veil = null;
  // 확대 중 검은 테마: 첫 화면과 같은 색(땅·바다·국경)을 지도 위에 덮고,
  // 마드리드 중심부터 구멍을 넓혀 빛이 퍼지듯 밝힌다. 가장자리는 24단계로 부드럽게.
  const DARK = { land: '#2c2c31', sea: '#0b0b0d', border: '#6e6e76' };
  const WORLD = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  const ring = (km) => {
    const k = Math.cos((MADRID[1] * Math.PI) / 180);
    const pts = [];
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * 2 * Math.PI;
      const lat = MADRID[1] + (km * Math.sin(a)) / 110.57;
      pts.push([MADRID[0] + (km * Math.cos(a)) / (111.32 * k), Math.max(-85, Math.min(85, lat))]);
    }
    return pts;
  };
  const FEATHER = 260;
  const veilData = (r) => {
    const kmPerPx = (40075.016 * Math.cos((MADRID[1] * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
    const feature = (rings, o) => ({ type: 'Feature', properties: { o }, geometry: { type: 'Polygon', coordinates: rings } });
    const features = [feature(r > 0 ? [WORLD, ring(r * kmPerPx).reverse()] : [WORLD], 1)];
    const N = 24;
    for (let i = 0; i < N; i++) {
      const outer = r - (FEATHER * i) / N;
      const inner = outer - FEATHER / N;
      if (outer <= 0) break;
      const rings = [ring(outer * kmPerPx)];
      if (inner > 0) rings.push(ring(inner * kmPerPx).reverse());
      features.push(feature(rings, 1 - (i + 0.5) / N));
    }
    return { type: 'FeatureCollection', features };
  };
  const VEIL_LAYERS = ['intro-land', 'intro-sea', 'intro-border'];
  const removeVeil = () => {
    for (const id of VEIL_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource('intro-veil')) map.removeSource('intro-veil');
    veil?.remove();
    veil = null;
  };
  const makeVeil = () => {
    removeVeil();
    map.addSource('intro-veil', { type: 'geojson', data: veilData(0) });
    map.addLayer({ id: 'intro-land', type: 'fill', source: 'intro-veil', paint: { 'fill-color': DARK.land, 'fill-opacity': ['get', 'o'], 'fill-antialias': false } });
    map.addLayer({ id: 'intro-sea', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': DARK.sea, 'fill-antialias': false } });
    map.addLayer({
      id: 'intro-border',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': DARK.border, 'line-width': 0.8 },
    });
    // 빛: 마드리드 자리에서 금빛이 번졌다가 사라진다.
    veil = document.createElement('div');
    veil.className = 'intro-glow';
    document.getElementById('map').after(veil);
  };
  const glowFrom = (ms) => {
    const start = performance.now();
    const source = map.getSource('intro-veil');
    const step = (now) => {
      if (!veil) return;
      const p = Math.min(1, (now - start) / ms);
      // 확대가 시작되고 잠시 어두운 채로 다가간 뒤, 가운데부터 밝아진다.
      const q = Math.min(1, Math.max(0, (p - 0.2) / 0.7));
      const far = Math.hypot(innerWidth, innerHeight) + FEATHER;
      const r = smooth(q) * far;
      source.setData(veilData(r));
      const fade = 1 - Math.min(1, q * 1.3);
      map.setPaintProperty('intro-sea', 'fill-opacity', fade);
      map.setPaintProperty('intro-border', 'line-opacity', fade);
      const pt = map.project(MADRID);
      veil.style.setProperty('--x', pt.x + 'px');
      veil.style.setProperty('--y', pt.y + 'px');
      veil.style.setProperty('--r', r + 'px');
      veil.style.opacity = String(Math.sin(Math.PI * Math.min(1, q * 1.4)) * 0.7);
      if (p < 1) requestAnimationFrame(step);
      else removeVeil();
    };
    requestAnimationFrame(step);
  };
  const zoomIntoMadrid = () => {
    const ms = introMs;
    introMs = 0;
    fitDay(false);
    const end = { center: map.getCenter(), zoom: map.getZoom() };
    map.jumpTo({ center: MADRID, zoom: INTRO_ZOOM });
    map.flyTo({ ...end, duration: ms, curve: 1.3, easing: smooth, essential: true });
    glowFrom(ms);
    return ms;
  };

  // 한 지점을 보여 줄 때: 일정판에 가리지 않는 영역의 가운데로 (지도 여백 설정은 건드리지 않음)
  const offset = () => {
    const p = padding();
    return [(p.left - p.right) / 2, (p.top - p.bottom) / 2];
  };

  const lineFeature = (coordinates = []) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates },
  });

  const ensureRouteLayer = () => {
    if (map.getSource('day-route')) return;
    map.addSource('day-route', { type: 'geojson', data: lineFeature() });
    map.addLayer({
      id: 'day-route',
      type: 'line',
      source: 'day-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#c8643f',
        'line-width': 2.5,
        'line-opacity': 0,
        'line-opacity-transition': { duration: 450, delay: 0 },
        'line-dasharray': [1.5, 2],
      },
    });
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const PIN_GAP = 70; // 핀이 하나씩 나타나는 간격 (ms)

  const clearPins = () => {
    pins.forEach((p) => p.marker.remove());
    pins = [];
    const route = map?.getSource('day-route');
    if (route) {
      map.setPaintProperty('day-route', 'line-opacity', 0);
      route.setData(lineFeature());
    }
  };

  // 이전 핀: 살짝 작아지며 사라짐
  const hidePins = async () => {
    if (!pins.length) return;
    pins.forEach((p) => p.el.classList.add('leaving'));
    await sleep(reduceMotion ? 0 : 150);
  };

  // 새 핀: 지도가 멈춘 뒤 제자리에서 1번부터 차례로 톡 나타남 → 마지막에 점선
  // (지도는 핀 바깥 상자를 움직이고, 나타나는 효과는 안쪽 버튼에만 줘서 서로 부딪치지 않게)
  const showPins = async (day, token) => {
    ensureRouteLayer();
    day.places.forEach((p, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'num-pin-wrap';
      const el = document.createElement('button');
      el.type = 'button';
      el.className = reduceMotion ? 'num-pin' : 'num-pin enter';
      el.style.animationDelay = `${idx * PIN_GAP}ms`;
      el.textContent = p.num;
      el.setAttribute('aria-label', `${p.num}. ${p.name}`);
      el.addEventListener('click', () => focusPlace(p.num));
      wrap.appendChild(el);
      const marker = new maplibregl.Marker({ element: wrap }).setLngLat(p.lnglat).addTo(map);
      pins.push({ num: p.num, marker, el });
    });
    // 지도를 기다리는 동안 일정에서 고른 장소도 새 핀에 반영한다.
    const selected = timeline.querySelector('.item.active[data-num]');
    if (selected) focusPlace(Number(selected.dataset.num));
    await sleep(reduceMotion ? 0 : day.places.length * PIN_GAP + 200);
    if (token !== drawToken) return;
    map.getSource('day-route').setData(lineFeature(day.places.map((p) => p.lnglat)));
    map.setPaintProperty('day-route', 'line-opacity', 0.8);
  };

  const focusPlace = (num) => {
    const day = data.days[current];
    const spot = day.places.find((p) => p.num === num);
    if (!spot) return;
    timeline.querySelectorAll('.item').forEach((li) => li.classList.toggle('active', +li.dataset.num === num));
    if (!map || !pins.length || pins[0].el.classList.contains('leaving')) return;
    pins.forEach((p) => p.el.classList.toggle('active', p.num === num));
    map.easeTo({
      center: spot.lnglat,
      zoom: Math.max(map.getZoom(), 15),
      offset: offset(),
      duration: reduceMotion ? 0 : MOVE_MS,
      easing: smooth,
      essential: true,
    });
  };

  // ---------- 날짜 버튼 ----------
  const buildDaybar = () => {
    daybar.innerHTML =
      `<button type="button" class="home-chip" aria-label="여행 홈">${I.home}<span>홈</span></button>` +
      data.days
        .map(
          (d, i) =>
            `<button type="button" class="day-chip" data-i="${i}" aria-label="${d.n}일차 ${escapeHtml(d.label)} ${escapeHtml(d.dow)}요일">` +
            `<b>${escapeHtml(d.label)}</b><span>${escapeHtml(d.dow)}</span></button>`
        )
        .join('');
    daybar
      .querySelectorAll('.day-chip')
      .forEach((b) => b.addEventListener('click', () => selectDay(+b.dataset.i)));
    daybar.querySelector('.home-chip').addEventListener('click', () => setHome(true));
  };
  const markDay = () => {
    const atHome = !home.hidden;
    const h = daybar.querySelector('.home-chip');
    h.classList.toggle('on', atHome);
    h.setAttribute('aria-pressed', atHome);
    daybar.querySelectorAll('.day-chip').forEach((b, j) => {
      const on = !atHome && j === current;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
  };

  // ---------- 하루 타임라인 ----------
  const toMinutes = (hm) => {
    const [h, m] = hm.split(':').map(Number);
    return h * 60 + m;
  };
  const durationText = (minutes) => {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return [hours && `${hours}시간`, remainder && `${remainder}분`].filter(Boolean).join(' ');
  };

  const madridDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayInMadrid = () => {
    const parts = Object.fromEntries(madridDate.formatToParts(new Date()).map(({ type, value }) => [type, value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const daysUntil = (date) => Math.round((Date.parse(date) - Date.parse(todayInMadrid())) / 86400000);

  const renderItem = (item) => {
    const [start, end] = item.time.split('~').map((x) => x.trim());
    // '○○ 무료 관람' / '○○ 유료 관람' → 글자는 '○○ 관람', 색 꼬리표 (04-design/design.md)
    const fee = /\s(무료|유료) 관람$/.exec(item.text);
    const text = fee ? item.text.slice(0, fee.index) + ' 관람' : item.text;
    const tag = fee
      ? fee[1] === '무료'
        ? '<span class="tag free">무료</span>'
        : '<span class="tag paid">유료 · 패스</span>'
      : '';
    const duration = end ? toMinutes(end) - toMinutes(start) : 0;
    const name = `<span class="kind">${I.kind(item.text)}</span><span class="text">${escapeHtml(text)}</span>${item.num ? I.next : ''}`;
    return (
      `<li class="item${item.num ? ' has-place' : ''}"${item.num ? ` data-num="${item.num}"` : ''}>` +
      (item.num
        ? `<button type="button" class="item-name">${name}</button>`
        : `<p class="item-name">${name}</p>`) +
      `<p class="time"><b>${escapeHtml(start)}</b>${end ? `<small>~ ${escapeHtml(end)}</small>` : ''}</p>` +
      (item.num || tag
        ? `<div class="side">${item.num ? `<span class="gate" aria-label="지도 ${item.num}번">${I.pin}${item.num}</span>` : ''}${tag}</div>`
        : '') +
      `${item.memo ? `<p class="memo">${escapeHtml(item.memo)}</p>` : ''}` +
      `<p class="long">${duration > 0 ? `${I.clock}${durationText(duration)}` : ''}</p></li>`
    );
  };

  const renderTimeline = (day) => {
    const [, m, d] = day.date.split('-').map(Number);
    dateTile.innerHTML = `<small>${m}월</small><b>${d}</b>`;
    dayN.textContent = `${day.n}일차 · ${day.dow}요일`;
    dayTheme.textContent = day.theme;
    timeline.innerHTML =
      day.items.map(renderItem).join('') +
      (info
        ? '<li class="day-links">' +
          `<button type="button" data-tab="stay"><span class="kind">${I.bed}</span><b>숙소</b><small>주소와 지도 열기</small></button>` +
          `<button type="button" data-tab="bookings"><span class="kind">${I.ticket}</span><b>예매</b><small>표와 예약 확인</small></button></li>`
        : '');
    timeline.scrollTop = 0;
  };

  timeline.addEventListener('click', (event) => {
    const item = event.target.closest('.item[data-num]');
    if (item) focusPlace(Number(item.dataset.num));
  });

  // 날짜를 빠르게 연달아 눌러도 마지막에 누른 날짜만 그리도록 번호표를 붙인다
  let drawToken = 0;

  const selectDay = async (i, keepHome = false, animate = true) => {
    if (!data || i < 0 || i >= data.days.length) return;
    const token = ++drawToken;
    current = i;
    const day = data.days[i];
    setHome(keepHome);
    renderTimeline(day);
    if (!map) return;

    // 1) 이전 핀 사라짐 → 2) 지도 이동 → 3) 새 핀 차례로 등장 → 4) 점선
    await hidePins();
    if (token !== drawToken) return;
    clearPins();
    const moving = introMs ? zoomIntoMadrid() : fitDay(animate);
    await sleep(moving + 40);
    if (token !== drawToken) return;
    await showPins(day, token);
  };

  const todayIndex = () => {
    const today = todayInMadrid();
    return data.days.findIndex((day) => day.date === today);
  };

  // ---------- 손잡이 끌기 / 눌러서 크기 바꾸기 ----------
  let drag = null;
  sheetHead.addEventListener('pointerdown', (e) => {
    drag = { y: e.clientY, h: sheet.getBoundingClientRect().height, moved: false };
    try {
      sheetHead.setPointerCapture(e.pointerId);
    } catch {
      /* 일부 브라우저 */
    }
  });
  sheetHead.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dy = drag.y - e.clientY;
    if (Math.abs(dy) > 6) drag.moved = true;
    if (!drag.moved) return;
    const { low, high } = heights();
    setHeight(Math.min(high, Math.max(low, drag.h + dy)), false);
  });
  const endDrag = () => {
    if (!drag) return;
    const wasTap = !drag.moved;
    drag = null;
    if (wasTap) return snapTo(level === 'mid' ? 'high' : 'mid');
    const h = sheet.getBoundingClientRect().height;
    const hs = heights();
    const nearest = Object.entries(hs).sort((a, b) => Math.abs(a[1] - h) - Math.abs(b[1] - h))[0][0];
    snapTo(nearest);
  };
  sheetHead.addEventListener('pointerup', endDrag);
  sheetHead.addEventListener('pointercancel', endDrag);

  // ---------- 일정판을 옆으로 밀면 이전/다음 날 ----------
  let swipe = null;
  sheet.addEventListener(
    'touchstart',
    (e) => {
      const t = e.touches[0];
      swipe = { x: t.clientX, y: t.clientY };
    },
    { passive: true }
  );
  sheet.addEventListener(
    'touchend',
    (e) => {
      if (!swipe) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - swipe.x;
      const dy = t.clientY - swipe.y;
      swipe = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) selectDay(current + (dx < 0 ? 1 : -1));
    },
    { passive: true }
  );

  window.addEventListener('resize', () => {
    fitTitle();
    heroRows = null;
    updateTopColor();
    if (!sheet.hidden) setHeight(heights()[level], false);
  });

  foldBtn.addEventListener('pointerdown', (e) => e.stopPropagation()); // 손잡이 끌기와 겹치지 않게
  foldBtn.addEventListener('click', () => snapTo(level === 'low' ? 'mid' : 'low'));

  // ---------- 아이폰 위쪽(상태 표시줄·주소창) 색: 화면 맨 위에 보이는 색을 따라감 ----------
  // 맨 위에 불투명한 띠를 깔고 그 색을 계속 바꾼다. 사파리는 이 색으로 위쪽을 칠한다. 오프닝 중에는 꺼 둠.
  const HOME_BROWN = [141, 59, 31];
  const FACE = '#fffdf8';
  const MAP_CREAM = '#f4ecdd';
  let heroRows = null; // 홈 사진의 줄별 평균 색 (홈 폭 기준 px)
  const heroImg = new Image();
  heroImg.decoding = 'async';
  const sampleHero = (img, width) => {
    const h = Math.round((img.naturalHeight * width) / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 24, h);
    const px = g.getImageData(0, 0, 24, h).data;
    heroRows = [];
    for (let y = 0; y < h; y++) {
      let r = 0,
        gg = 0,
        b = 0;
      for (let x = 0; x < 24; x++) {
        const i = (y * 24 + x) * 4;
        r += px[i];
        gg += px[i + 1];
        b += px[i + 2];
      }
      heroRows.push([r / 24, gg / 24, b / 24]);
    }
  };
  // .hero 배경과 같은 계산: 사진 위에 150px부터 갈색이 덮이기 시작해 350px에서 완전히 갈색
  const heroColor = (y) => {
    const a = y < 150 ? 0 : y < 285 ? (0.86 * (y - 150)) / 135 : y < 350 ? 0.86 + (0.14 * (y - 285)) / 65 : 1;
    const p = heroRows?.[Math.max(0, Math.round(y))] || HOME_BROWN;
    return p.map((v, i) => Math.round(v * (1 - a) + HOME_BROWN[i] * a));
  };
  let lastTop = '';
  const paintTop = (color) => {
    if (color === lastTop) return;
    lastTop = color;
    topCover.style.backgroundColor = color;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
    document.documentElement.style.backgroundColor = color;
  };
  const updateTopColor = () => {
    if (topCover.hidden) return;
    if (!home.hidden) {
      if (!heroRows && heroImg.complete && heroImg.naturalWidth) sampleHero(heroImg, home.clientWidth);
      const y = home.querySelector('.home-scroll').scrollTop + topCover.getBoundingClientRect().height;
      paintTop(`rgb(${heroColor(y).join(',')})`);
    } else {
      const top = sheet.getBoundingClientRect().top;
      paintTop(top <= topCover.getBoundingClientRect().bottom + 1 ? FACE : MAP_CREAM);
    }
  };

  // 홈과 일정판은 한 번만 만들고 다시 보기에서도 재사용한다.
  const prepare = (trip) => {
    data = trip;
    if (data.info?.length) info = window.Trip.buildInfo(data.info);
    home = window.Trip.buildHome(data, { daysUntil, openDay: selectDay });
    document.body.append(home);
    buildDaybar();
    // 스크롤, 사진 로드, 일정판 높이 변화가 있을 때만 상단 색을 계산한다.
    home.querySelector('.home-scroll').addEventListener('scroll', updateTopColor, { passive: true });
    heroImg.addEventListener('load', updateTopColor);
    new ResizeObserver(updateTopColor).observe(sheet);
    heroImg.src = 'assets/images/madrid-metropolis.jpg';
    const flag = new Image();
    flag.src = 'assets/images/spain-flag.svg';
    return Promise.allSettled([heroImg.decode(), flag.decode()]);
  };

  const setHome = (on) => {
    home.hidden = !on;
    sheet.inert = on;
    tools.inert = on;
    document.body.classList.toggle('home-on', on);
    markDay();
    updateTopColor();
  };

  const positionMap = (instance) => fitDay(false, data.days[Math.max(todayIndex(), 0)], instance);

  const attachMap = (instance) => {
    map = instance;
    if (sheet.hidden) return;
    // 지도보다 먼저 연 날짜와 스크롤 위치를 유지한다.
    fitDay(false);
    showPins(data.days[current], ++drawToken);
  };

  // 타일과 글자까지 그려진 뒤 다음 범위로 이동한다. 건너뛰면 사용자의 조작을 우선한다.
  const warmDays = async (signal, onDay) => {
    const days = data.days.filter((day) => day.places.length);
    for (const [i, day] of days.entries()) {
      if (signal.aborted) return;
      fitDay(false, day);
      await new Promise((resolve) => {
        const finish = () => {
          map.off('idle', finish);
          signal.removeEventListener('abort', finish);
          resolve();
        };
        map.on('idle', finish);
        signal.addEventListener('abort', finish);
        map.triggerRepaint();
      });
      if (signal.aborted) return;
      onDay(i + 1, days.length);
    }
    if (!signal.aborted) positionMap(map);
  };

  const show = ({ intro = 0 } = {}) => {
    // 확대 연출: 지도를 먼저 넓게 두고, 홈과 아래 날짜 줄은 확대 도중에 천천히 나타난다.
    introMs = map && !reduceMotion ? intro : 0;
    if (introMs) {
      map.jumpTo({ center: MADRID, zoom: INTRO_ZOOM });
      makeVeil();
      document.body.classList.add('intro');
      setTimeout(() => document.body.classList.remove('intro'), introMs + 400);
    }
    tools.hidden = !info;
    topCover.hidden = false;
    daybar.hidden = false;
    sheet.hidden = false;
    document.body.classList.add('trip-on');
    setLevel('mid');
    requestAnimationFrame(() => {
      if (sheet.hidden) return;
      setHeight(heights().mid, false);
      const today = todayIndex();
      selectDay(Math.max(today, 0), today < 0, false);
    });
  };

  const hide = () => {
    if (!home) return;
    drawToken += 1;
    info?.close();
    document.body.classList.remove('trip-on', 'home-on');
    daybar.hidden = sheet.hidden = tools.hidden = home.hidden = topCover.hidden = true;
    lastTop = '';
    document.documentElement.style.backgroundColor = '';
    clearPins();
  };

  // home.js와 info.js가 화면 생성 함수를 등록하고 opening.js가 시작한다.
  window.Trip = {
    escapeHtml,
    lineFeature,
    hasKey: !!key,
    whenReady,
    show,
    hide,
    prepare,
    positionMap,
    attachMap,
    warmDays,
  };
})();
