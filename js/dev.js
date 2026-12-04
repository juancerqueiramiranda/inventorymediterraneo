// Ferramentas do nível Dev: diagnóstico, "ver como", erros, avisos/manutenção,
// forçar atualização, backup e importação de produtos.
// Tudo aqui também é protegido no servidor (firestore.rules): sem ser Dev, nada funciona.

import { h, clear, $, $$, toast, openModal, closeModal, confirmDialog, fmtDateTime, fmtNum, normalize, downloadCsv, field, selectEl, toDate } from './ui.js';

const UNITS = ['un', 'cx', 'pct', 'resma', 'rolo', 'par', 'kg', 'L', 'm'];

export function createDev(ctx) {
  const { state } = ctx;
  let tab = 'diagnostico';
  let errorSearch = '';
  let importPlan = null;

  // ---------------------------------------------------------------
  //  Navegação entre abas
  // ---------------------------------------------------------------
  for (const btn of $$('[data-devtab]')) {
    btn.addEventListener('click', () => { tab = btn.dataset.devtab; render(); });
  }

  function render() {
    if (state.realLevel < 5) return;
    for (const btn of $$('[data-devtab]')) {
      const on = btn.dataset.devtab === tab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    }
    const panel = $('#dev-panel');
    if (tab === 'diagnostico') clear(panel, diagnosticsPanel());
    if (tab === 'erros') { markErrorsSeen(); clear(panel, errorsPanel()); }
    if (tab === 'avisos') clear(panel, noticesPanel());
    if (tab === 'dados') clear(panel, dataPanel());
    renderErrorBadge();
  }

  const card = (title, ...children) => h('article', { class: 'panel dev-card' }, h('h2', {}, title), children);
  const kv = (rows) => h('dl', { class: 'kv' }, rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v ?? '—'))));

  // ---------------------------------------------------------------
  //  1) Diagnóstico + 2) Ver como
  // ---------------------------------------------------------------
  function environment() {
    if (ctx.isDesktopApp()) return 'Programa de Windows';
    if (window.matchMedia('(display-mode: standalone)').matches) return 'App instalado (navegador)';
    return 'Navegador';
  }

  function browserName() {
    const ua = navigator.userAgent;
    const m = ua.match(/(Edg|OPR|Chrome|Firefox|Safari)\/([\d.]+)/);
    const names = { Edg: 'Edge', OPR: 'Opera', Chrome: 'Chrome', Firefox: 'Firefox', Safari: 'Safari' };
    return m ? `${names[m[1]]} ${m[2].split('.')[0]}` : 'Desconhecido';
  }

  function diagnosticsPanel() {
    const viewSelect = selectEl({ 'aria-label': 'Ver o sistema como' }, [
      { value: '', label: 'Desenvolvedor (você)' },
      { value: '4', label: 'Administrador' },
      { value: '3', label: 'Gestor' },
      { value: '2', label: 'Operador' },
      { value: '1', label: 'Consulta' }
    ], state.viewAs || '');
    viewSelect.addEventListener('change', () => ctx.setViewAs(viewSelect.value ? Number(viewSelect.value) : null));

    const connOut = h('p', { class: 'muted small', 'aria-live': 'polite' }, 'Mede quanto o banco demora para responder.');
    const sessionBox = h('div', {}, h('p', { class: 'muted small' }, 'Carregando…'));
    const cacheBox = h('div', {}, h('p', { class: 'muted small' }, 'Carregando…'));

    const info = {
      'Versão do sistema': ctx.APP_VERSION,
      'Firebase (SDK)': ctx.SDK_VERSION,
      'Ambiente': environment(),
      'Navegador': browserName(),
      'Sistema operacional': /Windows/.test(navigator.userAgent) ? 'Windows' : /Android/.test(navigator.userAgent) ? 'Android' : /iPhone|iPad/.test(navigator.userAgent) ? 'iOS' : /Mac/.test(navigator.userAgent) ? 'macOS' : /Linux/.test(navigator.userAgent) ? 'Linux' : 'Outro',
      'Internet': navigator.onLine ? 'Conectado' : 'Sem conexão',
      'Tela': `${window.innerWidth} × ${window.innerHeight}`,
      'Produtos carregados': fmtNum(state.products.length),
      'Movimentações carregadas': fmtNum(state.movements.length),
      'Modo manutenção': state.config?.maintenance ? 'Ligado' : 'Desligado'
    };

    // Sessão (token do Firebase)
    (async () => {
      const user = state.fb.auth.currentUser;
      try {
        const token = await user.getIdTokenResult();
        const rows = [
          ['UID', user.uid],
          ['E-mail', user.email],
          ['E-mail confirmado', user.emailVerified ? 'Sim' : 'Não'],
          ['Formas de login', user.providerData.map((p) => p.providerId === 'password' ? 'usuário e senha' : p.providerId === 'google.com' ? 'Google' : p.providerId).join(', ')],
          ['Nível real', `${ctx.ROLES.dev.label} (5)`],
          ['Usuário', state.profile?.username],
          ['Login feito em', fmtDateTime(new Date(token.authTime))],
          ['Token expira em', fmtDateTime(new Date(token.expirationTime))]
        ];
        info._session = Object.fromEntries(rows);
        clear(sessionBox, kv(rows));
      } catch (error) {
        clear(sessionBox, h('p', { class: 'form-error' }, 'Não foi possível ler a sessão.'));
      }
    })();

    // Cache do app instalado
    (async () => {
      try {
        const keys = 'caches' in window ? await caches.keys() : [];
        const sw = navigator.serviceWorker?.controller ? 'Ativo' : 'Não ativo';
        clear(cacheBox, kv([['Service worker', sw], ['Caches', keys.join(', ') || 'nenhum']]));
      } catch {
        clear(cacheBox, h('p', { class: 'muted small' }, 'Indisponível neste navegador.'));
      }
    })();

    const testConn = async (e) => {
      const { F, db } = state.fb;
      const btn = e.currentTarget;
      btn.disabled = true;
      connOut.textContent = 'Testando…';
      const times = [];
      try {
        for (let i = 0; i < 3; i++) {
          const t0 = performance.now();
          await (F.getDocFromServer || F.getDoc)(F.doc(db, 'config', 'app'));
          times.push(Math.round(performance.now() - t0));
        }
        const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
        connOut.textContent = `Média de ${avg} ms (${times.join(' / ')} ms). ${avg < 300 ? 'Ótimo.' : avg < 800 ? 'Normal.' : 'Lento: verifique a internet.'}`;
        info['Tempo de resposta'] = `${avg} ms`;
      } catch (error) {
        connOut.textContent = `Falhou: ${error.code || error.message}`;
      } finally {
        btn.disabled = false;
      }
    };

    const copyAll = async () => {
      const text = JSON.stringify({ ...info, geradoEm: new Date().toISOString(), userAgent: navigator.userAgent }, null, 2);
      try { await navigator.clipboard.writeText(text); toast('Diagnóstico copiado.', 'success'); } catch { toast('Não foi possível copiar.', 'error'); }
    };

    const clearCache = async () => {
      const ok = await confirmDialog({ title: 'Limpar cache do app', message: 'Apaga os arquivos guardados do sistema neste computador e recarrega a página. Os dados do estoque não são afetados.', confirmLabel: 'Limpar e recarregar' });
      if (!ok) return;
      try {
        for (const reg of (await navigator.serviceWorker?.getRegistrations?.()) || []) await reg.unregister();
        for (const key of ('caches' in window ? await caches.keys() : [])) await caches.delete(key);
      } finally {
        location.reload();
      }
    };

    return h('div', { class: 'dev-grid' },
      card('Ver como',
        h('p', { class: 'muted small' }, 'Mostra as telas como outro nível veria, para conferir botões e menus. É só visual: o servidor continua usando o seu acesso de Dev.'),
        field('Ver o sistema como', viewSelect)),
      card('Sistema', kv(Object.entries(info))),
      card('Sessão', sessionBox),
      card('Conexão com o banco',
        connOut,
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: testConn }, 'Testar conexão')),
      card('Cache do app', cacheBox,
        h('div', { class: 'row-gap' },
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: clearCache }, 'Limpar cache e recarregar'),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: copyAll }, 'Copiar diagnóstico'))));
  }

  // ---------------------------------------------------------------
  //  3) Registro de erros
  // ---------------------------------------------------------------
  const SEEN_KEY = 'inv_dev_erros_vistos';
  const seenAt = () => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } };
  function markErrorsSeen() { try { localStorage.setItem(SEEN_KEY, String(Date.now())); } catch { /* sem armazenamento */ } }

  function renderErrorBadge() {
    const since = seenAt();
    const unseen = tab === 'erros' && document.body.dataset.section === 'dev' ? 0
      : state.errors.filter((e) => (toDate(e.at)?.getTime() || Date.now()) > since).length;
    for (const id of ['#dev-badge', '#dev-tab-badge']) {
      const badge = $(id);
      if (!badge) continue;
      badge.textContent = unseen > 99 ? '99+' : unseen;
      badge.classList.toggle('hidden', !unseen);
    }
  }

  function errorsPanel() {
    const rowsBox = h('tbody');
    const countEl = h('p', { class: 'muted small' });
    const search = h('input', { type: 'search', placeholder: 'Buscar por código, mensagem, pessoa ou tela', 'aria-label': 'Buscar erros', maxlength: 80, value: errorSearch });

    const paint = () => {
      const term = normalize(errorSearch);
      const list = state.errors.filter((e) => !term || normalize(`${e.code} ${e.message} ${e.where} ${e.username} ${e.email} ${e.env}`).includes(term));
      countEl.textContent = state.errors.length
        ? `${fmtNum(list.length)} de ${fmtNum(state.errors.length)} erros registrados (os 500 mais recentes).`
        : '';
      if (!list.length) {
        clear(rowsBox, h('tr', {}, h('td', { colspan: 5, class: 'empty' }, state.errors.length ? 'Nada com essa busca.' : 'Nenhum erro registrado. Ótimo sinal.')));
        return;
      }
      clear(rowsBox, list.map((e) => h('tr', { class: 'clickable', tabindex: '0', onclick: () => showError(e), onkeydown: (ev) => { if (ev.key === 'Enter') showError(e); } },
        h('td', { class: 'nowrap' }, fmtDateTime(e.at)),
        h('td', {}, h('code', {}, e.code)),
        h('td', { class: 'muted cell-clip' }, e.message || '—'),
        h('td', {}, e.where || '—'),
        h('td', {}, e.username || e.email || '—'))));
    };
    search.addEventListener('input', () => { errorSearch = search.value; paint(); });
    paint();

    const clearAll = async () => {
      if (!state.errors.length) return;
      const ok = await confirmDialog({ title: 'Apagar registros de erro', message: `Apagar os ${fmtNum(state.errors.length)} registros? Isso não pode ser desfeito.`, confirmLabel: 'Apagar todos', danger: true });
      if (!ok) return;
      const { F, db } = state.fb;
      try {
        const ids = state.errors.map((e) => e.id);
        for (let i = 0; i < ids.length; i += 400) {
          const batch = F.writeBatch(db);
          for (const id of ids.slice(i, i + 400)) batch.delete(F.doc(db, 'errors', id));
          await batch.commit();
        }
        toast('Registros apagados.', 'success');
      } catch (error) {
        ctx.reportError(error);
      }
    };

    errorsPanel.repaint = paint;
    return h('div', {},
      h('div', { class: 'toolbar' }, search,
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => exportErrors() }, 'Exportar planilha'),
        h('button', { type: 'button', class: 'btn btn-danger-ghost', onclick: clearAll }, 'Apagar todos')),
      countEl,
      h('p', { class: 'muted small' }, 'O sistema registra sozinho os erros que acontecem com qualquer pessoa logada: falhas de permissão, de conexão, de e-mail e erros inesperados. Clique numa linha para ver os detalhes.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['Quando', 'Código', 'Mensagem', 'Onde', 'Quem'].map((t) => h('th', { scope: 'col' }, t)))),
        rowsBox)));
  }

  function showError(e) {
    openModal({
      title: 'Detalhes do erro',
      wide: true,
      body: kv([
        ['Quando', fmtDateTime(e.at)],
        ['Código', e.code],
        ['Mensagem', e.message],
        ['Onde', e.where],
        ['Pessoa', [e.username, e.email].filter(Boolean).join(' · ')],
        ['UID', e.uid],
        ['Ambiente', e.env],
        ['Versão', e.version],
        ['Navegador', e.ua]
      ]),
      actions: [h('button', { type: 'button', class: 'btn btn-primary', onclick: closeModal }, 'Fechar')]
    });
  }

  function exportErrors() {
    const rows = [['Quando', 'Código', 'Mensagem', 'Onde', 'Usuário', 'E-mail', 'Ambiente', 'Versão', 'Navegador']];
    for (const e of state.errors) rows.push([fmtDateTime(e.at), e.code, e.message, e.where, e.username, e.email, e.env, e.version, e.ua]);
    downloadCsv(`erros-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  // ---------------------------------------------------------------
  //  4) Aviso geral, manutenção + 5) Forçar atualização
  // ---------------------------------------------------------------
  async function saveConfig(changes, auditAction, auditDetail) {
    const { F, db } = state.fb;
    const batch = F.writeBatch(db);
    batch.set(F.doc(db, 'config', 'app'), { ...changes, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid }, { merge: true });
    batch.set(F.doc(F.collection(db, 'audit')), ctx.auditEntry(auditAction, auditDetail));
    await batch.commit();
  }

  function noticesPanel() {
    const cfg = state.config || {};
    const noticeText = h('textarea', { maxlength: 300, rows: 3, placeholder: 'Ex.: O sistema vai ficar fora do ar hoje às 18h para manutenção.' }, cfg.notice || '');
    const tone = selectEl({}, [{ value: 'info', label: 'Informação (azul)' }, { value: 'warn', label: 'Atenção (amarelo)' }], cfg.noticeTone || 'info');
    const maintText = h('textarea', { maxlength: 300, rows: 2, placeholder: 'Ex.: Estamos atualizando o sistema. Volte às 18h30.' }, cfg.maintenanceMessage || '');

    const publishNotice = async (e) => {
      const text = noticeText.value.trim();
      if (!text) { toast('Escreva o aviso.', 'error'); return; }
      await withBusy(e, async () => {
        await saveConfig({ notice: text, noticeTone: tone.value }, 'Aviso geral publicado', text);
        toast('Aviso publicado para todos.', 'success');
      });
    };
    const removeNotice = async (e) => withBusy(e, async () => {
      await saveConfig({ notice: '' }, 'Aviso geral removido', '');
      toast('Aviso removido.', 'success');
    });

    const toggleMaintenance = async (e) => {
      const turningOn = !cfg.maintenance;
      const ok = await confirmDialog({
        title: turningOn ? 'Ligar modo manutenção' : 'Desligar modo manutenção',
        message: turningOn
          ? 'Todo mundo, inclusive administradores, fica bloqueado até você desligar. Só você continua usando. Quem estiver com o sistema aberto vê a tela de manutenção na hora.'
          : 'O sistema volta a funcionar para todo mundo.',
        confirmLabel: turningOn ? 'Ligar manutenção' : 'Desligar manutenção',
        danger: turningOn
      });
      if (!ok) return;
      await withBusy(e, async () => {
        await saveConfig({ maintenance: turningOn, maintenanceMessage: maintText.value.trim() },
          turningOn ? 'Manutenção ligada' : 'Manutenção desligada', maintText.value.trim());
        toast(turningOn ? 'Manutenção ligada.' : 'Manutenção desligada.', 'success');
      });
    };

    const forceReload = async (e) => {
      const ok = await confirmDialog({
        title: 'Atualizar todos agora',
        message: 'Todos os computadores com o sistema aberto (site, app e programa de Windows) vão mostrar um aviso e recarregar em 10 segundos, pegando a versão mais recente.',
        confirmLabel: 'Atualizar todos'
      });
      if (!ok) return;
      await withBusy(e, async () => {
        const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        ctx.ignoreReloadToken(token); // você não precisa recarregar
        await saveConfig({ reloadToken: token }, 'Atualização forçada', `token ${token}`);
        toast('Pedido de atualização enviado para todos.', 'success');
      });
    };

    return h('div', { class: 'dev-grid' },
      card('Aviso geral',
        h('p', { class: 'muted small' }, 'Aparece numa faixa no topo para todo mundo, inclusive na tela de login.'),
        field('Mensagem', noticeText),
        field('Tipo', tone),
        cfg.notice ? h('p', { class: 'small' }, 'Publicado agora: ', h('strong', {}, cfg.notice)) : h('p', { class: 'muted small' }, 'Nenhum aviso publicado.'),
        h('div', { class: 'row-gap' },
          h('button', { type: 'button', class: 'btn btn-primary', onclick: publishNotice }, cfg.notice ? 'Atualizar aviso' : 'Publicar aviso'),
          cfg.notice ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: removeNotice }, 'Remover aviso') : null)),
      card('Modo manutenção',
        h('p', { class: `maint-state ${cfg.maintenance ? 'on' : ''}` }, cfg.maintenance ? 'Ligado: só você está usando o sistema.' : 'Desligado: o sistema está liberado.'),
        field('Mensagem na tela de manutenção', maintText, 'Opcional. Se ficar em branco, aparece uma mensagem padrão.'),
        h('button', { type: 'button', class: `btn ${cfg.maintenance ? 'btn-primary' : 'btn-danger'}`, onclick: toggleMaintenance }, cfg.maintenance ? 'Desligar manutenção' : 'Ligar manutenção')),
      card('Forçar atualização',
        h('p', { class: 'muted small' }, 'Use depois de publicar uma mudança importante, para ninguém continuar numa versão antiga.'),
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: forceReload }, 'Atualizar todos agora')));
  }

  async function withBusy(event, fn) {
    const btn = event?.currentTarget;
    if (btn) btn.disabled = true;
    try { await fn(); } catch (error) { ctx.reportError(error); } finally { if (btn) btn.disabled = false; }
  }

  // ---------------------------------------------------------------
  //  6) Backup e importação
  // ---------------------------------------------------------------
  function plain(value) {
    if (value && typeof value.toDate === 'function') return value.toDate().toISOString();
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map(plain);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
    return value;
  }

  async function downloadBackup(e) {
    const { F, db } = state.fb;
    await withBusy(e, async () => {
      const names = ['products', 'categories', 'groups', 'movements', 'users', 'audit', 'errors', 'config'];
      const out = { sistema: 'Inventário Mediterrâneo', versao: ctx.APP_VERSION, geradoEm: new Date().toISOString(), colecoes: {} };
      for (const name of names) {
        const snap = await F.getDocs(F.collection(db, name));
        out.colecoes[name] = snap.docs.map((d) => ({ id: d.id, ...plain(d.data()) }));
      }
      const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: `backup-inventario-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const NAMES = { products: 'produtos', categories: 'grupos', groups: 'setores', movements: 'movimentações', users: 'usuários', audit: 'registros de histórico', errors: 'erros', config: 'configuração' };
      const counts = Object.entries(out.colecoes).map(([k, v]) => `${v.length} ${NAMES[k] || k}`).join(', ');
      toast(`Backup baixado (${counts}).`, 'success');
      ctx.logAudit('Backup baixado', counts);
    });
  }

  function downloadTemplate() {
    downloadCsv('modelo-importacao-produtos.csv', [
      ['Produto', 'Código', 'Grupo', 'Setor', 'Local', 'Quantidade', 'Unidade', 'Mínimo', 'Observações'],
      ['Papel A4 75g', 'PAP-001', 'Papelaria', 'Secretaria', 'Almoxarifado, prateleira 1', '40', 'resma', '10', ''],
      ['Detergente neutro 500ml', '', 'Limpeza', 'Manutenção', 'Depósito', '12', 'un', '4', 'Marca indiferente']
    ]);
  }

  function dataPanel() {
    const fileInput = h('input', { type: 'file', accept: '.csv,text/csv', class: 'sr-only', id: 'import-file' });
    const fileLabel = h('label', { for: 'import-file', class: 'file-drop' },
      h('strong', {}, 'Escolher planilha (.csv)'),
      h('span', { class: 'muted small' }, 'No Excel: Arquivo → Salvar como → CSV. A planilha exportada pelo próprio sistema também serve.'));
    const previewBox = h('div', { class: 'import-preview' });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) { toast('Arquivo grande demais (máximo 5 MB).', 'error'); return; }
      const text = await file.text();
      importPlan = planImport(text);
      clear(previewBox, importPreview());
      fileInput.value = '';
    });
    if (importPlan) previewBox.append(importPreview());

    return h('div', { class: 'dev-grid' },
      card('Backup completo',
        h('p', { class: 'muted small' }, 'Baixa um arquivo com tudo: produtos, movimentações, grupos, setores, usuários, histórico, erros e configuração. Guarde num lugar seguro: ele tem dados das pessoas.'),
        h('button', { type: 'button', class: 'btn btn-primary', onclick: downloadBackup }, 'Baixar backup')),
      h('article', { class: 'panel dev-card dev-wide' },
        h('h2', {}, 'Importar produtos de planilha'),
        h('p', { class: 'muted small' }, 'Colunas aceitas: Produto (obrigatória), Código, Grupo, Setor, Local, Quantidade, Unidade, Mínimo, Observações. A ordem não importa.'),
        h('div', { class: 'row-gap' },
          fileLabel, fileInput,
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: downloadTemplate }, 'Baixar modelo')),
        previewBox));
  }

  // --- leitura de CSV (aceita ; ou , e campos entre aspas) ---
  function parseCsv(text) {
    text = text.replace(/^﻿/, '');
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const delim = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ';' : ',';
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim()));
  }

  const HEADERS = {
    name: ['produto', 'nome', 'nome do produto', 'item', 'descricao'],
    code: ['codigo', 'cod', 'sku'],
    group: ['grupo', 'categoria', 'tipo'],
    sector: ['setor', 'area', 'departamento'],
    location: ['local', 'onde fica', 'localizacao'],
    quantity: ['quantidade', 'qtd', 'qtde', 'estoque', 'quantidade inicial'],
    unit: ['unidade', 'un', 'medida'],
    min: ['minimo', 'estoque minimo', 'qtd minima', 'quantidade minima'],
    notes: ['observacoes', 'observacao', 'obs', 'notas']
  };

  function toInt(value) {
    const t = String(value ?? '').trim().replace(/\./g, '').replace(',', '.');
    if (!t) return 0;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 && Number.isInteger(n) && n <= 1e9 ? n : null;
  }

  function planImport(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) return { error: 'A planilha está vazia ou só tem o cabeçalho.' };
    const header = rows[0].map((c) => normalize(c));
    const col = {};
    for (const [key, names] of Object.entries(HEADERS)) {
      const idx = header.findIndex((h2) => names.includes(h2));
      if (idx >= 0) col[key] = idx;
    }
    if (col.name === undefined) return { error: 'Não encontrei a coluna "Produto". Confira o cabeçalho da planilha (primeira linha).' };
    const existing = new Set(state.products.map((p) => normalize(p.name)));
    const seen = new Set();
    const items = rows.slice(1).map((r, i) => {
      const get = (k) => (col[k] === undefined ? '' : String(r[col[k]] ?? '').trim());
      const item = {
        line: i + 2,
        name: get('name').slice(0, 120),
        code: get('code').slice(0, 40),
        group: get('group').slice(0, 60),
        sector: get('sector').slice(0, 60),
        location: get('location').slice(0, 80),
        quantity: toInt(get('quantity')),
        unit: UNITS.find((u) => u.toLowerCase() === get('unit').toLowerCase()) || 'un',
        min: toInt(get('min')),
        notes: get('notes').slice(0, 500),
        problem: ''
      };
      const key = normalize(item.name);
      if (!item.name) item.problem = 'Sem nome';
      else if (item.quantity === null) item.problem = 'Quantidade inválida';
      else if (item.min === null) item.problem = 'Mínimo inválido';
      else if (seen.has(key)) item.problem = 'Repetido na planilha';
      else if (existing.has(key)) item.problem = 'Já existe no sistema';
      seen.add(key);
      return item;
    });
    return { items, skipExisting: true, createTaxonomy: true };
  }

  function importPreview() {
    if (!importPlan) return h('div');
    if (importPlan.error) return h('p', { class: 'form-error' }, importPlan.error);
    const valid = () => importPlan.items.filter((i) => !i.problem || (i.problem === 'Já existe no sistema' && !importPlan.skipExisting));
    const bad = importPlan.items.filter((i) => i.problem && i.problem !== 'Já existe no sistema').length;
    const dup = importPlan.items.filter((i) => i.problem === 'Já existe no sistema').length;
    const newGroups = new Set(importPlan.items.map((i) => i.group).filter((g) => g && !state.categories.some((c) => normalize(c.name) === normalize(g))));
    const newSectors = new Set(importPlan.items.map((i) => i.sector).filter((s) => s && !state.groups.some((c) => normalize(c.name) === normalize(s))));

    const skipBox = h('input', { type: 'checkbox', checked: importPlan.skipExisting });
    const taxBox = h('input', { type: 'checkbox', checked: importPlan.createTaxonomy });
    const summary = h('p', { class: 'import-summary' });
    const go = h('button', { type: 'button', class: 'btn btn-primary' });
    const progress = h('p', { class: 'muted small', 'aria-live': 'polite' });
    const update = () => {
      importPlan.skipExisting = skipBox.checked;
      importPlan.createTaxonomy = taxBox.checked;
      const n = valid().length;
      summary.textContent = `${fmtNum(importPlan.items.length)} linhas · ${fmtNum(n)} para importar · ${fmtNum(bad)} com problema${dup ? ` · ${fmtNum(dup)} já existem` : ''}`;
      go.textContent = n ? `Importar ${fmtNum(n)} ${n === 1 ? 'produto' : 'produtos'}` : 'Nada para importar';
      go.disabled = !n;
    };
    skipBox.addEventListener('change', update);
    taxBox.addEventListener('change', update);
    update();

    go.addEventListener('click', async () => {
      const list = valid();
      const ok = await confirmDialog({ title: 'Importar produtos', message: `Cadastrar ${fmtNum(list.length)} produtos? As quantidades entram como "Estoque inicial" no histórico.`, confirmLabel: 'Importar' });
      if (!ok) return;
      go.disabled = true;
      try {
        const done = await runImport(list, (i) => { progress.textContent = `Importando… ${fmtNum(i)} de ${fmtNum(list.length)}`; });
        progress.textContent = `Pronto: ${fmtNum(done)} produtos importados.`;
        toast(`${fmtNum(done)} produtos importados.`, 'success');
        importPlan = null;
      } catch (error) {
        progress.textContent = 'A importação parou no meio. Os produtos já importados ficaram salvos; confira e importe o restante.';
        ctx.reportError(error);
      }
    });

    const sample = importPlan.items.slice(0, 50);
    return h('div', {},
      summary,
      newGroups.size || newSectors.size ? h('p', { class: 'muted small' },
        `Novos: ${[newGroups.size ? `${newGroups.size} grupo(s) (${[...newGroups].slice(0, 5).join(', ')}${newGroups.size > 5 ? '…' : ''})` : '', newSectors.size ? `${newSectors.size} setor(es) (${[...newSectors].slice(0, 5).join(', ')}${newSectors.size > 5 ? '…' : ''})` : ''].filter(Boolean).join(' e ')}.`) : null,
      h('label', { class: 'check' }, skipBox, h('span', {}, 'Pular produtos que já existem (mesmo nome)')),
      h('label', { class: 'check' }, taxBox, h('span', {}, 'Criar grupos e setores que ainda não existem')),
      h('div', { class: 'table-wrap import-table' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['Linha', 'Produto', 'Grupo', 'Setor', 'Qtd.', 'Mín.', 'Situação'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, sample.map((i) => h('tr', { class: i.problem ? 'row-low' : '' },
          h('td', { class: 'muted' }, i.line), h('td', {}, i.name || '—'), h('td', {}, i.group || '—'), h('td', {}, i.sector || '—'),
          h('td', { class: 'num' }, i.quantity ?? '?'), h('td', { class: 'num' }, i.min ?? '?'),
          h('td', {}, i.problem ? h('span', { class: 'status off' }, i.problem) : h('span', { class: 'status on' }, 'Ok'))))))),
      importPlan.items.length > 50 ? h('p', { class: 'muted small' }, `Mostrando as 50 primeiras de ${fmtNum(importPlan.items.length)} linhas.`) : null,
      h('div', { class: 'row-gap' }, go, h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { importPlan = null; render(); } }, 'Cancelar')),
      progress);
  }

  async function runImport(list, onProgress) {
    const { F, db } = state.fb;
    const groupIds = new Map(); // nome normalizado -> id (coleção categories = Grupos)
    const sectorIds = new Map(); // (coleção groups = Setores)
    for (const c of state.categories) groupIds.set(normalize(c.name), c.id);
    for (const c of state.groups) sectorIds.set(normalize(c.name), c.id);

    if (importPlan.createTaxonomy) {
      const batch = F.writeBatch(db);
      let any = false;
      for (const [names, map, coll] of [[list.map((i) => i.group), groupIds, 'categories'], [list.map((i) => i.sector), sectorIds, 'groups']]) {
        for (const name of new Set(names.filter(Boolean))) {
          if (map.has(normalize(name))) continue;
          const ref = F.doc(F.collection(db, coll));
          batch.set(ref, { name, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid });
          map.set(normalize(name), ref.id);
          any = true;
        }
      }
      if (any) await batch.commit();
    }

    let done = 0;
    const queue = [...list];
    const worker = async () => {
      while (queue.length) {
        const item = queue.shift();
        const ref = F.doc(F.collection(db, 'products'));
        const batch = F.writeBatch(db);
        const data = {
          name: item.name, code: item.code,
          categoryId: groupIds.get(normalize(item.group)) || '',
          groupId: sectorIds.get(normalize(item.sector)) || '',
          unit: item.unit, quantity: item.quantity, minQuantity: item.min,
          location: item.location, notes: item.notes,
          createdAt: F.serverTimestamp(), createdBy: state.user.uid, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid
        };
        if (item.quantity > 0) {
          const mov = F.doc(F.collection(db, 'movements'));
          data.lastMovementId = mov.id;
          batch.set(mov, { productId: ref.id, productName: item.name, type: 'inicial', quantity: item.quantity, before: 0, after: item.quantity, note: 'Importado de planilha', by: state.user.uid, byName: ctx.myName(), at: F.serverTimestamp() });
        }
        batch.set(ref, data);
        await batch.commit();
        done += 1;
        onProgress(done);
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    ctx.logAudit('Produtos importados', `${done} produtos de planilha`);
    return done;
  }

  return {
    render,
    renderErrorBadge,
    onErrors() { if (tab === 'erros' && errorsPanel.repaint && document.body.dataset.section === 'dev') errorsPanel.repaint(); renderErrorBadge(); },
    onConfig() { if (tab === 'avisos' && document.body.dataset.section === 'dev') render(); }
  };
}
