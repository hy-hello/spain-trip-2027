// 날짜별 일정 화면 — 설계도: 03-specs/02-day-view.md, 03-specs/03-private-details.md
// 링크의 #k= 열쇠로 data/trip.enc 를 풀어서 보여 준다. 열쇠가 없거나 틀리면 아무것도 보여 주지 않는다.
(() => {
  const keyMatch = location.hash.match(/(?:^#|&)k=([A-Za-z0-9_-]{43})/);
  // 내 컴퓨터 미리보기(tools/preview.mjs)에서는 열쇠를 주소 대신 이렇게 받는다
  const key = keyMatch?.[1] || window.__PREVIEW_KEY || null;

  const unlock = async (k) => {
    const raw = Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/') + '='), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const res = await fetch('data/trip.enc', { cache: 'no-cache' });
    if (!res.ok) throw new Error('no data');
    const buf = new Uint8Array(await res.arrayBuffer());
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
    return JSON.parse(new TextDecoder().decode(plain));
  };

  // 페이지를 열자마자 풀기 시작 (오프닝이 도는 동안 준비)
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
  // 그리고 일정 화면의 버튼들을 날짜 줄 높이에 맞춘다 (03-specs/03-private-details.md)
  function fitTitle() {
    if (!document.documentElement.classList.contains('family')) return;
    const h1 = document.querySelector('#title h1');
    let size = 25;
    h1.style.fontSize = `${size}px`;
    while (h1.scrollWidth > h1.clientWidth + 0.5 && size > 16) {
      size -= 0.5;
      h1.style.fontSize = `${size}px`;
    }
    const titleEl = document.getElementById('title');
    const shift = titleEl.classList.contains('show') ? 0 : 8; // 나타나기 전엔 8px 위에 있음
    const d = document.querySelector('#title .dates').getBoundingClientRect();
    document.documentElement.style.setProperty('--title-btn-top', `${Math.round(d.top + shift + d.height / 2 - 22)}px`);
  }

  const $ = (id) => document.getElementById(id);
  const sheet = $('sheet');
  const sheetHead = $('sheet-head');
  const dayN = $('day-n');
  const dayTheme = $('day-theme');
  const timeline = $('timeline');
  const daybar = $('daybar');
  const replayMini = $('replay-mini');

  let data = null;
  let current = 0;
  let pins = [];
  let level = 'mid';

  const map = () => window.Opening.map;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- 일정판 높이 ----------
  const daybarH = () => daybar.getBoundingClientRect().height;
  // 제목(두 줄일 수도 있음) 아래 끝 — 다이나믹 아일랜드 여백까지 포함된 실제 위치
  const titleBottom = () => {
    const dates = document.querySelector('#title .dates').getBoundingClientRect().bottom;
    const btn = replayMini.hidden ? 0 : replayMini.getBoundingClientRect().bottom;
    return Math.max(dates, btn);
  };
  const heights = () => {
    const H = window.innerHeight;
    const headH = sheetHead.getBoundingClientRect().height;
    const mid = Math.round(H * 0.42);
    const high = Math.round(H - daybarH() - titleBottom() - 16); // 위쪽 제목은 보이게
    // 가로 화면처럼 세로가 짧으면 '크게'가 '중간'보다 작아지지 않게
    return { low: headH, mid: Math.min(mid, Math.max(headH, high)), high: Math.max(high, headH) };
  };
  const setHeight = (px, animate = true) => {
    sheet.classList.toggle('dragging', !animate);
    sheet.style.height = `${px}px`;
  };
  const snapTo = (name) => {
    level = name;
    setHeight(heights()[name]);
    fitDay(true);
  };

  // ---------- 지도 ----------
  const padding = () => ({
    top: titleBottom() + 20,
    bottom: heights()[level] + daybarH() + 28,
    left: 40,
    right: 40,
  });

  // 지도 이동: 위로 튀었다 내려오는 비행(flyTo) 대신, 미끄러지듯 부드럽게(ease) 이동
  const MOVE_MS = 700;
  const smooth = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const fitDay = (animate) => {
    const day = data.days[current];
    const pts = day.places.map((p) => p.lnglat);
    if (!pts.length) return 0;
    const duration = animate && !reduceMotion ? MOVE_MS : 0;
    if (pts.length === 1) {
      map().easeTo({ center: pts[0], zoom: 12.5, offset: offset(), duration, easing: smooth, essential: true });
    } else {
      const b = pts.reduce((acc, p) => acc.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
      map().fitBounds(b, { padding: padding(), maxZoom: 15, duration, easing: smooth, linear: true, essential: true });
    }
    return duration;
  };

  // 한 지점을 보여 줄 때: 일정판에 가리지 않는 영역의 가운데로 (지도 여백 설정은 건드리지 않음)
  const offset = () => {
    const p = padding();
    return [0, (p.top - p.bottom) / 2];
  };

  const ensureRouteLayer = () => {
    const m = map();
    if (m.getSource('day-route')) return;
    m.addSource('day-route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
    m.addLayer({ id: 'day-route', type: 'line', source: 'day-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#c8643f', 'line-width': 2.5, 'line-opacity': 0, 'line-opacity-transition': { duration: 450, delay: 0 },
        'line-dasharray': [1.5, 2] } });
  };

  // 오프닝 항로(금색 곡선)는 일정 화면에서 숨김
  // 일정 화면에선 오프닝 항로(금색 곡선)와 잔글씨(물·동네 이름 등)를 숨겨 번호 핀이 잘 보이게
  // (04-design/design.md '일정 화면 다듬기')
  const QUIET_LABELS = /^(waterway_line_label|water_name_|label_|poi)/;
  const showFlightRoute = (on) => {
    const m = map();
    if (!m) return;
    for (const id of ['route-glow', 'route-line']) {
      if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    }
    for (const l of m.getStyle().layers) {
      if (QUIET_LABELS.test(l.id)) m.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none');
    }
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const PIN_GAP = 70; // 핀이 하나씩 나타나는 간격 (ms)

  const clearPins = () => {
    pins.forEach((p) => p.marker.remove());
    pins = [];
    const m = map();
    if (m?.getSource('day-route')) {
      m.setPaintProperty('day-route', 'line-opacity', 0);
      m.getSource('day-route').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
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
      const marker = new maplibregl.Marker({ element: wrap }).setLngLat(p.lnglat).addTo(map());
      pins.push({ num: p.num, marker, el });
    });
    await sleep(reduceMotion ? 0 : day.places.length * PIN_GAP + 200);
    if (token !== drawToken) return;
    map().getSource('day-route').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: day.places.map((p) => p.lnglat) } });
    map().setPaintProperty('day-route', 'line-opacity', 0.8);
  };

  const focusPlace = (num) => {
    const day = data.days[current];
    const spots = day.places.filter((p) => p.num === num);
    if (!spots.length) return;
    pins.forEach((p) => p.el.classList.toggle('active', p.num === num));
    timeline.querySelectorAll('.item').forEach((li) => li.classList.toggle('active', +li.dataset.num === num));
    map().easeTo({ center: spots[0].lnglat, zoom: Math.max(map().getZoom(), 15), offset: offset(),
      duration: reduceMotion ? 0 : MOVE_MS, easing: smooth, essential: true });
  };

  // ---------- 날짜 버튼 ----------
  const buildDaybar = () => {
    daybar.innerHTML = data.days.map((d, i) =>
      `<button type="button" class="day-chip" data-i="${i}" aria-label="${d.n}일차 ${esc(d.label)} ${esc(d.dow)}요일">` +
      `<b>${esc(d.label)}</b><span>${esc(d.dow)}</span></button>`).join('');
    daybar.querySelectorAll('.day-chip').forEach((b) => b.addEventListener('click', () => selectDay(+b.dataset.i)));
  };

  // ---------- 하루 타임라인 ----------
  const renderTimeline = (day) => {
    dayN.textContent = `${day.n}일차 · ${day.label} (${day.dow})`;
    dayTheme.textContent = day.theme;
    timeline.innerHTML = day.items.map((it) => {
      const [start, end] = it.time.split('~').map((t) => t.trim());
      const mark = it.num ? `<span class="mark num">${it.num}</span>` : '<span class="mark dot"></span>';
      // '○○ 무료 관람' / '○○ 유료 관람' → 글자는 '○○ 관람', 뒤에 색 꼬리표 (04-design/design.md)
      const fee = /\s(무료|유료) 관람$/.exec(it.text);
      const text = fee ? it.text.replace(/\s(무료|유료) 관람$/, ' 관람') : it.text;
      const tag = fee ? (fee[1] === '무료' ? '<span class="tag free">무료</span>' : '<span class="tag paid">유료 · 패스</span>') : '';
      return `<li class="item${it.num ? ' has-place' : ''}"${it.num ? ` data-num="${it.num}"` : ''}>` +
        `<span class="time"><b>${esc(start)}</b>${end ? `<small>~${esc(end)}</small>` : ''}</span>` +
        `${mark}<div class="body"><p class="text">${esc(text)}${tag}</p>${it.memo ? `<p class="memo">${esc(it.memo)}</p>` : ''}</div></li>`;
    }).join('');
    timeline.querySelectorAll('.item.has-place').forEach((li) => li.addEventListener('click', () => focusPlace(+li.dataset.num)));
    timeline.scrollTop = 0;
  };

  // 날짜를 빠르게 연달아 눌러도 마지막에 누른 날짜만 그리도록 번호표를 붙인다
  let drawToken = 0;

  const selectDay = async (i) => {
    if (!data || i < 0 || i >= data.days.length) return;
    const token = ++drawToken;
    current = i;
    const day = data.days[i];
    daybar.querySelectorAll('.day-chip').forEach((b, j) => {
      b.classList.toggle('on', j === i);
      b.setAttribute('aria-pressed', j === i);
    });
    daybar.children[i]?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
    renderTimeline(day);

    // 1) 이전 핀 사라짐 → 2) 지도 이동 → 3) 새 핀 차례로 등장 → 4) 점선
    await hidePins();
    if (token !== drawToken) return;
    clearPins();
    const moving = fitDay(true);
    await sleep(moving + 40);
    if (token !== drawToken) return;
    await showPins(day, token);
  };

  const todayIndex = () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
    const i = data.days.findIndex((d) => d.date === today);
    return i > -1 ? i : 0;
  };

  // ---------- 손잡이 끌기 / 눌러서 크기 바꾸기 ----------
  let drag = null;
  sheetHead.addEventListener('pointerdown', (e) => {
    drag = { y: e.clientY, h: sheet.getBoundingClientRect().height, moved: false };
    try { sheetHead.setPointerCapture(e.pointerId); } catch { /* 일부 브라우저 */ }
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
    if (wasTap) return snapTo(level === 'high' ? 'mid' : level === 'mid' ? 'high' : 'mid');
    const h = sheet.getBoundingClientRect().height;
    const hs = heights();
    const nearest = Object.entries(hs).sort((a, b) => Math.abs(a[1] - h) - Math.abs(b[1] - h))[0][0];
    snapTo(nearest);
  };
  sheetHead.addEventListener('pointerup', endDrag);
  sheetHead.addEventListener('pointercancel', endDrag);

  // ---------- 일정판을 옆으로 밀면 이전/다음 날 ----------
  let swipe = null;
  sheet.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    swipe = { x: t.clientX, y: t.clientY };
  }, { passive: true });
  sheet.addEventListener('touchend', (e) => {
    if (!swipe) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - swipe.x;
    const dy = t.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) selectDay(current + (dx < 0 ? 1 : -1));
  }, { passive: true });

  window.addEventListener('resize', () => {
    fitTitle();
    if (!sheet.hidden) setHeight(heights()[level], false);
  });

  replayMini.addEventListener('click', () => window.Opening.replay());

  // ---------- 밖에서 부르는 것 ----------
  const show = (d) => {
    data = d;
    buildDaybar();
    daybar.hidden = false;
    sheet.hidden = false;
    replayMini.hidden = false;
    document.body.classList.add('trip-on');
    fitTitle();
    level = 'mid';
    map().setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    showFlightRoute(false);
    requestAnimationFrame(() => {
      setHeight(heights().mid, false);
      selectDay(todayIndex());
    });
  };

  const hide = () => {
    document.body.classList.remove('trip-on');
    daybar.hidden = true;
    sheet.hidden = true;
    replayMini.hidden = true;
    if (window.Opening?.map) { clearPins(); showFlightRoute(true); }
  };

  window.Trip = { hasKey: !!key, whenReady, show, hide };
})();
