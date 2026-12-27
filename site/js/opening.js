// 오프닝 비행 & 도착 확대 — 설계도: 03-specs/01-opening-flight.md
(async () => {
  // 장소 좌표 [경도, 위도]
  const ICN = [126.4505, 37.4602];     // 인천국제공항
  const MAD = [-3.5676, 40.4983];      // 마드리드 바라하스 공항
  const MADRID = [-3.7038, 40.4168];   // 마드리드 시내 (솔 광장 근처)
  const SPAIN = [[-9.6, 35.9], [3.4, 43.9]];

  // 시간 (설계도의 처음 값)
  const TITLE_DELAY = 300;
  const FLIGHT_MS = 5000;   // 2026-12-27: 처음(4500)의 0.9배 속도
  const TO_SPAIN_MS = 1500;
  const TO_MADRID_MS = 1900;
  const MADRID_ZOOM = 12;

  const titleEl = document.getElementById('title');
  const skipBtn = document.getElementById('skip');
  const replayBtn = document.getElementById('replay');
  const noticeEl = document.getElementById('notice');

  // 링크에 열쇠(#k=)가 있는지 — 설계도: 03-specs/03-private-details.md
  const hasKey = window.Trip.hasKey;

  // 열쇠로 일정이 풀렸을 때만 '밤 → 낮' 연출 (공개 화면은 지금처럼 어두운 지도 고정)
  const DAY = !!(await window.Trip.whenReady);
  const GOLD_LINE = DAY ? '#d4a24c' : '#e8c27a';

  // 가운데 안내 카드에 마드리드 점이 가리지 않게, 지도 중심을 위로 올림
  const finalPadding = () => (hasKey ? {} : { bottom: 240 });

  // 인천 → 마드리드 곡선 항로 (지구 위 최단 경로)
  const route = turf.greatCircle(turf.point(ICN), turf.point(MAD), { npoints: 400 }).geometry.coordinates;
  const routeBounds = (() => {
    const [w, s, e, n] = turf.bbox(turf.lineString(route));
    return [[w, s], [e, n]];
  })();

  // 화면 크기에 맞춘 여백: 위는 제목, 아래는 버튼 자리
  // 가족용 화면은 제목이 두 줄일 수 있고 다이나믹 아일랜드 여백도 있어서, 제목 실제 높이에 맞춘다
  const worldPadding = () => (DAY
    ? { top: document.querySelector('#title .dates').getBoundingClientRect().bottom + 28, bottom: 110, left: 28, right: 28 }
    : { top: 130, bottom: 110, left: 28, right: 28 });

  const map = new maplibregl.Map({
    container: 'map',
    style: `https://tiles.openfreemap.org/styles/${DAY ? 'positron' : 'dark'}`,
    bounds: routeBounds,
    fitBoundsOptions: { padding: worldPadding() },
    attributionControl: false,
    interactive: false,
    renderWorldCopies: false,
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');

  // 비행기: 배경 없이 모양만 (위쪽을 향한 모양 → 방향만큼 회전)
  const planeEl = document.createElement('div');
  planeEl.className = 'plane';
  planeEl.innerHTML =
    '<div class="plane-shape"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" ' +
    'd="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/></svg></div>';
  const plane = new maplibregl.Marker({ element: planeEl, rotationAlignment: 'map', pitchAlignment: 'map' });

  const makeDot = (label) => {
    const el = document.createElement('div');
    el.className = 'dot';
    el.innerHTML = `<span class="dot-label">${label}</span>`;
    return el;
  };
  const icnDot = new maplibregl.Marker({ element: makeDot('인천') }).setLngLat(ICN);
  const madDot = new maplibregl.Marker({ element: makeDot('마드리드') }).setLngLat(MAD);

  const pinEl = document.createElement('div');
  pinEl.className = 'pin';
  pinEl.innerHTML = '<span class="pin-label">마드리드</span>';
  const madridPin = new maplibregl.Marker({ element: pinEl }).setLngLat(MADRID);

  // 지도 글씨를 한국어로 (한국어 이름이 없으면 원래 이름)
  const useKoreanLabels = () => {
    for (const layer of map.getStyle().layers) {
      if (layer.type !== 'symbol') continue;
      if (/^(road_oneway|highway_name|highway-name|highway-shield|road_shield)/.test(layer.id)) {
        map.setLayoutProperty(layer.id, 'visibility', 'none'); // 깔끔하게: 도로 글씨·일방통행 화살표 숨김
        continue;
      }
      if (!map.getLayoutProperty(layer.id, 'text-field')) continue;
      map.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:ko'], ['get', 'name']]);
    }
  };

  // 비행하는 동안에는 지도 위 나라·도시 글씨를 숨겨 겹치지 않게
  const placeLayers = () => map.getStyle().layers.filter((l) => /^(place_|label_)/.test(l.id)).map((l) => l.id);
  const showPlaceLabels = (on) => {
    for (const id of placeLayers()) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  };

  // 지도 출처 표시는 작은 (i) 버튼으로 접어 둠
  const collapseAttribution = () => {
    document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  };

  const setLine = (coords) => {
    map.getSource('route').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords } });
  };

  const addRouteLayers = () => {
    map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } } });
    map.addLayer({ id: 'route-glow', type: 'line', source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': GOLD_LINE, 'line-width': 8, 'line-opacity': 0.18, 'line-blur': 4 } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': GOLD_LINE, 'line-width': 2.2 } });
  };

  // ---------- 블랙 밤 지도 (열쇠 화면 전용, 03-specs/01-opening-flight.md '블랙 평면 지도') ----------
  // 따뜻한 낮 지도 위에 검은 바다 + 짙은 회색 대륙 + 옅은 나라 경계선을 덮고(글씨 없음),
  // 스페인에 도착하면 덮개를 천천히 걷어 내어 낮 지도로 밝아진다.
  const SEA = '#0b0b0d';
  const LAND = '#2c2c31';
  const BORDER = '#6e6e76';
  const PURPLE = ['purple-sea', 'purple-land', 'purple-water'];
  let purpleStrength = 1;
  const box = (s, n) => ({ type: 'Feature', properties: {},
    geometry: { type: 'Polygon', coordinates: [[[-180, s], [180, s], [180, n], [-180, n], [-180, s]]] } });
  const setPurple = (strength) => {
    if (!DAY) return;
    purpleStrength = strength;
    for (const id of PURPLE) map.setPaintProperty(id, 'fill-opacity', strength);
    map.setPaintProperty('purple-border', 'line-opacity', 0.8 * strength);
  };
  const addPurpleLayers = () => {
    if (!DAY) return;
    map.addSource('purple-sea', { type: 'geojson', data: box(-85, 85) });
    map.addSource('purple-land', { type: 'geojson', data: box(-57, 85) }); // 남극은 바다색으로 숨김
    map.addLayer({ id: 'purple-sea', type: 'fill', source: 'purple-sea', paint: { 'fill-color': SEA, 'fill-antialias': false } });
    map.addLayer({ id: 'purple-land', type: 'fill', source: 'purple-land', paint: { 'fill-color': LAND, 'fill-antialias': false } });
    map.addLayer({ id: 'purple-water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water',
      paint: { 'fill-color': SEA, 'fill-antialias': true } });
    map.addLayer({ id: 'purple-border', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': BORDER, 'line-width': ['interpolate', ['linear'], ['zoom'], 0, 0.5, 4, 0.9], 'line-opacity': 0.8 } });
  };
  // 마드리드에서부터 낮이 둥글게 퍼져 나감:
  // 검은 지도 화면을 한 장 찍어 위에 덮고, 그 아래는 낮 지도로 바꾼 뒤,
  // 찍은 화면에 마드리드 중심의 둥근 구멍을 점점 키운다.
  const REVEAL_MS = 1600;
  const FEATHER = 90; // 구멍 가장자리 번짐 (px)
  let veil = null;
  const removeVeil = () => { veil?.remove(); veil = null; };
  const snapshot = () => new Promise((resolve) => {
    map.once('render', () => {
      const src = map.getCanvas();
      const c = document.createElement('canvas');
      c.width = src.width; c.height = src.height;
      c.getContext('2d').drawImage(src, 0, 0);
      resolve(c);
    });
    map.triggerRepaint();
  });
  const revealFromMadrid = (id) => new Promise(async (resolve) => {
    if (!DAY) return resolve();
    removeVeil();
    const c = await snapshot();
    if (id !== runId) return resolve();
    const box = map.getCanvas().getBoundingClientRect();
    c.className = 'reveal-veil';
    c.style.width = box.width + 'px';
    c.style.height = box.height + 'px';
    map.getCanvas().after(c); // 캔버스 바로 위, 마드리드 점 아래
    veil = c;
    setPurple(0);
    setRouteLook(false);
    const p = map.project(MAD);
    const far = Math.max(...[[0, 0], [box.width, 0], [0, box.height], [box.width, box.height]]
      .map(([x, y]) => Math.hypot(x - p.x, y - p.y))) + FEATHER;
    let start = 0;
    let themed = false;
    const step = (now) => {
      if (id !== runId || veil !== c) return resolve();
      if (!start) start = now;
      const t = Math.min((now - start) / REVEAL_MS, 1);
      const r = ease(t) * far;
      const m = `radial-gradient(circle at ${p.x}px ${p.y}px, transparent ${Math.max(0, r - FEATHER)}px, #000 ${r}px)`;
      c.style.webkitMaskImage = m;
      c.style.maskImage = m;
      // 밝음이 제목 쪽에 닿을 즈음 제목도 낮 테마로
      if (!themed && t > 0.55) { themed = true; setDayTheme(true); }
      if (t < 1) requestAnimationFrame(step); else { removeVeil(); resolve(); }
    };
    requestAnimationFrame(step);
  });

  // 밤에는 금색 점선 항로, 밝아지면 금색 실선으로
  const setRouteLook = (night) => {
    if (!DAY) return;
    map.setPaintProperty('route-line', 'line-dasharray', night ? [1.2, 1.8] : [1, 0]);
    map.setPaintProperty('route-line', 'line-width', night ? 2 : 2.2);
  };

  const setDayTheme = (on) => {
    document.body.classList.toggle('day', on);
    document.querySelector('meta[name="theme-color"]').setAttribute('content', on ? '#f4ecdd' : SEA);
  };

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  // 실행할 때마다 번호를 올려서, 건너뛰기·다시 보기 때 이전 실행을 멈춘다
  let runId = 0;
  let frame = 0;

  const flyPlane = (id) => new Promise((resolve) => {
    const last = route.length - 1;
    let start = 0;
    const step = (now) => {
      if (id !== runId) return resolve(false);
      if (!start) start = now;
      const t = Math.min((now - start) / FLIGHT_MS, 1);
      const pos = ease(t) * last;
      const i = Math.floor(pos);
      const a = route[i];
      const b = route[Math.min(i + 1, last)];
      const f = pos - i;
      const here = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

      setLine(route.slice(0, i + 1).concat([here]));
      plane.setLngLat(here);
      if (i < last) plane.setRotation(turf.bearing(turf.point(a), turf.point(b)));

      if (t < 1) frame = requestAnimationFrame(step);
      else resolve(true);
    };
    frame = requestAnimationFrame(step);
  });

  const moveDone = () => new Promise((r) => map.once('moveend', r));

  const finish = () => {
    cancelAnimationFrame(frame);
    map.stop();
    setLine(route);
    planeEl.classList.add('gone');
    icnDot.remove();
    madDot.remove();
    showPlaceLabels(true);
    map.jumpTo({ center: MADRID, zoom: MADRID_ZOOM, padding: finalPadding() });
    if (DAY) { removeVeil(); setPurple(0); setRouteLook(false); setDayTheme(true); }
    titleEl.classList.add('show');
    skipBtn.hidden = true;
    map.dragPan.enable();
    map.touchZoomRotate.enable();
    map.touchZoomRotate.disableRotation();
    map.scrollZoom.enable();
    map.doubleClickZoom.enable();

    // 열쇠로 일정이 풀렸으면 일정 화면, 아니면 가운데 안내 (03-specs/03-private-details.md)
    const id = runId;
    window.Trip.whenReady.then((data) => {
      if (id !== runId) return;
      if (data) return window.Trip.show(data);
      madridPin.addTo(map);
      noticeEl.hidden = false;
      replayBtn.hidden = false;
      if (hasKey) map.easeTo({ padding: { top: 0, bottom: 240, left: 0, right: 0 }, duration: 500 });
    });
  };

  const play = async () => {
    const id = ++runId;
    const alive = () => id === runId;

    // 처음 상태로 되돌림
    window.Trip.hide();
    map.stop();
    ['dragPan', 'touchZoomRotate', 'scrollZoom', 'doubleClickZoom'].forEach((h) => map[h].disable());
    noticeEl.hidden = true;
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.fitBounds(routeBounds, { padding: worldPadding(), animate: false });
    madridPin.remove();
    setLine([]);
    planeEl.classList.remove('gone');
    plane.setLngLat(ICN).setRotation(turf.bearing(turf.point(route[0]), turf.point(route[1]))).addTo(map);
    icnDot.addTo(map);
    madDot.addTo(map);
    showPlaceLabels(false);
    if (DAY) { removeVeil(); setDayTheme(false); setPurple(1); setRouteLook(true); }
    titleEl.classList.remove('show');
    replayBtn.hidden = true;
    skipBtn.hidden = false;

    // '동작 줄이기' 설정과 상관없이 항상 전체 장면을 보여 준다 (사용자 결정, 03-specs/01-opening-flight.md)
    // 1) 제목 등장
    await wait(TITLE_DELAY);
    if (!alive()) return;
    titleEl.classList.add('show');
    await wait(900);
    if (!alive()) return;

    // 2) 비행
    if (!(await flyPlane(id))) return;

    // 3) 도착 → 스페인 → 마드리드 확대
    planeEl.classList.add('gone');
    await wait(250);
    if (!alive()) return;
    icnDot.remove();
    showPlaceLabels(true);
    // 마드리드에 도착하면 그곳에서부터 낮이 둥글게 퍼진 뒤 스페인으로 확대
    await revealFromMadrid(id);
    if (!alive()) return;
    map.fitBounds(SPAIN, { padding: worldPadding(), duration: TO_SPAIN_MS, essential: true });
    await moveDone();
    if (!alive()) return;
    madDot.remove();
    map.flyTo({ center: MADRID, zoom: MADRID_ZOOM, padding: finalPadding(), duration: TO_MADRID_MS, curve: 1.2, essential: true });
    await moveDone();
    if (!alive()) return;

    finish();
  };

  window.Opening = { map, replay: play };

  skipBtn.addEventListener('click', () => { runId++; finish(); });
  // 사파리가 예전 화면을 그대로 되살려도(뒤로 가기·탭 다시 열기) 비행 장면부터 다시
  window.addEventListener('pageshow', (e) => { if (e.persisted && map.loaded()) play(); });
  replayBtn.addEventListener('click', play);

  // 가족용(낮) 지도: 모래색 땅, 청록 물, 올리브 공원, 따뜻한 길 (04-design/design.md '따뜻한 테마')
  const warmMap = () => {
    const set = (id, prop, val) => { if (map.getLayer(id)) map.setPaintProperty(id, prop, val); };
    const fills = { background: ['background-color', '#f4ecdd'], park: ['fill-color', '#dbe4c1'], landcover_wood: ['fill-color', '#d0ddb2'],
      water: ['fill-color', '#b5d4da'], landuse_residential: ['fill-color', '#efe4d1'], building: ['fill-color', '#e7d9c2'],
      'aeroway-area': ['fill-color', '#faf4e9'], road_area_pier: ['fill-color', '#f4ecdd'],
      landcover_ice_shelf: ['fill-color', '#f7f1e6'], landcover_glacier: ['fill-color', '#f7f1e6'] };
    for (const [id, [prop, val]] of Object.entries(fills)) set(id, prop, val);
    const lines = { waterway: '#a6cad2', highway_path: '#f6eddf', highway_minor: '#fffcf5', road_pier: '#f4ecdd',
      highway_major_casing: '#e4cfad', highway_major_inner: '#fff5df', highway_major_subtle: 'rgba(224,202,165,0.7)',
      highway_motorway_casing: '#ddbf88', highway_motorway_inner: '#f9e0aa', highway_motorway_subtle: 'rgba(221,191,136,0.6)',
      highway_motorway_bridge_casing: '#ddbf88', highway_motorway_bridge_inner: '#f9e0aa',
      tunnel_motorway_casing: '#e4cfad', tunnel_motorway_inner: '#f6eddf',
      railway: '#d6c5ad', railway_transit: '#d6c5ad', railway_service: '#d6c5ad',
      railway_dashline: '#f8f1e4', railway_transit_dashline: '#f8f1e4', railway_service_dashline: '#f8f1e4',
      'aeroway-taxiway': '#eadfcd', 'aeroway-runway-casing': '#eadfcd', 'aeroway-runway': '#faf4e9',
      boundary_2: '#c4a888', boundary_3: '#cdb699', boundary_disputed: '#cdb699' };
    for (const [id, val] of Object.entries(lines)) set(id, 'line-color', val);
    for (const l of map.getStyle().layers) {
      if (l.type !== 'symbol' || !map.getLayoutProperty(l.id, 'text-field')) continue;
      set(l.id, 'text-color', '#5a4636');
      set(l.id, 'text-halo-color', 'rgba(250,244,234,0.95)');
    }
  };

  map.on('load', () => {
    if (DAY) warmMap();
    useKoreanLabels();
    addPurpleLayers();
    addRouteLayers();
    collapseAttribution();
    play();
  });
})();
