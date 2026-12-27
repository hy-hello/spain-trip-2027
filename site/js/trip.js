// 날짜별 일정 화면 — 설계도: 03-specs/02-day-view.md, 03-specs/03-private-details.md
// 링크의 #k= 열쇠로 data/trip.enc 를 풀어서 보여 준다. 열쇠가 없거나 틀리면 아무것도 보여 주지 않는다.
(() => {
  const keyMatch = location.hash.match(/(?:^#|&)k=([A-Za-z0-9_-]{43})/);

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
  const whenReady = keyMatch ? unlock(keyMatch[1]).catch(() => null) : Promise.resolve(null);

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
  const heights = () => {
    const H = window.innerHeight;
    const headH = sheetHead.getBoundingClientRect().height;
    return {
      low: headH,
      mid: Math.round(H * 0.42),
      high: Math.round(H - daybarH() - 120), // 위쪽 제목은 보이게
    };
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
    top: 130,
    bottom: heights()[level] + daybarH() + 28,
    left: 40,
    right: 40,
  });

  const fitDay = (animate) => {
    const day = data.days[current];
    const pts = day.places.map((p) => p.lnglat);
    if (!pts.length) return;
    const duration = animate ? 900 : 0;
    if (pts.length === 1) {
      map().flyTo({ center: pts[0], zoom: 12.5, offset: offset(), duration, essential: true });
    } else {
      const b = pts.reduce((acc, p) => acc.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
      map().fitBounds(b, { padding: padding(), maxZoom: 15, duration, essential: true });
    }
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
      paint: { 'line-color': '#e8c27a', 'line-width': 2, 'line-opacity': 0.75, 'line-dasharray': [1.5, 2] } });
  };

  // 오프닝 항로(금색 곡선)는 일정 화면에서 숨김
  const showFlightRoute = (on) => {
    for (const id of ['route-glow', 'route-line']) {
      if (map()?.getLayer(id)) map().setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    }
  };

  const clearPins = () => {
    pins.forEach((p) => p.marker.remove());
    pins = [];
    const src = map()?.getSource('day-route');
    if (src) src.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } });
  };

  const drawPins = (day) => {
    clearPins();
    ensureRouteLayer();
    for (const p of day.places) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'num-pin';
      el.textContent = p.num;
      el.setAttribute('aria-label', `${p.num}. ${p.name}`);
      el.addEventListener('click', () => focusPlace(p.num));
      const marker = new maplibregl.Marker({ element: el }).setLngLat(p.lnglat).addTo(map());
      pins.push({ num: p.num, marker, el });
    }
    map().getSource('day-route').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: day.places.map((p) => p.lnglat) } });
  };

  const focusPlace = (num) => {
    const day = data.days[current];
    const spots = day.places.filter((p) => p.num === num);
    if (!spots.length) return;
    pins.forEach((p) => p.el.classList.toggle('active', p.num === num));
    timeline.querySelectorAll('.item').forEach((li) => li.classList.toggle('active', +li.dataset.num === num));
    map().flyTo({ center: spots[0].lnglat, zoom: Math.max(map().getZoom(), 15), offset: offset(), duration: 800, essential: true });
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
      return `<li class="item${it.num ? ' has-place' : ''}"${it.num ? ` data-num="${it.num}"` : ''}>` +
        `<span class="time"><b>${esc(start)}</b>${end ? `<small>~${esc(end)}</small>` : ''}</span>` +
        `${mark}<div class="body"><p class="text">${esc(it.text)}</p>${it.memo ? `<p class="memo">${esc(it.memo)}</p>` : ''}</div></li>`;
    }).join('');
    timeline.querySelectorAll('.item.has-place').forEach((li) => li.addEventListener('click', () => focusPlace(+li.dataset.num)));
    timeline.scrollTop = 0;
  };

  const selectDay = (i) => {
    if (!data || i < 0 || i >= data.days.length) return;
    current = i;
    const day = data.days[i];
    daybar.querySelectorAll('.day-chip').forEach((b, j) => {
      b.classList.toggle('on', j === i);
      b.setAttribute('aria-pressed', j === i);
    });
    daybar.children[i]?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
    renderTimeline(day);
    drawPins(day);
    fitDay(true);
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

  window.Trip = { whenReady, show, hide };
})();
