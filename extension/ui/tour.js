// 共用聚光燈跟隨式導覽教學（純 DOM 建構，不使用 innerHTML，符合 Chrome 商店規範）
export function initTour({ storageKey, openBtnId = 'tourOpen', focusAfterId = '', steps = [] }) {
  if (!steps.length) return;
  const el = (tag, attrs = {}, kids = []) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of [].concat(kids)) if (c != null) node.append(c);
    return node;
  };

  const spot = el('div', { class: 'tut-spotlight', id: 'tut-spotlight' });
  const tag = el('span', { class: 'tut-tag', id: 'tut-tag' });
  const title = el('h3', { id: 'tut-title' });
  const desc = el('p', { id: 'tut-desc' });
  const dots = el('div', { class: 'tut-dots', id: 'tut-dots' });
  const btnSkip = el('button', { type: 'button', class: 'btn small ghost', id: 'tut-skip', text: '跳過' });
  const btnPrev = el('button', { type: 'button', class: 'btn small', id: 'tut-prev', text: '← 上一步' });
  const btnNext = el('button', { type: 'button', class: 'btn small primary', id: 'tut-next', text: '下一步 →' });
  const card = el('div', { class: 'tut-card', id: 'tut-card' }, [
    tag, title, desc, el('div', { class: 'tut-nav' }, [dots, btnSkip, btnPrev, btnNext]),
  ]);
  const overlay = el('div', { class: 'tut-overlay', id: 'tut-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tut-title' }, [
    spot, card,
  ]);
  document.body.append(overlay);

  let idx = -1;
  let timer = null;
  let activeSteps = [];

  function resolveTarget(st) {
    return typeof st.getEl === 'function' ? st.getEl() : document.querySelector(st.sel);
  }

  function place() {
    if (idx < 0 || idx >= activeSteps.length) return;
    const st = activeSteps[idx];
    const target = resolveTarget(st);
    if (!target) return;
    const r = target.getBoundingClientRect();
    const pad = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const sLeft = Math.max(4, r.left - pad);
    const sTop = Math.max(4, r.top - pad);
    const sRight = Math.min(vw - 4, r.right + pad);
    const sBottom = Math.min(vh - 4, r.bottom + pad);
    spot.style.left = `${sLeft}px`;
    spot.style.top = `${sTop}px`;
    spot.style.width = `${Math.max(40, sRight - sLeft)}px`;
    spot.style.height = `${Math.max(40, sBottom - sTop)}px`;

    const cw = card.offsetWidth || Math.min(380, vw - 24);
    const ch = card.offsetHeight || 220;
    let cx;
    let cy;
    if (sRight + 18 + cw <= vw - 12) {
      cx = sRight + 18;
      cy = Math.max(12, Math.min(vh - ch - 16, sTop));
    } else if (sLeft - 18 - cw >= 12) {
      cx = sLeft - 18 - cw;
      cy = Math.max(12, Math.min(vh - ch - 16, sTop));
    } else if (sBottom + 14 + ch <= vh - 12) {
      cx = Math.max(12, Math.min(vw - cw - 12, sLeft));
      cy = sBottom + 14;
    } else {
      cx = Math.max(12, Math.min(vw - cw - 12, sLeft));
      cy = Math.max(12, sTop - ch - 14);
    }
    card.style.left = `${Math.round(cx)}px`;
    card.style.top = `${Math.round(cy)}px`;
  }

  function close(markDone, scrollTop) {
    idx = -1;
    clearTimeout(timer);
    overlay.classList.remove('show');
    if (markDone && storageKey) {
      try { localStorage.setItem(storageKey, '1'); } catch { /* ignore */ }
    }
    if (scrollTop) {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      const first = focusAfterId ? document.getElementById(focusAfterId) : null;
      if (first) setTimeout(() => first.focus({ preventScroll: true }), reduced ? 0 : 350);
    }
  }

  function show(nextIdx) {
    if (nextIdx === 0) {
      activeSteps = steps.filter((st) => {
        const t = resolveTarget(st);
        return t && t.getClientRects().length > 0;
      });
    }
    if (!activeSteps.length) return;
    if (nextIdx < 0) { close(true, false); return; }
    if (nextIdx >= activeSteps.length) { close(true, true); return; }
    idx = nextIdx;
    const st = activeSteps[idx];
    overlay.classList.add('show');
    tag.textContent = `步驟 ${idx + 1} / ${activeSteps.length}`;
    title.textContent = st.title;
    desc.textContent = st.desc;
    btnPrev.disabled = idx === 0;
    btnNext.textContent = idx === activeSteps.length - 1 ? '完成 ✓' : '下一步 →';
    dots.textContent = '';
    activeSteps.forEach((_, i) => dots.append(el('span', { class: 'tut-dot' + (i === idx ? ' active' : '') })));
    const target = resolveTarget(st);
    if (target) {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ block: st.block || 'center', behavior: reduced ? 'auto' : 'smooth' });
    }
    place();
    clearTimeout(timer);
    timer = setTimeout(place, 420);
  }

  const openBtn = document.getElementById(openBtnId);
  if (openBtn) openBtn.addEventListener('click', () => show(0));
  btnPrev.addEventListener('click', () => show(Math.max(0, idx - 1)));
  btnNext.addEventListener('click', () => show(idx + 1));
  btnSkip.addEventListener('click', () => close(true, false));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(true, false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && idx >= 0) close(true, false); });
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, { passive: true });

  const done = (() => { try { return storageKey && localStorage.getItem(storageKey) === '1'; } catch { return false; } })();
  if (!done) setTimeout(() => show(0), 450);
}
