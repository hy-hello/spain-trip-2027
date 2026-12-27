// 여행 정보 화면 (숙소·교통·준비물 등) — 설계도: 03-specs/04-trip-info.md
// 열쇠로 풀린 데이터(trip.enc)에 info가 있을 때만 버튼과 판을 만든다.
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const link = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  // 글 속의 https 주소는 누를 수 있게
  const rich = (s) => String(s).split(/(https:\/\/\S+)/).map((p, i) => (i % 2 ? link(p, '링크 열기') : esc(p))).join('');

  // 준비물 체크: 이 휴대폰에만 저장
  const STORE = 'madrid-packing';
  const loadChecks = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
  const saveChecks = (c) => { try { localStorage.setItem(STORE, JSON.stringify(c)); } catch { /* 저장이 막힌 브라우저 */ } };
  let checks = loadChecks();

  // 예매 '상태' 칸: 파일에 ✅로 적으면 완료, ⬜면 아직 (03-specs/04-trip-info.md)
  const CHECK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const statusOf = (v) => (/^(✅|\[x\])/i.test(v) ? 'done' : /^(⬜|\[ \])/.test(v) ? 'todo' : 'none');
  const statusText = (v) => v.replace(/^(✅|⬜|\[[ x]\])\s*/i, '');
  const status = (v) => {
    const st = statusOf(v);
    const icon = st === 'done' ? CHECK_SVG : st === 'todo' ? '<i class="box" aria-hidden="true"></i>' : '';
    return `<span class="status ${st}">${icon}${esc(statusText(v))}</span>`;
  };

  const cell = (head, value) => {
    if (head === '상태') return status(value);
    if (head === '번호') return `<a class="tel" href="tel:${esc(value.replace(/[^\d+]/g, ''))}">${esc(value)}</a>`;
    if (/^https:\/\/\S+$/.test(value)) return link(value, '지도 앱으로 열기').replace('<a ', '<a class="btn" ');
    return rich(value);
  };
  const table = (b) => {
    if (b.head.length === 2) {
      return `<dl class="info-kv">${b.rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${cell(k, v)}</dd></div>`).join('')}</dl>`;
    }
    const si = b.head.indexOf('상태');
    return b.rows.map((r) => `<div class="info-card${si > 0 && statusOf(r[si]) === 'done' ? ' is-done' : ''}"><p class="info-card-title">${rich(r[0])}</p><dl class="info-kv">` +
      r.slice(1).map((v, i) => (v ? `<div><dt>${esc(b.head[i + 1])}</dt><dd>${cell(b.head[i + 1], v)}</dd></div>` : '')).join('') +
      '</dl></div>').join('');
  };
  const block = (b) => {
    if (b.type === 'heading') return `<h3>${esc(b.text)}</h3>`;
    if (b.type === 'table') return table(b);
    if (b.type === 'check') {
      const on = checks[b.text] ?? b.done;
      return `<label class="info-check"><input type="checkbox" data-item="${esc(b.text)}"${on ? ' checked' : ''}><span>${rich(b.text)}</span></label>`;
    }
    return `<p class="info-text">${rich(b.text)}</p>`;
  };

  let button = null;
  let panel = null;

  const build = (tabs) => {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'info-btn';
    // 동그라미 i 아이콘 + 글자 (03-specs/04-trip-info.md)
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="2"/>' +
      '<path d="M12 11v6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="7.6" r="1.35" fill="currentColor"/></svg><span>상세정보</span>';
    button.setAttribute('aria-haspopup', 'dialog');
    button.hidden = true;

    panel = document.createElement('dialog');
    panel.className = 'info-panel';
    panel.setAttribute('aria-label', '여행 정보');
    panel.innerHTML =
      '<div class="info-inner"><div class="info-top"><h2>여행 정보</h2><button type="button" class="info-close" aria-label="닫기">✕</button></div>' +
      `<div class="info-tabs" role="tablist">${tabs.map((t) => `<button type="button" role="tab" id="info-tab-${t.id}" aria-controls="info-body">${esc(t.label)}</button>`).join('')}</div>` +
      '<div class="info-body" id="info-body" role="tabpanel"></div></div>';
    document.body.append(button, panel);

    const body = panel.querySelector('.info-body');
    const tabEls = [...panel.querySelectorAll('[role="tab"]')];
    const count = () => {
      const el = body.querySelector('.info-count');
      const all = [...body.querySelectorAll('input')];
      if (el) el.textContent = `${all.length}개 중 ${all.filter((i) => i.checked).length}개 챙겼어요 · 이 휴대폰에만 저장돼요`;
    };
    const select = (i) => {
      tabEls.forEach((el, j) => el.setAttribute('aria-selected', j === i));
      body.setAttribute('aria-labelledby', tabEls[i].id);
      const blocks = tabs[i].blocks;
      body.innerHTML = (blocks.some((b) => b.type === 'check') ? '<p class="info-count"></p>' : '') + blocks.map(block).join('');
      body.scrollTop = 0;
      count();
    };
    tabEls.forEach((el, i) => el.addEventListener('click', () => select(i)));
    body.addEventListener('change', (e) => {
      if (!e.target.dataset.item) return;
      checks[e.target.dataset.item] = e.target.checked;
      saveChecks(checks);
      count();
    });
    const open = (id) => {
      const i = tabs.findIndex((t) => t.id === id);
      if (i > -1) select(i);
      if (!panel.open) panel.showModal();
    };
    window.TripInfo = { open };
    button.addEventListener('click', () => open());
    panel.querySelector('.info-close').addEventListener('click', () => panel.close());
    panel.addEventListener('click', (e) => { if (e.target === panel) panel.close(); }); // 판 바깥
    select(0);
  };

  // 일정 화면이 나타나고 사라질 때 버튼도 함께
  const { show, hide } = window.Trip;
  window.Trip.show = (data) => {
    show(data);
    if (!button && data.info?.length) build(data.info);
    if (button) { button.hidden = false; document.body.classList.add('has-info'); }
  };
  window.Trip.hide = () => {
    hide();
    if (button) { button.hidden = true; panel.close(); }
  };
})();
