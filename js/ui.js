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
  const dialog = $('#modal');
  if (dialog.open) dialog.close();
}

export function initModal() {
  const dialog = $('#modal');
  dialog.addEventListener('close', () => {
    if (typeof dialog._onClose === 'function') dialog._onClose();
    dialog._onClose = null;
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeModal();
  });
}

export function confirmDialog({ title, message, confirmLabel = 'Confirmar', danger = false }) {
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
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => finish(false) }, 'Cancelar'),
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

// Abre um calendário preso a "anchor". value/max em AAAA-MM-DD. onPick(iso) ao escolher.
export function openCalendar(anchor, { value, max, onPick }) {
  closeCalendar();
  const maxDate = max ? fromIso(max) : null;
  const selected = value ? fromIso(value) : null;
  let view = new Date((selected || maxDate || new Date()).getFullYear(), (selected || maxDate || new Date()).getMonth(), 1);
  let focusDay = selected || maxDate || new Date();

  const pop = h('div', { class: 'cal', role: 'dialog', 'aria-label': 'Escolher data' });
  const title = h('p', { class: 'cal-title', 'aria-live': 'polite' });
  const prev = h('button', { type: 'button', class: 'cal-nav', 'aria-label': 'Mês anterior' }, '‹');
  const next = h('button', { type: 'button', class: 'cal-nav', 'aria-label': 'Próximo mês' }, '›');
  const grid = h('div', { class: 'cal-grid', role: 'grid' });
  pop.append(h('div', { class: 'cal-head' }, prev, title, next),
    h('div', { class: 'cal-week', 'aria-hidden': 'true' }, WEEKDAYS.map(([s, full]) => h('span', { title: full }, s))),
    grid);

  const today = toIso(new Date());
  const disabled = (d) => maxDate && d > maxDate;

  function render() {
    title.textContent = `${MONTHS[view.getMonth()]} de ${view.getFullYear()}`;
    const nextMonth = new Date(view.getFullYear(), view.getMonth() + 1, 1);
    next.disabled = Boolean(maxDate && nextMonth > maxDate);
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
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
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
