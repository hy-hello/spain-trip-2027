// 여행 홈: 사진, 바로가기, 항공 카드, 날짜 목록 — 설계도: 03-specs/02-day-view.md '앱처럼 다시 만들기'
// 내용은 모두 열쇠로 푼 데이터에서 온다. 이 파일에는 개인 정보가 없다.
(() => {
  const I = window.TripIcons;
  const { escapeHtml } = window.Trip;
  const tabIcons = { transport: I.plane, stay: I.bed, packing: I.list, bookings: I.ticket, useful: I.info };
  const AIRPORT = { 인천: { code: 'ICN', utc: 9 }, 마드리드: { code: 'MAD', utc: 1 } }; // 2월 기준 시차

  // 교통 표의 현지 시각을 항공편 카드에 쓸 시각과 비행 시간 계산용 UTC로 나눈다.
  const flightTime = (value, airport, year) => {
    const match = value.match(/(\d+)\/(\d+) \((.)\) (\d+):(\d+)/);
    if (!match || !airport) return null;
    const [, month, day, weekday, hour, minute] = match;
    return {
      date: `${Number(month)}월 ${Number(day)}일`,
      weekday,
      clock: `${hour}:${minute}`,
      utc: Date.UTC(year, month - 1, Number(day), hour - airport.utc, Number(minute)),
    };
  };

  const flights = (data) => {
    const transport = data.info?.find((tab) => tab.id === 'transport');
    const table = transport?.blocks.find(
      (block) => block.type === 'table' && block.head.includes('편명') && block.head.includes('구간')
    );
    if (!table) return '';
    const year = Number(data.days[0].date.slice(0, 4));
    return table.rows
      .map((row) => {
        const field = (name) => row[table.head.indexOf(name)] || '';
        const [from, to] = field('구간')
          .split('→')
          .map((city) => city.trim());
        const departure = flightTime(field('출발'), AIRPORT[from], year);
        const arrival = flightTime(field('도착'), AIRPORT[to], year);
        if (!departure || !arrival) return '';
        const minutes = (arrival.utc - departure.utc) / 60000;
        const flight = escapeHtml(field('편명').replace('대한항공 ', ''));
        const nextDay = departure.date === arrival.date ? '' : ` · ${arrival.date} 도착`;
        return `<button type="button" class="flight" data-tab="transport">
        <span class="port"><small>${escapeHtml(from)}</small><b>${AIRPORT[from].code}</b><span>${departure.clock}</span></span>
        <span class="route"><small>${flight}</small><i>${I.plane}</i><small>${Math.floor(minutes / 60)}시간 ${minutes % 60}분</small></span>
        <span class="port end"><small>${escapeHtml(to)}</small><b>${AIRPORT[to].code}</b><span>${arrival.clock}</span></span>
        <span class="fdate">${departure.date} (${escapeHtml(departure.weekday)}) 출발${nextDay}</span>
      </button>`;
      })
      .join('');
  };

  const build = (data, { daysUntil, openDay }) => {
    const first = data.days[0],
      last = data.days[data.days.length - 1];
    const monthDay = ({ date }) => {
      const [, month, day] = date.split('-').map(Number);
      return `${month}월 ${day}일`;
    };
    const left = daysUntil(first.date);
    const when = left > 0 ? `${left}일 뒤 출발` : daysUntil(last.date) >= 0 ? '여행 중' : '다녀온 여행';
    const title = data.title.replace(/\s*[\u{1F1E6}-\u{1F1FF}]{2}/gu, '');
    // 이름과 순서는 여행 정보 탭과 같은 데이터를 쓴다.
    const quick = (data.info || [])
      .map(
        ({ id, label }) =>
          `<button type="button" data-tab="${escapeHtml(id)}"><i>${tabIcons[id] || I.info}</i><span>${escapeHtml(label)}</span></button>`
      )
      .join('');

    const el = document.createElement('section');
    el.className = 'home';
    el.hidden = true;
    el.setAttribute('aria-label', '여행 홈');
    el.innerHTML =
      '<div class="home-scroll">' +
      `<div class="hero"><span class="flag" role="img" aria-label="스페인 국기"></span><h2>${escapeHtml(title)}</h2>` +
      `<p><b>${when}</b> · ${data.days.length}일 여행</p><p>${monthDay(first)} → ${monthDay(last)}</p></div>` +
      `<div class="quick">${quick}</div>` +
      flights(data) +
      `<div class="plan"><p class="plan-head"><span class="kind">${I.calendar}</span><b>일정</b><small>${data.days.length}일</small></p>` +
      data.days
        .map(
          (d, i) =>
            `<button type="button" data-day="${i}"><span class="plan-date"><b>${+d.date.slice(8)}</b><small>${escapeHtml(d.dow)}</small></span>` +
            `<span class="plan-name">${escapeHtml(d.theme)}<small>${escapeHtml(d.items[0].time.split('~')[0])} 시작 · 일정 ${d.items.length}개</small></span>${I.next}</button>`
        )
        .join('') +
      '</div>' +
      '<p class="credit">사진: <a href="https://commons.wikimedia.org/wiki/File:Metropolis_(2).jpg" target="_blank" rel="noopener noreferrer">Francisco Anzola</a>, ' +
      '<a href="https://creativecommons.org/licenses/by/2.0/" target="_blank" rel="noopener noreferrer">CC BY 2.0</a> (일부를 잘라 사용)</p></div>';
    el.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => openDay(+b.dataset.day)));
    return el;
  };

  window.Trip.buildHome = build;
})();
