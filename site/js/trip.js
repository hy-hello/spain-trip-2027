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

  // ---------- 앱 스타일 화면 조각 (03-specs/02-day-view.md '앱처럼 다시 만들기') ----------
  const I = window.TripIcons;
  const make = (tag, props, html = '') => { const el = Object.assign(document.createElement(tag), props); el.innerHTML = html; return el; };
  // 지도 위 세로 버튼 묶음
  const tools = make('div', { id: 'map-tools', hidden: true });
  const toolBtn = (label, icon, fn) => {
    const b = make('button', { type: 'button', onclick: fn }, icon);
    b.setAttribute('aria-label', label);
    tools.append(b);
    return b;
  };
  // 위쪽에는 상세정보(i) 버튼 하나만 (2026-12-27 사용자 요청)
  toolBtn('상세정보 보기', I.info, () => window.TripInfo?.open());
  // 일정판 머리: 날짜 타일, 접기 버튼, 상태 띠
  const dateTile = make('span', { className: 'date-tile' });
  dateTile.setAttribute('aria-hidden', 'true');
  const foldBtn = make('button', { type: 'button', className: 'fold' }, I.close + I.up);
  const statusBar = make('div', { className: 'day-status' });

  const map = () => window.Opening.map;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- 일정판 높이 ----------
  const daybarH = () => daybar.getBoundingClientRect().height;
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
  const snapTo = (name) => {
    level = name;
    sheet.dataset.level = name;
    foldBtn.setAttribute('aria-label', name === 'low' ? '일정 펼치기' : '일정 접고 지도 크게 보기');
    setHeight(heights()[name]);
    fitDay(true);
  };

  // ---------- 지도 ----------
  const padding = () => ({
    top: topEdge() + 24,
    bottom: heights()[level] + daybarH() + 28,
    left: 36,
    right: 84, // 오른쪽 세로 버튼 묶음 자리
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
    return [(p.left - p.right) / 2, (p.top - p.bottom) / 2];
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
    daybar.innerHTML = `<button type="button" class="home-chip" aria-label="여행 홈">${I.home}<span>홈</span></button>` + data.days.map((d, i) =>
      `<button type="button" class="day-chip" data-i="${i}" aria-label="${d.n}일차 ${esc(d.label)} ${esc(d.dow)}요일">` +
      `<b>${esc(d.label)}</b><span>${esc(d.dow)}</span></button>`).join('');
    daybar.querySelectorAll('.day-chip').forEach((b) => b.addEventListener('click', () => selectDay(+b.dataset.i)));
    daybar.querySelector('.home-chip').addEventListener('click', () => setHome(true));
  };
  const markDay = () => {
    const atHome = !!home && !home.hidden;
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
  const mins = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
  const span = (n) => [Math.floor(n / 60) && `${Math.floor(n / 60)}시간`, n % 60 && `${n % 60}분`].filter(Boolean).join(' ');
  const madridNow = () => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
  };
  const daysUntil = (date) => Math.round((Date.parse(date) - Date.parse(madridNow().date)) / 86400000);
  const startOf = (it) => it.time.split('~')[0].trim();

  // 상태 띠: 여행 전에는 며칠 뒤, 여행 중에는 다음 일정까지 남은 시간
  const renderStatus = () => {
    const day = data.days[current];
    const left = daysUntil(day.date);
    const first = day.items[0];
    const summary = `일정 ${day.items.length}개 · 장소 ${new Set(day.places.map((p) => p.num)).size}곳`;
    let main = `<b>${left}일 뒤</b> · ${esc(startOf(first))}에 시작`;
    let sub = summary;
    if (left < 0) main = '다녀온 날이에요';
    if (left === 0) {
      const now = madridNow().min;
      const next = day.items.find((it) => mins(startOf(it)) > now);
      main = next ? `다음 일정까지 <b>${span(mins(startOf(next)) - now)}</b>` : '오늘 일정을 거의 마쳤어요';
      sub = next ? `${esc(startOf(next))} ${esc(next.text)}` : summary;
    }
    const html = `<p>${main}</p><small>${sub}</small>`;
    if (statusBar.innerHTML !== html) statusBar.innerHTML = html;
  };

  const renderTimeline = (day) => {
    const [, m, d] = day.date.split('-').map(Number);
    dateTile.innerHTML = `<small>${m}월</small><b>${d}</b>`;
    dayN.textContent = `${day.n}일차 · ${day.dow}요일`;
    dayTheme.textContent = day.theme;
    renderStatus();
    timeline.innerHTML = day.items.map((it) => {
      const [start, end] = it.time.split('~').map((x) => x.trim());
      // '○○ 무료 관람' / '○○ 유료 관람' → 글자는 '○○ 관람', 색 꼬리표 (04-design/design.md)
      const fee = /\s(무료|유료) 관람$/.exec(it.text);
      const text = fee ? it.text.replace(/\s(무료|유료) 관람$/, ' 관람') : it.text;
      const tag = fee ? (fee[1] === '무료' ? '<span class="tag free">무료</span>' : '<span class="tag paid">유료 · 패스</span>') : '';
      const long = end ? mins(end) - mins(start) : 0;
      const name = `<span class="kind">${I.kind(it.text)}</span><span class="text">${esc(text)}</span>${it.num ? I.next : ''}`;
      return `<li class="item${it.num ? ' has-place' : ''}"${it.num ? ` data-num="${it.num}"` : ''}>` +
        (it.num ? `<button type="button" class="item-name">${name}</button>` : `<p class="item-name">${name}</p>`) +
        `<p class="time"><b>${esc(start)}</b>${end ? `<small>~ ${esc(end)}</small>` : ''}</p>` +
        (it.num || tag ? `<div class="side">${it.num ? `<span class="gate" aria-label="지도 ${it.num}번">${I.pin}${it.num}</span>` : ''}${tag}</div>` : '') +
        `${it.memo ? `<p class="memo">${esc(it.memo)}</p>` : ''}` +
        `<p class="long">${long > 0 ? `${I.clock}${span(long)}` : ''}</p></li>`;
    }).join('') + (data.info?.length ? '<li class="day-links">' +
      `<button type="button" data-tab="stay"><span class="kind">${I.bed}</span><b>숙소</b><small>주소와 지도 열기</small></button>` +
      `<button type="button" data-tab="bookings"><span class="kind">${I.ticket}</span><b>예매</b><small>표와 예약 확인</small></button></li>` : '');
    timeline.querySelectorAll('.item.has-place').forEach((li) => li.addEventListener('click', () => focusPlace(+li.dataset.num)));
    timeline.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => window.TripInfo?.open(b.dataset.tab)));
    timeline.scrollTop = 0;
  };

  // 날짜를 빠르게 연달아 눌러도 마지막에 누른 날짜만 그리도록 번호표를 붙인다
  let drawToken = 0;

  const selectDay = async (i, keepHome = false) => {
    if (!data || i < 0 || i >= data.days.length) return;
    const token = ++drawToken;
    current = i;
    const day = data.days[i];
    if (!keepHome) setHome(false);
    markDay();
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
    return data.days.findIndex((d) => d.date === madridNow().date);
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
  foldBtn.addEventListener('pointerdown', (e) => e.stopPropagation()); // 손잡이 끌기와 겹치지 않게
  foldBtn.addEventListener('click', () => snapTo(level === 'low' ? 'mid' : 'low'));

  // 가족용 화면에서만 조각을 끼워 넣는다 (공개 화면은 그대로)
  const mountApp = () => {
    if (tools.isConnected) return;
    document.body.append(tools, topCover);
    sheetHead.append(dateTile, foldBtn);
    // 연두색 상태 띠('며칠 뒤 시작')는 사용자 요청으로 뺌 (2026-12-27)
    addPlaceNames();
    requestAnimationFrame(trackTopColor);
  };

  // ---------- 확대하면 가게·건물 이름 (지도 데이터의 poi) ----------
  // 지도 데이터에 한국어 이름이 거의 없어서: 한국어 이름이 있으면 그것, 없으면 한국어 종류 + 원래 이름(작게)
  const PLACE_KO = {"clothes": "옷 가게", "shoes": "신발 가게", "convenience": "편의점", "gift": "기념품 가게", "beauty": "미용실", "jewelry": "보석 가게", "optician": "안경점", "travel_agency": "여행사", "mobile_phone": "휴대폰 가게", "furniture": "가구점", "florist": "꽃집", "tobacco": "담배 가게", "cosmetics": "화장품 가게", "perfumery": "향수 가게", "confectionery": "과자점", "stationery": "문구점", "copyshop": "복사점", "tattoo": "타투", "hardware": "철물점", "tailor": "수선집", "antiques": "골동품 가게", "massage": "마사지", "toys": "장난감 가게", "sports": "스포츠용품", "fabric": "원단 가게", "bag": "가방 가게", "books": "서점", "supermarket": "슈퍼마켓", "greengrocer": "채소 가게", "deli": "식료품점", "marketplace": "시장", "pub": "펍", "nightclub": "클럽", "hotel": "호텔", "guest_house": "게스트하우스", "hostel": "호스텔", "bus_stop": "버스 정류장", "subway_entrance": "지하철 입구", "subway": "지하철역", "clinic": "병원", "hospital": "병원", "kindergarten": "유치원", "christian": "성당·교회", "artwork": "예술 작품", "arts_centre": "문화 센터", "charging_station": "충전소", "musical_instrument": "악기점", "alcohol": "주류 판매점", "car_repair": "정비소", "community_centre": "커뮤니티 센터", "diplomatic": "대사관·영사관", "government": "관공서", "estate_agent": "부동산", "insurance": "보험", "lawyer": "법률 사무소", "company": "회사", "ngo": "단체", "association": "협회", "interior_decoration": "인테리어 가게", "laundry": "세탁소", "dry_cleaning": "세탁소", "bakery": "빵집", "ice_cream": "아이스크림", "restaurant": "식당", "bar": "바", "cafe": "카페", "fast_food": "패스트푸드", "beer": "펍", "lodging": "숙소", "hairdresser": "미용실", "bank": "은행", "art_gallery": "갤러리", "grocery": "식료품점", "library": "도서관", "school": "학교", "pharmacy": "약국", "place_of_worship": "성당·교회", "dentist": "치과", "theatre": "극장", "atm": "ATM", "park": "공원", "museum": "박물관·미술관", "parking": "주차장", "attraction": "명소", "garden": "정원", "railway": "역", "monument": "기념물", "doctors": "의원", "veterinary": "동물병원", "butcher": "정육점", "sports_centre": "스포츠 센터", "college": "대학", "music": "음반 가게", "cinema": "영화관", "police": "경찰서", "post": "우체국", "town_hall": "시청·구청", "toilets": "화장실", "castle": "성", "stadium": "경기장", "fuel": "주유소", "car": "자동차", "bicycle": "자전거", "swimming": "수영장", "zoo": "동물원", "shop": "가게", "office": "사무실"};
  const placeLabel = () => {
    const pairs = Object.entries(PLACE_KO).flat();
    const kind = ['match', ['get', 'subclass'], ...pairs, ['match', ['get', 'class'], ...pairs, '']];
    return ['case',
      ['has', 'name:ko'], ['get', 'name:ko'],
      ['!=', kind, ''], ['format', kind, { 'font-scale': 1 }, '\n', {}, ['get', 'name'], { 'font-scale': 0.82, 'text-color': '#9a826c' }],
      ['get', 'name']];
  };
  const addPlaceNames = () => {
    const m = map();
    if (m.getLayer('place-names')) return;
    m.addLayer({ id: 'place-names', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 15,
      filter: ['all', ['has', 'name'], ['<=', ['coalesce', ['get', 'rank'], 99], ['step', ['zoom'], 6, 16, 14, 17, 99]]],
      layout: {
        'text-field': placeLabel(),
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10.5, 18, 12.5],
        'text-max-width': 8,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
        'text-padding': 4,
      },
      paint: { 'text-color': '#7a5f49', 'text-halo-color': 'rgba(251, 246, 236, 0.95)', 'text-halo-width': 1.4 } });
  };

  // ---------- 아이폰 위쪽(상태 표시줄·주소창) 색: 화면 맨 위에 보이는 색을 따라감 ----------
  // 맨 위에 불투명한 띠를 깔고 그 색을 계속 바꾼다. 사파리는 이 색으로 위쪽을 칠한다. 오프닝 중에는 꺼 둠.
  const topCover = make('div', { className: 'top-cover' });
  const HOME_BROWN = [141, 59, 31];
  const FACE = '#fffdf8';
  const MAP_CREAM = '#f4ecdd';
  let heroRows = null; // 홈 사진의 줄별 평균 색 (홈 폭 기준 px)
  const heroImg = new Image();
  heroImg.src = 'assets/images/madrid-metropolis.jpg';
  const sampleHero = (img, width) => {
    const h = Math.round(img.naturalHeight * width / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = 24; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 24, h);
    const px = g.getImageData(0, 0, 24, h).data;
    heroRows = [];
    for (let y = 0; y < h; y++) {
      let r = 0, gg = 0, b = 0;
      for (let x = 0; x < 24; x++) { const i = (y * 24 + x) * 4; r += px[i]; gg += px[i + 1]; b += px[i + 2]; }
      heroRows.push([r / 24, gg / 24, b / 24]);
    }
  };
  // .hero 배경과 같은 계산: 사진 위에 150px부터 갈색이 덮이기 시작해 350px에서 완전히 갈색
  const heroColor = (y) => {
    const a = y < 150 ? 0 : y < 285 ? 0.86 * (y - 150) / 135 : y < 350 ? 0.86 + 0.14 * (y - 285) / 65 : 1;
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
  const trackTopColor = () => {
    requestAnimationFrame(trackTopColor);
    const on = document.body.classList.contains('trip-on');
    topCover.hidden = !on;
    if (!on) { if (lastTop) { lastTop = ''; document.documentElement.style.backgroundColor = ''; } return; }
    if (home && !home.hidden) {
      if (!heroRows && heroImg.complete && heroImg.naturalWidth) sampleHero(heroImg, home.clientWidth);
      // 띠 바로 아래에 보이는 홈 내용의 색 (홈은 화면 맨 위에서 시작)
      const y = home.querySelector('.home-scroll').scrollTop + topCover.getBoundingClientRect().height;
      paintTop(`rgb(${heroColor(y).join(',')})`);
    } else {
      // 일정판을 위로 끝까지 올리면 판 색, 아니면 지도 색
      const top = sheet.hidden ? Infinity : sheet.getBoundingClientRect().top;
      paintTop(top <= topCover.getBoundingClientRect().bottom + 1 ? FACE : MAP_CREAM);
    }
  };

  // ---------- 여행 홈 ----------
  let home = null;
  const setHome = (on) => {
    if (!home) return;
    home.hidden = !on;
    sheet.inert = on;
    tools.inert = on;
    document.body.classList.toggle('home-on', on);
    markDay();
  };

  // ---------- 밖에서 부르는 것 ----------
  const show = (d) => {
    data = d;
    mountApp();
    if (!home) {
      home = window.TripHome.build(d, { daysUntil, openDay: (i) => selectDay(i) });
      document.body.append(home);
    }
    home.classList.remove('enter');
    tools.hidden = false;
    buildDaybar();
    daybar.hidden = false;
    sheet.hidden = false;
    document.body.classList.add('trip-on');
    fitTitle();
    level = 'mid';
    sheet.dataset.level = level;
    foldBtn.setAttribute('aria-label', '일정 접고 지도 크게 보기');
    map().setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    showFlightRoute(false);
    requestAnimationFrame(() => {
      setHeight(heights().mid, false);
      const today = todayIndex(); // 여행 중이면 오늘 일정, 아니면 여행 홈부터
      if (today < 0) setHome(true);
      selectDay(Math.max(today, 0), today < 0);
    });
  };

  // 오프닝에서 마드리드로 확대되는 동안 여행 홈을 천천히 띄운다 (여행 중이 아닐 때만)
  const enterHome = (d) => {
    data = d;
    if (todayIndex() >= 0) return false;
    if (!home) {
      home = window.TripHome.build(d, { daysUntil, openDay: (i) => selectDay(i) });
      document.body.append(home);
    }
    document.body.classList.add('trip-on', 'home-on');
    buildDaybar();
    daybar.classList.add('enter');
    daybar.hidden = false;
    home.classList.add('enter');
    home.hidden = false;
    markDay();
    return true;
  };

  const hide = () => {
    drawToken += 1; // 그리던 핀이 오프닝 위에 뒤늦게 나타나지 않게
    document.body.classList.remove('trip-on');
    daybar.hidden = true;
    sheet.hidden = true;
    replayMini.hidden = true;
    tools.hidden = true;
    daybar.classList.remove('enter');
    if (home) { home.hidden = true; home.classList.remove('enter'); sheet.inert = false; tools.inert = false; document.body.classList.remove('home-on'); }
    if (window.Opening?.map) { clearPins(); showFlightRoute(true); }
  };

  window.Trip = { hasKey: !!key, whenReady, show, hide, enterHome };
})();
