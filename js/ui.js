// Utilitários de interface. Todo texto vindo de usuários entra no DOM
// via textContent (nunca innerHTML), o que bloqueia injeção de HTML/script.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function clear(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

export function $(selector, root = document) {
  return root.querySelector(selector);
}

export function $$(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

// ---------- Avisos rápidos ----------
export function toast(message, type = 'info') {
  const region = $('#toasts');
  const item = h('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' }, message);
  region.append(item);
  setTimeout(() => item.classList.add('leaving'), 4200);
  setTimeout(() => item.remove(), 4600);
}

// ---------- Janelas (usa <dialog> nativo: foco preso e tecla Esc) ----------
export function openModal({ title, body, actions = [], wide = false, onClose }) {
  const dialog = $('#modal');
  dialog.classList.toggle('wide', wide);
  const closeBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Fechar', onclick: () => closeModal() }, '✕');
  clear(dialog,
    h('div', { class: 'modal-head' }, h('h2', { id: 'modal-title' }, title), closeBtn),
    h('div', { class: 'modal-body' }, body),
    actions.length ? h('div', { class: 'modal-actions' }, actions) : null
  );
  dialog.setAttribute('aria-labelledby', 'modal-title');
  dialog._onClose = onClose;
  if (!dialog.open) dialog.showModal();
  const first = dialog.querySelector('input:not([type=hidden]):not([disabled]), select, textarea');
  if (first) first.focus();
  return dialog;
}

export function closeModal() {
  closeSelectList();
  const dialog = $('#modal');
  if (dialog.open) dialog.close();
}

export function initModal() {
  const dialog = $('#modal');
  dialog.addEventListener('close', () => {
    if (typeof dialog._onClose === 'function') dialog._onClose();
    dialog._onClose = null;
  });
  // Só fecha clicando no fundo escuro quando o clique COMEÇA e TERMINA nele.
  // Selecionar um texto dentro da janela e soltar o mouse fora dela não fecha mais.
  let pressedOnBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => { pressedOnBackdrop = event.target === dialog; });
  dialog.addEventListener('click', (event) => {
    const close = pressedOnBackdrop && event.target === dialog;
    pressedOnBackdrop = false;
    if (close) closeModal();
  });
}

export function confirmDialog({ title, message, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    const finish = (value) => {
      if (answered) return;
      answered = true;
      closeModal();
      resolve(value);
    };
    openModal({
      title,
      body: h('p', { class: 'confirm-text' }, message),
      actions: [
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => finish(false) }, cancelLabel),
        h('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => finish(true) }, confirmLabel)
      ],
      onClose: () => finish(false)
    });
  });
}

// ---------- Formatação ----------
const dateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const numFmt = new Intl.NumberFormat('pt-BR');

export function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value.toDate === 'function') return value.toDate();
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  return null;
}

export const fmtDate = (v) => (toDate(v) ? dateFmt.format(toDate(v)) : '—');
export const fmtDateTime = (v) => (toDate(v) ? dateTimeFmt.format(toDate(v)) : 'agora');
export const fmtNum = (n) => numFmt.format(Number(n) || 0);

export function debounce(fn, wait = 200) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

export function normalize(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// ---------- Exportação CSV (protege contra injeção de fórmulas no Excel) ----------
export function downloadCsv(filename, rows) {
  const safe = (value) => {
    let text = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = '﻿' + rows.map((row) => row.map(safe).join(';')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Campos de formulário ----------
export function field(label, input, hint) {
  return h('label', { class: 'field' },
    h('span', { class: 'field-label' }, label),
    input,
    hint ? h('span', { class: 'field-hint' }, hint) : null
  );
}

export function selectEl(attrs, options, selected) {
  const select = h('select', attrs);
  for (const opt of options) {
    const option = h('option', { value: opt.value }, opt.label);
    if (String(opt.value) === String(selected ?? '')) option.selected = true;
    select.append(option);
  }
  return select;
}

// ---------- Calendário próprio (substitui o seletor de data do navegador) ----------
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const WEEKDAYS = [['D', 'Domingo'], ['S', 'Segunda'], ['T', 'Terça'], ['Q', 'Quarta'], ['Q', 'Quinta'], ['S', 'Sexta'], ['S', 'Sábado']];
const pad = (n) => String(n).padStart(2, '0');
const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

// Abre um calendário preso a "anchor". value/min/max em AAAA-MM-DD. onPick(iso) ao escolher.
// years: true mostra também « » para pular um ano (útil para validade).
export function openCalendar(anchor, { value, min, max, years = false, onPick, onClear }) {
  closeCalendar();
  const maxDate = max ? fromIso(max) : null;
  const minDate = min ? fromIso(min) : null;
  const selected = value ? fromIso(value) : null;
  let view = new Date((selected || maxDate || new Date()).getFullYear(), (selected || maxDate || new Date()).getMonth(), 1);
  let focusDay = selected || maxDate || new Date();

  const pop = h('div', { class: 'cal', role: 'dialog', 'aria-label': 'Escolher data' });
  const title = h('p', { class: 'cal-title', 'aria-live': 'polite' });
  const prev = h('button', { type: 'button', class: 'cal-nav', 'aria-label': 'Mês anterior' }, '‹');
  const next = h('button', { type: 'button', class: 'cal-nav', 'aria-label': 'Próximo mês' }, '›');
  const prevYear = years ? h('button', { type: 'button', class: 'cal-nav cal-year', 'aria-label': 'Ano anterior', title: 'Ano anterior' }, '«') : null;
  const nextYear = years ? h('button', { type: 'button', class: 'cal-nav cal-year', 'aria-label': 'Próximo ano', title: 'Próximo ano' }, '»') : null;
  const grid = h('div', { class: 'cal-grid', role: 'grid' });
  append(pop, [h('div', { class: 'cal-head' }, h('span', { class: 'cal-navs' }, prevYear, prev), title, h('span', { class: 'cal-navs' }, next, nextYear)),
    h('div', { class: 'cal-week', 'aria-hidden': 'true' }, WEEKDAYS.map(([s, full]) => h('span', { title: full }, s))),
    grid,
    onClear && value ? h('button', { type: 'button', class: 'cal-clear', onclick: () => { closeCalendar(); onClear(); anchor.focus(); } }, 'Limpar data') : null]);

  const today = toIso(new Date());
  const disabled = (d) => (maxDate && d > maxDate) || (minDate && d < minDate);

  function render() {
    title.textContent = `${MONTHS[view.getMonth()]} de ${view.getFullYear()}`;
    const nextMonth = new Date(view.getFullYear(), view.getMonth() + 1, 1);
    next.disabled = Boolean(maxDate && nextMonth > maxDate);
    prev.disabled = Boolean(minDate && new Date(view.getFullYear(), view.getMonth(), 0) < minDate);
    if (nextYear) nextYear.disabled = Boolean(maxDate && new Date(view.getFullYear() + 1, view.getMonth(), 1) > maxDate);
    if (prevYear) prevYear.disabled = Boolean(minDate && new Date(view.getFullYear() - 1, view.getMonth() + 1, 0) < minDate);
    const cells = [];
    for (let i = 0; i < view.getDay(); i++) cells.push(h('span', { class: 'cal-empty' }));
    const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
    for (let day = 1; day <= days; day++) {
      const date = new Date(view.getFullYear(), view.getMonth(), day);
      const iso = toIso(date);
      const isFocus = toIso(focusDay) === iso;
      cells.push(h('button', {
        type: 'button',
        class: ['cal-day', iso === today ? 'is-today' : '', selected && toIso(selected) === iso ? 'is-selected' : ''].join(' ').trim(),
        disabled: disabled(date),
        tabindex: isFocus ? '0' : '-1',
        'aria-label': new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date),
        'aria-pressed': selected && toIso(selected) === iso ? 'true' : 'false',
        dataset: { iso },
        onclick: () => pick(iso)
      }, String(day)));
    }
    clear(grid, cells);
  }

  function pick(iso) {
    closeCalendar();
    onPick(iso);
    anchor.focus();
  }

  function move(days) {
    const d = new Date(focusDay);
    d.setDate(d.getDate() + days);
    if (disabled(d)) return;
    focusDay = d;
    if (d.getMonth() !== view.getMonth() || d.getFullYear() !== view.getFullYear()) view = new Date(d.getFullYear(), d.getMonth(), 1);
    render();
    grid.querySelector(`[data-iso="${toIso(focusDay)}"]`)?.focus();
  }

  prev.addEventListener('click', () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); render(); });
  next.addEventListener('click', () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); render(); });
  prevYear?.addEventListener('click', () => { view = new Date(view.getFullYear() - 1, view.getMonth(), 1); render(); });
  nextYear?.addEventListener('click', () => { view = new Date(view.getFullYear() + 1, view.getMonth(), 1); render(); });
  pop.addEventListener('keydown', (e) => {
    const keys = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in keys && e.target.classList.contains('cal-day')) { e.preventDefault(); move(keys[e.key]); }
    if (e.key === 'Escape') { e.preventDefault(); closeCalendar(); anchor.focus(); }
  });

  render();
  anchor.setAttribute('aria-expanded', 'true');
  anchor.parentElement.append(pop);
  openCalendar.current = { pop, anchor };
  (grid.querySelector('[tabindex="0"]') || grid.querySelector('.cal-day:not([disabled])'))?.focus();
  document.addEventListener('pointerdown', outside, true);
}

function outside(e) {
  const cur = openCalendar.current;
  if (cur && !cur.pop.contains(e.target) && !cur.anchor.contains(e.target)) closeCalendar();
}

export function closeCalendar() {
  const cur = openCalendar.current;
  if (!cur) return;
  cur.pop.remove();
  cur.anchor.setAttribute('aria-expanded', 'false');
  openCalendar.current = null;
  document.removeEventListener('pointerdown', outside, true);
}

// ---------- Listas de seleção com visual próprio ----------
// O <select> continua existindo (guarda o valor e avisa mudanças), mas a lista que abre
// é nossa em vez da do Windows. Vale para todas as caixas de seleção do sistema.
let openSelect = null;

export function initCustomSelects() {
  // Em celular/tablet a lista nativa (roda de opções) é mais confortável: mantém.
  if (!window.matchMedia('(pointer: fine)').matches) return;

  document.addEventListener('mousedown', (event) => {
    const select = event.target.closest?.('select');
    if (!select || select.disabled || select.multiple || select.size > 1 || event.button !== 0) return;
    event.preventDefault();
    select.focus();
    if (openSelect?.select === select) closeSelectList(); else openSelectList(select);
  }, true);

  document.addEventListener('keydown', (event) => {
    const select = event.target;
    if (select?.tagName !== 'SELECT' || select.disabled || openSelect) return;
    const opens = event.key === ' ' || event.key === 'Enter' || event.key === 'F4' || (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp'));
    if (opens) { event.preventDefault(); openSelectList(select); }
  }, true);

  window.addEventListener('resize', closeSelectList);
  // Fecha ao rolar só se a caixa realmente saiu do lugar (evita fechar por uma rolagem que já tinha acontecido)
  document.addEventListener('scroll', (event) => {
    if (!openSelect || openSelect.list.contains(event.target)) return;
    const r = openSelect.select.getBoundingClientRect();
    if (Math.abs(r.top - openSelect.top) > 2 || Math.abs(r.left - openSelect.left) > 2) closeSelectList();
  }, true);
}

function openSelectList(select) {
  closeSelectList();
  const host = select.closest('dialog') || document.body; // dentro de janelas, a lista precisa ficar na janela
  const list = h('div', { class: 'select-list', role: 'listbox', tabindex: '-1', 'aria-label': select.getAttribute('aria-label') || '' });
  const items = [];
  Array.from(select.options).forEach((opt, index) => {
    if (opt.hidden) return;
    const item = h('div', {
      class: `select-option${opt.selected ? ' is-selected' : ''}${opt.disabled ? ' is-disabled' : ''}`,
      role: 'option', id: `sel-opt-${index}`, 'aria-selected': String(opt.selected), 'aria-disabled': String(opt.disabled),
      title: opt.title || null, dataset: { index }
    },
    h('span', { class: 'select-check', 'aria-hidden': 'true' }),
    h('span', { class: 'select-label' }, opt.textContent));
    item.addEventListener('mousedown', (e) => e.preventDefault());
    item.addEventListener('click', () => { if (!opt.disabled) choose(index); });
    item.addEventListener('mousemove', () => setActive(items.indexOf(item)));
    items.push(item);
    list.append(item);
  });
  if (!items.length) return;

  let active = Math.max(0, items.findIndex((i) => i.classList.contains('is-selected')));

  function setActive(i, scroll = false) {
    if (i < 0 || i >= items.length) return;
    items[active]?.classList.remove('is-active');
    active = i;
    items[active].classList.add('is-active');
    list.setAttribute('aria-activedescendant', items[active].id);
    if (scroll) {
      // rola só dentro da lista (scrollIntoView poderia rolar a página e fechar a lista)
      const it = items[active];
      if (it.offsetTop < list.scrollTop) list.scrollTop = it.offsetTop - 4;
      else if (it.offsetTop + it.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = it.offsetTop + it.offsetHeight - list.clientHeight + 4;
    }
  }

  function choose(index) {
    const changed = select.selectedIndex !== Number(index);
    select.selectedIndex = Number(index);
    closeSelectList();
    select.focus();
    if (changed) {
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function step(dir) {
    let i = active;
    do { i += dir; } while (items[i] && items[i].classList.contains('is-disabled'));
    if (items[i]) setActive(i, true);
  }

  let typed = '';
  let typedTimer = null;
  list.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0, true); }
    else if (e.key === 'End') { e.preventDefault(); setActive(items.length - 1, true); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!items[active].classList.contains('is-disabled')) choose(items[active].dataset.index); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSelectList(); select.focus(); }
    else if (e.key === 'Tab') { closeSelectList(); select.focus(); }
    else if (e.key.length === 1) {
      // digitar letras pula para a opção que começa com elas
      typed += normalize(e.key);
      clearTimeout(typedTimer);
      typedTimer = setTimeout(() => { typed = ''; }, 700);
      const found = items.findIndex((it) => normalize(it.textContent).startsWith(typed));
      if (found >= 0) setActive(found, true);
    }
  });

  host.append(list);
  const rect = select.getBoundingClientRect();
  const width = Math.max(rect.width, 180);
  list.style.minWidth = `${width}px`;
  list.style.maxWidth = `${Math.max(width, 360)}px`;
  const height = Math.min(list.scrollHeight + 2, 320);
  const below = window.innerHeight - rect.bottom;
  const up = below < height + 12 && rect.top > below;
  list.style.maxHeight = `${Math.min(320, (up ? rect.top : below) - 16)}px`;
  list.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - list.offsetWidth - 8))}px`;
  list.style.top = up ? `${Math.max(8, rect.top - list.offsetHeight - 6)}px` : `${rect.bottom + 6}px`;
  list.classList.toggle('opens-up', up);
  select.setAttribute('aria-expanded', 'true');
  setActive(active, true);
  list.focus({ preventScroll: true });

  // Ligado na hora (e desligado ao fechar): nunca fica "sobrando" para fechar outra lista depois
  const outside = (e) => { if (!list.contains(e.target) && e.target !== select) closeSelectList(); };
  document.addEventListener('mousedown', outside, true);
  openSelect = { select, list, outside, top: rect.top, left: rect.left };
}

export function closeSelectList() {
  if (!openSelect) return;
  openSelect.list.remove();
  openSelect.select.setAttribute('aria-expanded', 'false');
  document.removeEventListener('mousedown', openSelect.outside, true);
  openSelect = null;
}

// ---------- Vibração leve ao confirmar (Android e iPhone) ----------
// Android: API de vibração. iPhone (iOS 18 ou mais novo): o interruptor nativo
// <input type="checkbox" switch> dá um "toque" leve quando é acionado; usamos um invisível.
// Precisa ser chamado direto no toque da pessoa (não depois de esperar o banco).
export function haptic(kind = 'leve') {
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(kind === 'erro' ? [30, 60, 30] : 12);
      return;
    }
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.append(input);
    document.head.append(label);
    label.click();
    label.remove();
  } catch { /* sem vibração neste aparelho */ }
}

// ---------- Cores livres (aviso geral) ----------
export const isHexColor = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
// Escolhe texto branco ou escuro, o que der mais contraste com a cor de fundo
export function readableText(hex) {
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const dark = '#17222e';
  const Ldark = 0.0157;
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / (Ldark + 0.05)) ? '#ffffff' : dark;
}
