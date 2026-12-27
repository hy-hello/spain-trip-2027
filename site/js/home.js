// 여행 홈: 사진, 바로가기, 항공 카드, 날짜 목록 — 설계도: 03-specs/02-day-view.md '앱처럼 다시 만들기'
// 내용은 모두 열쇠로 푼 데이터에서 온다. 이 파일에는 개인 정보가 없다.
(() => {
  const I = window.TripIcons;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const AIRPORT = { 인천: { code: 'ICN', utc: 9 }, 마드리드: { code: 'MAD', utc: 1 } }; // 2월 기준 시차

  // 교통 정보의 항공 표 → 카드
  const flights = (data) => {
    const t = data.info?.find((x) => x.id === 'transport')?.blocks.find((b) => b.type === 'table' && b.head.includes('편명') && b.head.includes('구간'));
    if (!t) return [];
    const at = (r, k) => r[t.head.indexOf(k)] || '';
    const when = (s) => { const m = s.match(/(\d+)\/(\d+) \((.)\) (\d+):(\d+)/); return m && { mo: +m[1], d: +m[2], dow: m[3], h: +m[4], mi: +m[5], hm: `${m[4]}:${m[5]}` }; };
    return t.rows.map((r) => {
      const [from, to] = at(r, '구간').split('→').map((x) => x.trim());
      const a = when(at(r, '출발')), b = when(at(r, '도착'));
      if (!a || !b || !AIRPORT[from] || !AIRPORT[to]) return '';
      const min = (Date.UTC(2027, b.mo - 1, b.d, b.h - AIRPORT[to].utc, b.mi) - Date.UTC(2027, a.mo - 1, a.d, a.h - AIRPORT[from].utc, a.mi)) / 60000;
      return `<button type="button" class="flight" data-tab="transport">` +
        `<span class="port"><small>${esc(from)}</small><b>${AIRPORT[from].code}</b><span>${a.hm}</span></span>` +
        `<span class="route"><small>${esc(at(r, '편명').replace('대한항공 ', ''))}</small><i>${I.plane}</i><small>${Math.floor(min / 60)}시간 ${min % 60}분</small></span>` +
        `<span class="port end"><small>${esc(to)}</small><b>${AIRPORT[to].code}</b><span>${b.hm}</span></span>` +
        `<span class="fdate">${a.mo}월 ${a.d}일 (${a.dow}) 출발${a.d !== b.d ? ` · ${b.mo}월 ${b.d}일 도착` : ''}</span></button>`;
    }).filter(Boolean);
  };

  const build = (data, { daysUntil, openDay, close }) => {
    const first = data.days[0], last = data.days[data.days.length - 1];
    const md = (d) => { const [, m, x] = d.date.split('-').map(Number); return `${m}월 ${x}일`; };
    const left = daysUntil(first.date);
    const when = left > 0 ? `${left}일 뒤 출발` : daysUntil(last.date) >= 0 ? '여행 중' : '다녀온 여행';
    const title = data.title.replace(/\s*[\u{1F1E6}-\u{1F1FF}]{2}/gu, '');
    const quick = [['transport', '항공', I.plane], ['stay', '숙소', I.bed], ['packing', '준비물', I.list], ['bookings', '예매', I.ticket]]
      .filter(([id]) => data.info?.some((t) => t.id === id));

    const el = document.createElement('section');
    el.className = 'home';
    el.hidden = true;
    el.setAttribute('aria-label', '여행 홈');
    el.innerHTML = `<button type="button" class="home-close" aria-label="날짜별 일정 보기">${I.close}</button><div class="home-scroll">` +
      `<div class="hero"><span class="flag" role="img" aria-label="스페인 국기"></span><h2>${esc(title)}</h2>` +
      `<p><b>${when}</b> · ${data.days.length}일 여행</p><p>${md(first)} → ${md(last)}</p></div>` +
      `<div class="quick">${quick.map(([id, label, icon]) => `<button type="button" data-tab="${id}"><i>${icon}</i><span>${label}</span></button>`).join('')}</div>` +
      flights(data).join('') +
      `<div class="plan"><p class="plan-head"><span class="kind">${I.calendar}</span><b>일정</b><small>${data.days.length}일</small></p>` +
      data.days.map((d, i) => `<button type="button" data-day="${i}"><span class="plan-date"><b>${+d.date.slice(8)}</b><small>${esc(d.dow)}</small></span>` +
        `<span class="plan-name">${esc(d.theme)}<small>${esc(d.items[0].time.split('~')[0])} 시작 · 일정 ${d.items.length}개</small></span>${I.next}</button>`).join('') + '</div>' +
      '<p class="credit">사진: <a href="https://commons.wikimedia.org/wiki/File:Metropolis_(2).jpg" target="_blank" rel="noopener noreferrer">Francisco Anzola</a>, ' +
      '<a href="https://creativecommons.org/licenses/by/2.0/" target="_blank" rel="noopener noreferrer">CC BY 2.0</a> (일부를 잘라 사용)</p></div>';
    el.querySelector('.home-close').addEventListener('click', close);
    el.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => openDay(+b.dataset.day)));
    el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => window.TripInfo?.open(b.dataset.tab)));
    return el;
  };

  window.TripHome = { build };
})();
