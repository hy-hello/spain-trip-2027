// 지도 준비와 공개 링크 오프닝 — 03-specs/01-opening-flight.md
(async () => {
  const { hasKey, whenReady, lineFeature } = window.Trip;
  const skipBtn = document.getElementById('skip');
  const boarding = document.getElementById('boarding');
  const retry = document.getElementById('retry');
  const data = await whenReady;
  if (!retry.hidden) return;

  const koreanName = ['coalesce', ['get', 'name:ko'], ['get', 'name']];

  // ---------- 확대하면 가게·건물 이름 (지도 데이터의 poi) ----------
  const placeNames = {
    id: 'place-names',
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': 'poi',
    minzoom: 15,
    filter: [
      'all',
      ['has', 'name'],
      ['<=', ['coalesce', ['get', 'rank'], 99], ['step', ['zoom'], 6, 16, 14, 17, 99]],
    ],
    layout: {
      'text-field': koreanName,
      'text-font': ['Noto Sans Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10.5, 18, 12.5],
      'text-max-width': 8,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
      'text-padding': 4,
    },
    paint: { 'text-color': '#7a5f49', 'text-halo-color': 'rgba(251, 246, 236, 0.95)', 'text-halo-width': 1.4 },
  };

  const roadLabels = /^(road_oneway|highway_name|highway-name|highway-shield|road_shield)/;

  // 지도 설정과 타일 주소를 지도 라이브러리와 동시에 받는다.
  const getJSON = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Map unavailable');
    return res.json();
  };
  const loadStyle = async () => {
    const url = 'https://tiles.openfreemap.org/styles/positron';
    const [style, source] = await Promise.all([
      getJSON(url),
      getJSON('https://tiles.openfreemap.org/planet').catch(() => null),
    ]);
    const tiles = style.sources.openmaptiles;
    if (source?.tiles && tiles?.url === 'https://tiles.openfreemap.org/planet') {
      delete tiles.url;
      Object.assign(tiles, {
        tiles: source.tiles,
        minzoom: source.minzoom,
        maxzoom: source.maxzoom,
        attribution: source.attribution,
        bounds: source.bounds,
      });
    }
    // 지도 생성 전에 지명·색상을 적용해 같은 타일을 다시 그리지 않는다.
    styleDayMap(style);
    style.layers.push(placeNames);
    return style;
  };
  // 지도 글씨를 한국어로 (한국어 이름이 없으면 원래 이름)
  const useKoreanLabels = (map) => {
    for (const layer of map.getStyle().layers) {
      if (layer.type !== 'symbol') continue;
      if (roadLabels.test(layer.id)) {
        map.setLayoutProperty(layer.id, 'visibility', 'none'); // 깔끔하게: 도로 글씨·일방통행 화살표 숨김
        continue;
      }
      if (!map.getLayoutProperty(layer.id, 'text-field')) continue;
      map.setLayoutProperty(layer.id, 'text-field', koreanName);
    }
  };

  // 지도 출처 표시는 작은 (i) 버튼으로 접어 둠
  const collapseAttribution = () => {
    document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  };

  const enableMap = (map) => {
    map.dragPan.enable();
    map.touchZoomRotate.enable();
    map.touchZoomRotate.disableRotation();
    map.scrollZoom.enable();
    map.doubleClickZoom.enable();
  };

  // 가족용(낮) 지도: 모래색 땅, 청록 물, 올리브 공원, 따뜻한 길 (04-design/design.md '따뜻한 테마')
  const styleDayMap = (style) => {
    const fills = {
      background: ['background-color', '#f4ecdd'],
      park: ['fill-color', '#dbe4c1'],
      landcover_wood: ['fill-color', '#d0ddb2'],
      water: ['fill-color', '#b5d4da'],
      landuse_residential: ['fill-color', '#efe4d1'],
      building: ['fill-color', '#e7d9c2'],
      'aeroway-area': ['fill-color', '#faf4e9'],
      road_area_pier: ['fill-color', '#f4ecdd'],
      landcover_ice_shelf: ['fill-color', '#f7f1e6'],
      landcover_glacier: ['fill-color', '#f7f1e6'],
    };
    const lines = {
      waterway: '#a6cad2',
      highway_path: '#f6eddf',
      highway_minor: '#fffcf5',
      road_pier: '#f4ecdd',
      highway_major_casing: '#e4cfad',
      highway_major_inner: '#fff5df',
      highway_major_subtle: 'rgba(224,202,165,0.7)',
      highway_motorway_casing: '#ddbf88',
      highway_motorway_inner: '#f9e0aa',
      highway_motorway_subtle: 'rgba(221,191,136,0.6)',
      highway_motorway_bridge_casing: '#ddbf88',
      highway_motorway_bridge_inner: '#f9e0aa',
      tunnel_motorway_casing: '#e4cfad',
      tunnel_motorway_inner: '#f6eddf',
      railway: '#d6c5ad',
      railway_transit: '#d6c5ad',
      railway_service: '#d6c5ad',
      railway_dashline: '#f8f1e4',
      railway_transit_dashline: '#f8f1e4',
      railway_service_dashline: '#f8f1e4',
      'aeroway-taxiway': '#eadfcd',
      'aeroway-runway-casing': '#eadfcd',
      'aeroway-runway': '#faf4e9',
      boundary_2: '#c4a888',
      boundary_3: '#cdb699',
      boundary_disputed: '#cdb699',
    };
    for (const layer of style.layers) {
      const { id } = layer;
      if (fills[id]) {
        const [prop, color] = fills[id];
        layer.paint = { ...layer.paint, [prop]: color };
      }
      if (lines[id]) layer.paint = { ...layer.paint, 'line-color': lines[id] };
      if (layer.type !== 'symbol') continue;
      if (roadLabels.test(id) || /^(waterway_line_label|water_name_|label_|poi)/.test(id)) {
        layer.layout = { ...layer.layout, visibility: 'none' };
      } else if (layer.layout?.['text-field']) {
        layer.layout['text-field'] = koreanName;
        layer.paint = { ...layer.paint, 'text-color': '#5a4636', 'text-halo-color': 'rgba(250,244,234,0.95)' };
      }
    }
  };

  const createMap = (options) => {
    const instance = new maplibregl.Map({
      container: 'map',
      attributionControl: false,
      interactive: false,
      renderWorldCopies: false,
      ...options,
    });
    instance.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
    return instance;
  };
  const assets = window.mapAssets.then((ready) => {
    if (!ready) throw new Error('Map unavailable');
  });
  if (data) {
    return window.Trip.startFlight(data, async (onStyle) => {
      const [, style] = await Promise.all([assets, loadStyle()]);
      onStyle();
      const instance = createMap({ style, maxTileCacheSize: 48, fadeDuration: 0 });
      window.Trip.positionMap(instance);
      await instance.once('load');
      collapseAttribution();
      enableMap(instance);
      return instance;
    });
  }

  // 열쇠 없는 공개 링크는 기존 오프닝과 다시 보기를 유지한다.
  boarding.hidden = true;
  const unavailable = () => {
    boarding.hidden = false;
    document.getElementById('boarding-status').textContent = '지도를 불러오지 못했어요';
    retry.hidden = false;
  };
  const timeout = setTimeout(unavailable, 12000);
  const GOLD_LINE = '#e8c27a';
  // 장소 좌표 [경도, 위도]
  const ICN = [126.4505, 37.4602]; // 인천국제공항
  const MAD = [-3.5676, 40.4983]; // 마드리드 바라하스 공항
  const MADRID = [-3.7038, 40.4168]; // 마드리드 시내 (솔 광장 근처)
  const SPAIN = [
    [-9.6, 35.9],
    [3.4, 43.9],
  ];

  // 오프닝 구간별 길이 (밀리초)
  const TITLE_DELAY = 300;
  const FLIGHT_MS = 5000;
  const TO_SPAIN_MS = 1500;
  const TO_MADRID_MS = 1900;
  const MADRID_ZOOM = 12;

  const titleEl = document.getElementById('title');
  const replayBtn = document.getElementById('replay');
  const noticeEl = document.getElementById('notice');

  // 가운데 안내 카드에 마드리드 점이 가리지 않게, 지도 중심을 위로 올림
  const finalPadding = hasKey ? {} : { bottom: 240 };

  // 고정된 두 공항의 대권 경로. 두 단위 벡터 사이를 구면 선형 보간한다.
  const rad = Math.PI / 180;
  const unit = ([lon, lat]) => [
    Math.cos(lat * rad) * Math.cos(lon * rad),
    Math.cos(lat * rad) * Math.sin(lon * rad),
    Math.sin(lat * rad),
  ];
  const from = unit(ICN),
    to = unit(MAD);
  const angle = Math.acos(from.reduce((s, x, i) => s + x * to[i], 0));
  const segments = 399;
  const route = Array.from({ length: segments + 1 }, (_, i) => {
    const a = Math.sin(angle * (1 - i / segments)),
      b = Math.sin((angle * i) / segments);
    const [x, y, z] = from.map((v, j) => a * v + b * to[j]);
    return [Math.atan2(y, x) / rad, Math.atan2(z, Math.hypot(x, y)) / rad];
  });
  const headings = route.slice(0, -1).map(([lon, lat], i) => {
    const dx = (route[i + 1][0] - lon) * Math.cos(lat * rad);
    return Math.atan2(dx, route[i + 1][1] - lat) / rad;
  });
  const routeBounds = [
    [MAD[0], ICN[1]],
    [ICN[0], Math.max(...route.map((p) => p[1]))],
  ];

  const worldPadding = { top: 130, bottom: 110, left: 28, right: 28 };
  let map;
  try {
    await assets;
    map = createMap({
      style: 'https://tiles.openfreemap.org/styles/dark',
      bounds: routeBounds,
      fitBoundsOptions: { padding: worldPadding },
    });
  } catch {
    clearTimeout(timeout);
    unavailable();
    return;
  }

  // 비행기: 배경 없이 모양만 (위쪽을 향한 모양 → 방향만큼 회전)
  const planeEl = document.createElement('div');
  planeEl.className = 'plane';
  planeEl.innerHTML = `<div class="plane-shape">${window.TripIcons.plane}</div>`;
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

  // 비행하는 동안에는 지도 위 나라·도시 글씨를 숨겨 겹치지 않게
  const placeLayers = () =>
    map
      .getStyle()
      .layers.filter((l) => /^(place_|label_)/.test(l.id))
      .map((l) => l.id);
  const showPlaceLabels = (on) => {
    for (const id of placeLayers()) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  };

  const setLine = (coords) => {
    map.getSource('route').setData(lineFeature(coords));
  };

  const addRouteLayers = () => {
    map.addSource('route', { type: 'geojson', data: lineFeature() });
    map.addLayer({
      id: 'route-glow',
      type: 'line',
      source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': GOLD_LINE, 'line-width': 8, 'line-opacity': 0.18, 'line-blur': 4 },
    });
    map.addLayer({
      id: 'route-line',
      type: 'line',
      source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': GOLD_LINE, 'line-width': 2.2 },
    });
  };

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  // 실행할 때마다 번호를 올려서, 건너뛰기·다시 보기 때 이전 실행을 멈춘다
  let runId = 0;

  const flyPlane = (id) =>
    new Promise((resolve) => {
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
        if (i < last) plane.setRotation(headings[i]);

        if (t < 1) requestAnimationFrame(step);
        else resolve(true);
      };
      requestAnimationFrame(step);
    });

  const finish = () => {
    map.stop();
    setLine(route);
    planeEl.classList.add('gone');
    icnDot.remove();
    madDot.remove();
    showPlaceLabels(true);
    map.jumpTo({ center: MADRID, zoom: MADRID_ZOOM, padding: finalPadding });
    titleEl.classList.add('show');
    skipBtn.hidden = true;
    enableMap(map);

    madridPin.addTo(map);
    noticeEl.hidden = false;
    replayBtn.hidden = false;
    if (hasKey) map.easeTo({ padding: { top: 0, bottom: 240, left: 0, right: 0 }, duration: 500 });
  };

  const play = async () => {
    const id = ++runId;
    const alive = () => id === runId;

    // 처음 상태로 되돌림
    map.stop();
    ['dragPan', 'touchZoomRotate', 'scrollZoom', 'doubleClickZoom'].forEach((h) => map[h].disable());
    noticeEl.hidden = true;
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.fitBounds(routeBounds, { padding: worldPadding, animate: false });
    madridPin.remove();
    setLine([]);
    planeEl.classList.remove('gone');
    plane.setLngLat(ICN).setRotation(headings[0]).addTo(map);
    icnDot.addTo(map);
    madDot.addTo(map);
    showPlaceLabels(false);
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
    map.fitBounds(SPAIN, { padding: worldPadding, duration: TO_SPAIN_MS, essential: true });
    await map.once('moveend');
    if (!alive()) return;
    madDot.remove();
    map.flyTo({
      center: MADRID,
      zoom: MADRID_ZOOM,
      padding: finalPadding,
      duration: TO_MADRID_MS,
      curve: 1.2,
      essential: true,
    });
    await map.once('moveend');
    if (!alive()) return;

    finish();
  };

  // 사파리가 예전 화면을 그대로 되살려도(뒤로 가기·탭 다시 열기) 비행 장면부터 다시
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && map.loaded()) play();
  });
  replayBtn.addEventListener('click', play);

  map.once('load', () => {
    clearTimeout(timeout);
    useKoreanLabels(map);
    addRouteLayers();
    collapseAttribution();
    skipBtn.onclick = () => {
      runId++;
      finish();
    };
    retry.hidden = true;
    boarding.hidden = true;
    play();
  });
})();
