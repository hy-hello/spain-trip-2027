// 오프닝 비행 & 도착 확대 — 설계도: 03-specs/01-opening-flight.md
(async () => {
  // 장소 좌표 [경도, 위도]
  const ICN = [126.4505, 37.4602];     // 인천국제공항
  const MAD = [-3.5676, 40.4983];      // 마드리드 바라하스 공항
  const MADRID = [-3.7038, 40.4168];   // 마드리드 시내 (솔 광장 근처)
  const SPAIN = [[-9.6, 35.9], [3.4, 43.9]];

  // 시간 (설계도의 처음 값)
  const TITLE_DELAY = 300;
  const FLIGHT_MS = 4500;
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

  // ---------- 밤 그림자 (열쇠 화면 전용) ----------
  // 밝은 지도 위에 검은 반투명 띠를 깔고, 경계(edge, 경도)보다 서쪽만 밤으로 덮는다.
  // 경계 근처는 여러 겹의 옅은 띠로 부드럽게 번지게 한다.
  // 밤: 짙은 남색 하늘 + 도시 불빛, 경계는 일출 그라데이션 (03-specs/01-opening-flight.md '야경과 일출')
  const NIGHT = 0.9;      // 가장 진한 밤의 농도
  const BAND = 46;        // 일출 그라데이션 폭 (경도)
  const STEPS = 64;       // 띠 개수가 많을수록 경계가 매끄러움
  // 낮(0) → 밤(1) 색: 호박색 → 장밋빛 → 보라 → 남색 → 깊은 밤
  const SKY = [[0, [243, 181, 98]], [0.22, [222, 120, 120]], [0.45, [112, 70, 140]], [0.7, [34, 40, 92]], [1, [10, 16, 48]]];
  const skyAt = (x) => {
    let i = 0;
    while (i < SKY.length - 2 && x > SKY[i + 1][0]) i++;
    const [x0, c0] = SKY[i];
    const [x1, c1] = SKY[i + 1];
    const f = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
    return `rgb(${c0.map((v, k) => Math.round(v + (c1[k] - v) * f)).join(',')})`;
  };
  let nightEdge = 200;
  let nightStrength = 1;
  const strip = (w, e, o, c) => ({ type: 'Feature', properties: { o, c },
    geometry: { type: 'Polygon', coordinates: [[[w, -85], [e, -85], [e, 85], [w, 85], [w, -85]]] } });
  const setNight = (edge, strength = 1) => {
    if (!DAY) return;
    nightEdge = edge;
    nightStrength = strength;
    const clamp = (x) => Math.max(-180, Math.min(180, x));
    const feats = [];
    const solidEast = clamp(edge - BAND);
    if (solidEast > -180) feats.push(strip(-180, solidEast, NIGHT * strength, skyAt(1)));
    for (let i = 0; i < STEPS; i++) {
      const e = clamp(edge - (i * BAND) / STEPS);
      const w = clamp(edge - ((i + 1) * BAND) / STEPS);
      const x = (i + 0.5) / STEPS;
      const soft = x * x * (3 - 2 * x); // smoothstep
      // 경계 근처는 노을빛이 살짝 더 보이게
      const o = Math.min(NIGHT, NIGHT * soft + 0.2 * Math.sin(Math.PI * Math.min(1, x * 1.6)));
      if (e > w) feats.push(strip(w, e, o * strength, skyAt(x)));
    }
    map.getSource('night').setData({ type: 'FeatureCollection', features: feats });
    // 도시 불빛: 밤 쪽에서만 켜지고, 해가 다가오면 꺼짐
    if (map.getLayer('city-lights')) {
      const lit = ['interpolate', ['linear'], ['get', 'lon'], edge - BAND * 0.62, 1, edge - BAND * 0.25, 0];
      map.setPaintProperty('city-lights', 'circle-opacity', ['*', strength, lit]);
      map.setPaintProperty('city-glow', 'circle-opacity', ['*', 0.5 * strength, lit]);
    }
  };
  // 지도에 들어 있는 도시 위치를 모아 불빛 점으로 (없으면 큰 도시 몇 곳)
  const FALLBACK_CITIES = [[126.98, 37.57], [116.4, 39.9], [121.47, 31.23], [139.69, 35.69], [37.62, 55.75], [28.98, 41.01],
    [2.35, 48.86], [-0.13, 51.51], [13.4, 52.52], [12.5, 41.9], [-3.7, 40.42], [2.17, 41.39], [77.21, 28.61], [72.88, 19.08],
    [55.27, 25.2], [51.39, 35.69], [69.24, 41.3], [76.95, 43.24], [104.07, 30.67], [87.62, 43.82], [30.52, 50.45], [21.01, 52.23],
    [16.37, 48.21], [19.04, 47.5], [23.73, 37.98], [31.24, 30.04], [44.37, 33.31], [60.6, 56.84], [82.92, 55.03], [-9.14, 38.72]];
  const collectCities = () => {
    const seen = new Set();
    const pts = [];
    let feats = [];
    try { feats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'place' }); } catch { /* 소스 이름이 다르면 대체 목록 */ }
    for (const f of feats) {
      const cls = f.properties.class;
      if (!['city', 'town'].includes(cls) || f.geometry.type !== 'Point') continue;
      const [lon, lat] = f.geometry.coordinates;
      const key = `${lon.toFixed(1)},${lat.toFixed(1)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const rank = f.properties.rank ?? 10;
      pts.push({ lon, lat, r: cls === 'city' ? Math.max(1.4, 3.2 - rank * 0.18) : 1.1 });
    }
    if (pts.length < 15) FALLBACK_CITIES.forEach(([lon, lat]) => pts.push({ lon, lat, r: 2.4 }));
    return { type: 'FeatureCollection', features: pts.map(({ lon, lat, r }) => ({ type: 'Feature', properties: { lon, r },
      geometry: { type: 'Point', coordinates: [lon, lat] } })) };
  };
  const addNightLayer = () => {
    if (!DAY) return;
    map.addSource('night', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'night', type: 'fill', source: 'night',
      paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['get', 'o'], 'fill-antialias': false } });
    map.addSource('city-lights', { type: 'geojson', data: collectCities() });
    map.addLayer({ id: 'city-glow', type: 'circle', source: 'city-lights',
      paint: { 'circle-color': '#ffc864', 'circle-radius': ['*', ['get', 'r'], 4], 'circle-blur': 1, 'circle-opacity': 0 } });
    map.addLayer({ id: 'city-lights', type: 'circle', source: 'city-lights',
      paint: { 'circle-color': '#fff3cf', 'circle-radius': ['get', 'r'], 'circle-blur': 0.4, 'circle-opacity': 0 } });
    // 처음 그릴 때 아직 안 받은 지도 조각이 있으면 한 번 더 모음
    map.once('idle', () => map.getSource('city-lights')?.setData(collectCities()));
  };
  // 남은 밤을 천천히 걷어 냄
  const fadeNight = (ms, id) => new Promise((resolve) => {
    if (!DAY) return resolve();
    const from = nightStrength;
    let start = 0;
    const step = (now) => {
      if (id !== runId) return resolve();
      if (!start) start = now;
      const t = Math.min((now - start) / ms, 1);
      setNight(nightEdge, from * (1 - t));
      if (t < 1) requestAnimationFrame(step); else resolve();
    };
    requestAnimationFrame(step);
  });
  const setDayTheme = (on) => {
    document.body.classList.toggle('day', on);
    document.querySelector('meta[name="theme-color"]').setAttribute('content', on ? '#f4ecdd' : '#0a1030');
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
      if (DAY) {
        // 비행기가 지나간 뒤쪽(동쪽)부터 낮. 처음엔 조금 늦게 따라오다 도착할 때 따라잡는다.
        setNight(here[0] + 4 + 46 * Math.pow(1 - t, 2));
        if (t > 0.55 && !document.body.classList.contains('day')) setDayTheme(true);
      }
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
    if (DAY) { setNight(nightEdge, 0); setDayTheme(true); }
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
    if (DAY) { setDayTheme(false); setNight(200, 1); }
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
    map.fitBounds(SPAIN, { padding: worldPadding(), duration: TO_SPAIN_MS, essential: true });
    fadeNight(TO_SPAIN_MS + 400, id);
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
    addNightLayer();
    addRouteLayers();
    collapseAttribution();
    play();
  });
})();
