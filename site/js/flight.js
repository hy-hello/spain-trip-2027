// 가족 링크에서는 인천 → 마드리드 비행 자체가 로딩 화면이다.
(() => {
  const trip = window.Trip;
  if (!trip.hasKey) return;

  const boarding = document.getElementById('boarding');
  const status = document.getElementById('boarding-status');
  const skip = document.getElementById('skip');
  const retry = document.getElementById('retry');
  const mapStatus = document.getElementById('map-status');
  const arc = document.getElementById('arc');
  const trail = document.getElementById('trail');
  const plane = document.getElementById('aircraft');
  trail.setAttribute('d', arc.getAttribute('d'));
  const length = arc.getTotalLength();
  const draw = (progress) => {
    const d = progress * length;
    const pos = arc.getPointAtLength(d);
    const a = arc.getPointAtLength(Math.max(0, d - 6));
    const b = arc.getPointAtLength(Math.min(length, d + 6));
    const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 90;
    plane.style.left = (pos.x / 520) * 100 + '%';
    plane.style.top = (pos.y / 160) * 100 + '%';
    plane.style.transform = 'translate(-50%,-50%) rotate(' + angle + 'deg)';
    trail.style.strokeDashoffset = 1 - progress;
  };

  const MIN_MS = 2000;
  const MAP_WAIT_MS = 9000;
  let mapReady = false;
  const fly = () => {
    let progress = 0;
    let target = 0.09;
    let start, previous, landing;
    let frame;
    let open;
    const tick = (now) => {
      start ??= now;
      const elapsed = now - start;
      const dt = now - (previous ?? now);
      previous = now;
      // 실제로 끝난 작업까지만 부드럽게 전진하고, 모두 준비되면 남은 시간에 맞춰 착륙한다.
      if (target < 1) {
        progress += (target - progress) * (1 - Math.exp(-dt / 420));
        progress = Math.min(progress, elapsed / MIN_MS);
        if (open && elapsed >= MIN_MS) skip.hidden = false;
      } else {
        landing ??= {
          from: progress,
          time: now,
          duration: Math.max(MIN_MS - elapsed, 200 + (1 - progress) * 620),
        };
        const t = Math.min(1, (now - landing.time) / landing.duration);
        progress = landing.from + (1 - landing.from) * t;
        if (t === 1) {
          draw(1);
          open();
          return;
        }
      }
      draw(progress);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return {
      advance: (amount) => {
        target = Math.min(0.98, target + amount);
      },
      allowSkip: (callback) => {
        open = callback;
        skip.onclick = callback;
      },
      land: () => {
        target = 1;
        skip.hidden = true;
      },
      stop: () => {
        cancelAnimationFrame(frame);
        skip.hidden = true;
        skip.onclick = null;
      },
    };
  };

  let flight = fly();
  trip.whenReady.then((data) => {
    if (!data) flight.stop();
  });

  const reveal = () => {
    flight.stop();
    mapStatus.hidden = mapReady;
    document.body.classList.add('day');
    trip.show();
    boarding.classList.add('leaving');
    setTimeout(() => {
      boarding.hidden = true;
    }, 700);
  };

  trip.startFlight = (data, loadMap) => {
    document.getElementById('title').classList.add('show');
    flight.advance(0.1);
    const controller = new AbortController();
    const { signal } = controller;
    const open = () => {
      controller.abort();
      clearTimeout(deadline);
      reveal();
    };
    flight.allowSkip(open);
    const deadline = setTimeout(open, MAP_WAIT_MS);

    // 건너뛴 뒤에도 연결이 오래 멈춰 있으면 다시 시도할 수 있게 한다.
    const mapError = (message) => {
      mapStatus.textContent = message;
      mapStatus.append(retry);
      retry.hidden = false;
      mapStatus.hidden = !signal.aborted;
    };
    const slowMap = setTimeout(() => mapError('지도 연결이 지연되고 있어요'), 12000);
    const images = trip.prepare(data).then(() => {
      if (!signal.aborted) flight.advance(0.1);
    });
    status.textContent = '일정별 지도를 준비하고 있어요';
    const maps = loadMap(() => {
      if (!signal.aborted) flight.advance(0.13);
    })
      .then(async (instance) => {
        clearTimeout(slowMap);
        trip.attachMap(instance);
        mapReady = true;
        mapStatus.hidden = true;
        if (signal.aborted) return;
        flight.advance(0.1);
        await trip.warmDays(signal, (done, count) => {
          status.textContent = '일정별 지도를 준비하고 있어요 · ' + done + ' / ' + count;
          flight.advance(0.45 / count);
        });
      })
      .catch(() => {
        clearTimeout(slowMap);
        if (!mapReady) mapError('지도를 불러오지 못했어요');
      });
    Promise.all([images, maps]).then(() => {
      if (signal.aborted) return;
      clearTimeout(deadline);
      status.textContent = '잠시 후 도착해요';
      flight.land();
    });
  };

  // 사파리 뒤로 가기에서는 이미 준비한 지도와 사진을 그대로 쓴다.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted || !boarding.hidden || !document.body.classList.contains('trip-on')) return;
    trip.hide();
    document.body.classList.remove('day');
    document.querySelector('meta[name="theme-color"]').content = '#0b0b0d';
    boarding.hidden = false;
    boarding.classList.remove('leaving');
    status.textContent = '잠시 후 도착해요';
    flight = fly();
    flight.allowSkip(reveal);
    flight.land();
  });
})();
