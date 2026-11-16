/* ==========================================================================
   AlohaWin · Panel del Jefe · Prototipo interactivo
   Sin dependencias. Funciona abriendo index.html con file://
   ========================================================================== */
(function () {
  'use strict';

  // El prototipo se centra siempre; evita que el navegador restaure el scroll.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.addEventListener('load', () => window.scrollTo(0, 0));

  // ---------------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------------
  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  const money = new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 0,
  });

  let toastTimer = null;
  function showToast(message) {
    const toast = $('#toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  // ---------------------------------------------------------------------------
  // Datos de demostración
  // ---------------------------------------------------------------------------
  const products = {
    coke: {
      id: 'coke',
      name: 'Coca-Cola 600 ml',
      category: 'Refrescos',
      emoji: '🥤',
      supplier: 'Bebidas del Norte',
      cases: 5,
      unitsPerCase: 12,
      costPerCase: 360,
      stock: 30,
      daily: 10,
      days: 3,
      leadTime: 2,
      targetDays: 9,
      delivery: 'Sábado 7 de noviembre',
      status: 'RED',
      statusLabel: 'Crítico',
      rationale:
        'Vendes ~10 al día. El proveedor tarda 2 días; para cubrir 9 días, pide 5 cajas (60 unidades).',
    },
    club: {
      id: 'club',
      name: 'Cerveza Club 355 ml',
      category: 'Cervezas',
      emoji: '🍺',
      supplier: 'Distribuidora Central',
      cases: 3,
      unitsPerCase: 24,
      costPerCase: 432,
      stock: 16,
      daily: 8,
      days: 2,
      leadTime: 2,
      targetDays: 9,
      delivery: 'Sábado 7 de noviembre',
      status: 'RED',
      statusLabel: 'Crítico',
      rationale:
        'Vendes ~8 al día. Para cubrir 9 días, pide 3 cajas (72 unidades). Así llegas al fin de semana sin quedarte corto.',
    },
    water: {
      id: 'water',
      name: 'Agua Mineral 1 L',
      category: 'Aguas',
      emoji: '💧',
      supplier: 'Manantial del Valle',
      cases: 4,
      unitsPerCase: 12,
      costPerCase: 108,
      stock: 12,
      daily: 7,
      days: 2,
      leadTime: 1,
      targetDays: 8,
      delivery: 'Viernes 6 de noviembre',
      status: 'RED',
      statusLabel: 'Crítico',
      rationale:
        'Vendes ~7 al día. El proveedor tarda 1 día; para cubrir 8 días, pide 4 cajas (48 unidades).',
    },
  };

  const approved = Object.create(null);

  const transitOrders = [
    {
      number: 'P-2026-0141',
      name: 'Cerveza Corona 355 ml',
      emoji: '🍺',
      cases: 4,
      units: 96,
      supplier: 'Distribuidora Central',
      delivery: 'Mañana, viernes 6 de noviembre',
      total: 1536,
      status: 'En camino',
    },
  ];

  const historyOrders = [
    {
      number: 'P-2026-0140',
      name: 'Agua Mineral 1 L',
      emoji: '💧',
      cases: 2,
      units: 24,
      supplier: 'Manantial del Valle',
      date: 'Martes 3 de noviembre',
      total: 216,
      status: 'Recibido',
    },
    {
      number: 'P-2026-0139',
      name: 'Coca-Cola 600 ml',
      emoji: '🥤',
      cases: 4,
      units: 48,
      supplier: 'Bebidas del Norte',
      date: 'Lunes 2 de noviembre',
      total: 1440,
      status: 'Recibido',
    },
    {
      number: 'P-2026-0138',
      name: 'Jugo de Naranja 1 L',
      emoji: '🍊',
      cases: 3,
      units: 36,
      supplier: 'Distribuidora Central',
      date: 'Jueves 29 de octubre',
      total: 630,
      status: 'Recibido',
    },
  ];

  let nextOrderNumber = 142;

  const stockGroups = {
    GREEN: [
      { name: 'Cerveza Victoria 355 ml', units: 96, days: 12, emoji: '🍺' },
      { name: 'Cerveza León 355 ml', units: 84, days: 11, emoji: '🍺' },
      { name: 'Cerveza Dos Equis 355 ml', units: 72, days: 10, emoji: '🍺' },
      { name: 'Coca-Cola Sin Azúcar 600 ml', units: 120, days: 15, emoji: '🥤' },
      { name: 'Sprite 600 ml', units: 90, days: 12, emoji: '🥤' },
      { name: 'Fanta 600 ml', units: 66, days: 9, emoji: '🥤' },
      { name: 'Fresca 600 ml', units: 60, days: 10, emoji: '🥤' },
      { name: 'Té Helado 500 ml', units: 48, days: 8, emoji: '🧋' },
      { name: 'Agua de Jamaica 1 L', units: 54, days: 9, emoji: '🫗' },
      { name: 'Agua Natural 1 L', units: 110, days: 14, emoji: '💧' },
      { name: 'Jugo de Manzana 1 L', units: 42, days: 8, emoji: '🍎' },
      { name: 'Bebida Energética 500 ml', units: 36, days: 8, emoji: '⚡' },
    ],
    YELLOW: [
      { name: 'Cerveza Corona 355 ml', units: 36, days: 6, emoji: '🍺' },
      { name: 'Cerveza Modelo 355 ml', units: 24, days: 5, emoji: '🍺' },
      { name: 'Pepsi 600 ml', units: 28, days: 6, emoji: '🥤' },
      { name: 'Powerade Azul 600 ml', units: 18, days: 5, emoji: '🔵' },
      { name: 'Jugo de Naranja 1 L', units: 14, days: 4, emoji: '🍊' },
    ],
    RED: [
      { name: 'Coca-Cola 600 ml', units: 30, days: 3, emoji: '🥤', suggestionId: 'coke' },
      { name: 'Cerveza Club 355 ml', units: 16, days: 2, emoji: '🍺', suggestionId: 'club' },
      { name: 'Agua Mineral 1 L', units: 12, days: 2, emoji: '💧', suggestionId: 'water' },
    ],
  };

  const stockMeta = {
    GREEN: {
      label: 'Saludable',
      title: 'Stock saludable',
      tone: 'green',
      color: 'var(--green)',
      soft: 'var(--green-soft)',
      subtitle: '12 bebidas con más de 7 días de cobertura. Sin acción necesaria.',
    },
    YELLOW: {
      label: 'Cuidado',
      title: 'Stock en cuidado',
      tone: 'amber',
      color: 'var(--amber)',
      soft: 'var(--amber-soft)',
      subtitle: '5 bebidas con 4 a 7 días de cobertura. Conviene pedirlas esta semana.',
    },
    RED: {
      label: 'Crítico',
      title: 'Stock crítico',
      tone: 'red',
      color: 'var(--red)',
      soft: 'var(--red-soft)',
      subtitle: '3 bebidas con 3 días o menos. Requieren un pedido hoy.',
    },
  };

  const notifications = [
    {
      title: 'Descuadre crítico · Cerveza Club',
      body: 'Faltan 5 unidades entre el cierre de ayer y la apertura de hoy.',
      time: 'Hace 12 min',
      action: 'alerts',
      unread: true,
    },
    {
      title: 'Cierre recibido · Ana Ruiz',
      body: 'Ana envió el cierre del turno de la tarde. Ya puedes compararlo.',
      time: 'Hace 1 h',
      action: 'team',
      unread: true,
    },
    {
      title: 'Pedido en camino · Cerveza Corona',
      body: 'Tu pedido P-2026-0141 llega mañana viernes.',
      time: 'Hace 2 h',
      action: 'orders',
      unread: true,
    },
    {
      title: 'Apertura registrada · Juan Pérez',
      body: 'El conteo de apertura se firmó correctamente a las 08:02.',
      time: 'Ayer',
      action: 'none',
      unread: false,
    },
  ];

  // ---------------------------------------------------------------------------
  // Navegación principal
  // ---------------------------------------------------------------------------
  let currentTab = 'home';

  function setTab(name) {
    currentTab = name;
    $$('.screen').forEach((screen) => {
      screen.classList.toggle('active', screen.dataset.screen === name);
    });
    $$('[data-tab]').forEach((tab) => {
      const active = tab.dataset.tab === name;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const screen = $(`.screen[data-screen="${name}"]`);
    if (screen) screen.scrollTop = 0;
  }

  // ---------------------------------------------------------------------------
  // Overlays
  // ---------------------------------------------------------------------------
  const sheetOverlay = $('#sheet-overlay');
  const modalOverlay = $('#approve-modal');
  const infoOverlay = $('#info-modal');

  function setOverlay(overlay, open) {
    if (!overlay) return;
    overlay.classList.toggle('open', open);
    overlay.setAttribute('aria-hidden', open ? 'false' : 'true');
  }

  function openSheet(title, subtitle, html) {
    $('#sheet-title').textContent = title;
    $('#sheet-subtitle').textContent = subtitle || '';
    $('#sheet-body').innerHTML = html;
    setOverlay(sheetOverlay, true);
  }

  function closeSheet() {
    setOverlay(sheetOverlay, false);
    resetStockSelection();
  }

  function resetStockSelection() {
    $$('[data-stock-status]').forEach((btn) => btn.classList.remove('is-active'));
    $$('[data-stock-seg]').forEach((seg) => {
      seg.classList.remove('is-active', 'is-dim');
    });
    const number = $('#donut-number');
    const label = $('#donut-label');
    if (number) number.textContent = '20';
    if (label) label.textContent = 'bebidas';
  }

  function closeModal() {
    setOverlay(modalOverlay, false);
  }

  function closeInfo() {
    setOverlay(infoOverlay, false);
  }

  // ---------------------------------------------------------------------------
  // Semáforo de stock
  // ---------------------------------------------------------------------------
  function openStock(status) {
    const meta = stockMeta[status];
    if (!meta) return;
    const items = stockGroups[status];

    $$('[data-stock-status]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.stockStatus === status);
    });
    $$('[data-stock-seg]').forEach((seg) => {
      const active = seg.dataset.stockSeg === status;
      seg.classList.toggle('is-active', active);
      seg.classList.toggle('is-dim', !active);
    });

    const number = $('#donut-number');
    const label = $('#donut-label');
    if (number) number.textContent = String(items.length);
    if (label) label.textContent = meta.label.toLowerCase() + (items.length === 1 ? '' : 's');

    const rows = items
      .map((item) => {
        const action = item.suggestionId
          ? '<button class="btn btn-soft stock-buy" data-stock-buy="' +
            item.suggestionId +
            '">Pedir</button>'
          : '<span class="status-pill ' +
            meta.tone +
            '">' +
            item.days +
            ' días</span>';

        return (
          '<div class="stock-item">' +
          '<span class="mini-avatar" style="background:' +
          meta.soft +
          ';color:' +
          meta.color +
          '">' +
          item.emoji +
          '</span>' +
          '<div><strong>' +
          item.name +
          '</strong><span>' +
          item.units +
          ' unidades · ' +
          item.days +
          ' días de cobertura</span></div>' +
          action +
          '</div>'
        );
      })
      .join('');

    openSheet(meta.title, meta.subtitle, '<div class="stock-list">' + rows + '</div>');
  }

  $$('[data-stock-status]').forEach((btn) => {
    btn.addEventListener('click', () => openStock(btn.dataset.stockStatus));
  });

  $$('[data-stock-seg]').forEach((seg) => {
    seg.addEventListener('click', () => openStock(seg.dataset.stockSeg));
    seg.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openStock(seg.dataset.stockSeg);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Modal de pedido
  // ---------------------------------------------------------------------------
  let modalState = { id: null, cases: 0 };

  function paintApproveModal() {
    const product = products[modalState.id];
    if (!product) return;
    const cases = modalState.cases;
    const units = cases * product.unitsPerCase;
    const total = cases * product.costPerCase;

    $('#modal-product').textContent = product.name;
    $('#modal-summary').textContent = product.category + ' · ' + product.supplier;
    $('#modal-cases').textContent = String(cases);
    $('#modal-units').textContent = units + ' unidades';
    $('#modal-supplier').textContent = product.supplier;
    $('#modal-delivery').textContent = product.delivery;
    $('#modal-cost').textContent = money.format(total);

    const minus = $('[data-step="-1"]');
    const plus = $('[data-step="1"]');
    if (minus) minus.disabled = cases <= 1;
    if (plus) plus.disabled = cases >= 20;
  }

  function openApprove(id) {
    const product = products[id];
    if (!product) return;
    closeSheet();
    closeInfo();
    modalState = { id, cases: product.cases };
    paintApproveModal();
    setOverlay(modalOverlay, true);
  }

  $$('[data-approve]').forEach((btn) => {
    btn.addEventListener('click', () => openApprove(btn.dataset.approve));
  });

  $$('[data-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const step = Number(btn.dataset.step);
      const next = modalState.cases + step;
      if (next < 1 || next > 20) return;
      modalState.cases = next;
      paintApproveModal();
    });
  });

  function generateOrderNumber() {
    const number = 'P-2026-' + String(nextOrderNumber).padStart(4, '0');
    nextOrderNumber += 1;
    return number;
  }

  function approveCurrent() {
    const product = products[modalState.id];
    if (!product) return;

    const cases = modalState.cases;
    const units = cases * product.unitsPerCase;
    const number = generateOrderNumber();
    const order = {
      number,
      name: product.name,
      emoji: product.emoji,
      cases,
      units,
      supplier: product.supplier,
      delivery: 'Llega ' + product.delivery.toLowerCase(),
      date: 'Hoy',
      total: cases * product.costPerCase,
      status: 'En camino',
    };

    approved[product.id] = number;
    transitOrders.unshift(order);
    historyOrders.unshift(Object.assign({}, order, { status: 'Generado' }));

    markApprovedCard(product.id, number);
    closeModal();
    renderOrders();
    refreshOrderCounts();

    showToast('Pedido #' + number + ' generado. Se envió a ' + product.supplier + '.');
  }

  function markApprovedCard(id, number) {
    const card = $('[data-suggestion-card="' + id + '"]');
    if (!card) return;
    card.classList.add('is-approved');

    const actions = card.querySelector('.card-actions');
    if (actions) actions.hidden = true;

    const done = card.querySelector('.card-done');
    if (done) {
      done.hidden = false;
      const label = done.querySelector('.js-order-number');
      if (label) label.textContent = '#' + number;
    }

    const pill = card.querySelector('.status-pill');
    if (pill) {
      pill.className = 'status-pill green';
      pill.textContent = '✓ Pedido generado';
    }
  }

  const confirmButton = $('#modal-confirm');
  if (confirmButton) confirmButton.addEventListener('click', approveCurrent);

  // ---------------------------------------------------------------------------
  // Render de pedidos
  // ---------------------------------------------------------------------------
  function orderCard(order, pillTone, pillLabel, extra) {
    return (
      '<article class="order-card" data-order-number="' +
      order.number +
      '">' +
      '<div class="order-top"><strong>#' +
      order.number +
      '</strong><span class="status-pill ' +
      pillTone +
      '">' +
      pillLabel +
      '</span></div>' +
      '<h3>' +
      order.emoji +
      ' ' +
      order.name +
      '</h3>' +
      '<p>' +
      order.cases +
      ' cajas · ' +
      order.units +
      ' unidades · ' +
      order.supplier +
      '</p>' +
      '<p>' +
      (extra || '') +
      '</p>' +
      '<div class="order-total">' +
      money.format(order.total) +
      '</div>' +
      '</article>'
    );
  }

  function renderSuggestions() {
    const list = $('#suggestions-list');
    if (!list) return;
    const pending = Object.values(products).filter((product) => !approved[product.id]);

    if (pending.length === 0) {
      list.innerHTML =
        '<div class="empty-state"><span class="emoji">🎉</span>' +
        '<h3>Todo bajo control</h3>' +
        '<p>No hay pedidos sugeridos por ahora. Te avisaremos cuando una bebida necesite reposición.</p></div>';
      return;
    }

    list.innerHTML = pending
      .map((product) => {
        const total = product.cases * product.costPerCase;
        return (
          '<article class="order-card">' +
          '<div class="order-top"><strong>' +
          product.emoji +
          ' ' +
          product.name +
          '</strong><span class="status-pill red">▲ ' +
          product.statusLabel +
          '</span></div>' +
          '<p>Te quedan <strong>' +
          product.stock +
          ' unidades</strong>: ' +
          product.days +
          ' días.</p>' +
          '<p>' +
          product.rationale +
          '</p>' +
          '<div class="chips"><span class="chip">' +
          product.supplier +
          '</span><span class="chip">Llega en ' +
          product.leadTime +
          (product.leadTime === 1 ? ' día' : ' días') +
          '</span><span class="chip">' +
          money.format(total) +
          '</span></div>' +
          '<div class="card-actions"><button class="btn btn-primary" data-approve="' +
          product.id +
          '">Aprobar y generar pedido</button>' +
          '<button class="link-btn" data-approve="' +
          product.id +
          '">Ajustar</button></div>' +
          '</article>'
        );
      })
      .join('');

    // Los botones se crean después del montaje inicial.
    $$('[data-approve]', list).forEach((btn) => {
      btn.addEventListener('click', () => openApprove(btn.dataset.approve));
    });
  }

  function renderTransit() {
    const list = $('#transit-list');
    if (!list) return;
    if (transitOrders.length === 0) {
      list.innerHTML =
        '<div class="empty-state"><span class="emoji">🚚</span>' +
        '<h3>No hay pedidos en camino</h3>' +
        '<p>Cuando apruebes una sugerencia, verás aquí su seguimiento.</p></div>';
      return;
    }
    list.innerHTML = transitOrders
      .map((order) => orderCard(order, 'blue', 'En camino', order.delivery))
      .join('');
  }

  function renderHistory() {
    const list = $('#history-list');
    if (!list) return;
    list.innerHTML = historyOrders
      .map((order) =>
        orderCard(
          order,
          order.status === 'Generado' ? 'blue' : 'green',
          order.status === 'Generado' ? 'Generado' : '✓ Recibido',
          order.date || '',
        ),
      )
      .join('');
  }

  function renderOrders() {
    renderSuggestions();
    renderTransit();
    renderHistory();
    refreshOrderCounts();
  }

  function refreshOrderCounts() {
    const pending = Object.values(products).filter((product) => !approved[product.id]).length;
    $$('[data-order-count="suggestions"]').forEach((el) => {
      el.textContent = String(pending);
    });
    $$('[data-order-count="transit"]').forEach((el) => {
      el.textContent = String(transitOrders.length);
    });
  }

  function setOrdersTab(name) {
    $$('[data-orders-tab]').forEach((tab) => {
      tab.classList.toggle('is-active', tab.dataset.ordersTab === name);
    });
    $$('[data-orders-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.ordersPanel !== name;
    });
  }

  $$('[data-orders-tab]').forEach((tab) => {
    tab.addEventListener('click', () => setOrdersTab(tab.dataset.ordersTab));
  });

  // ---------------------------------------------------------------------------
  // Alertas
  // ---------------------------------------------------------------------------
  let currentFilter = 'all';

  function alertCards() {
    return $$('[data-alert-card]');
  }

  function refreshAlertCounts() {
    const cards = alertCards();
    const open = cards.filter((card) => card.dataset.open === 'true');
    const critical = open.filter((card) => card.dataset.severity === 'critical');

    $$('[data-open-count]').forEach((el) => {
      el.textContent = String(open.length);
    });
    $$('[data-critical-count]').forEach((el) => {
      el.textContent = String(critical.length);
    });
    $$('[data-alert-badge]').forEach((el) => {
      el.textContent = String(open.length);
      el.hidden = open.length === 0;
    });

    const bell = $('#bell-btn');
    if (bell) {
      bell.setAttribute(
        'aria-label',
        open.length === 0
          ? 'Notificaciones'
          : 'Notificaciones: ' + open.length + ' sin revisar',
      );
    }

    const homeAlert = $('.home-alert');
    if (homeAlert) {
      if (open.length === 0) {
        homeAlert.hidden = true;
      } else {
        homeAlert.hidden = false;
        const strong = homeAlert.querySelector('strong');
        const small = homeAlert.querySelector('small');
        const plural = critical.length === 1 ? '' : 's';
        if (strong) {
          strong.textContent = critical.length
            ? critical.length + ' alerta' + plural + ' crítica' + plural + ' sin revisar'
            : open.length + ' alerta' + (open.length === 1 ? '' : 's') + ' sin revisar';
        }
        if (small) {
          const first = critical[0] || open[0];
          const text = first ? first.querySelector('p') : null;
          small.textContent = text ? text.textContent.trim() : 'Revisa las alertas de tu almacén.';
        }
      }
    }
  }

  function applyFilter(filter) {
    currentFilter = filter;
    $$('[data-alert-filter]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.alertFilter === filter);
    });
    let visibleCount = 0;
    alertCards().forEach((card) => {
      const isOpen = card.dataset.open === 'true';
      const isCritical = card.dataset.severity === 'critical';
      let visible = true;
      if (filter === 'open') visible = isOpen;
      if (filter === 'critical') visible = isOpen && isCritical;
      card.hidden = !visible;
      if (visible) visibleCount += 1;
    });

    const list = $('#alert-list');
    if (list && !$('#alert-empty')) {
      const empty = document.createElement('div');
      empty.id = 'alert-empty';
      empty.className = 'empty-state';
      empty.innerHTML =
        '<span class="emoji">✅</span><h3>Sin alertas en este filtro</h3>' +
        '<p>Prueba con “Todas” para ver las alertas recientes.</p>';
      list.appendChild(empty);
    }
    const empty = $('#alert-empty');
    if (empty) empty.hidden = visibleCount > 0;
  }

  $$('[data-alert-filter]').forEach((btn) => {
    btn.addEventListener('click', () => applyFilter(btn.dataset.alertFilter));
  });

  function resolveAlert(card, notify) {
    if (!card || card.dataset.open === 'false') return;
    card.dataset.open = 'false';
    card.classList.add('is-resolved');

    const pill = card.querySelector('.status-pill');
    if (pill) {
      pill.className = 'status-pill green';
      pill.textContent = '✓ Revisada';
    }

    const actions = card.querySelector('.alert-actions');
    if (actions) actions.remove();

    if (!card.querySelector('.resolved-note')) {
      const note = document.createElement('div');
      note.className = 'resolved-note';
      note.textContent = '✓ Revisada por Marta · sin acción pendiente';
      card.appendChild(note);
    }

    refreshAlertCounts();
    applyFilter(currentFilter);
    if (notify) showToast('Alerta marcada como revisada.');
  }

  $$('[data-alert-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = btn.closest('[data-alert-card]');
      const action = btn.dataset.alertAction;
      if (!card) return;

      if (action === 'resolve') {
        resolveAlert(card, true);
        return;
      }

      if (action === 'recount') {
        const name = card.querySelector('p') ? card.querySelector('p').textContent : 'la bebida';
        btn.textContent = 'Reconteo pedido ✓';
        btn.disabled = true;
        showToast('Le pedimos un reconteo al equipo. Te avisaremos cuando lo envíen. (' + name.slice(0, 40) + '…)');
      }
    });
  });

  function focusFirstAlert() {
    applyFilter('all');
    const card =
      $('[data-alert-card][data-severity="critical"][data-open="true"]') ||
      $('[data-alert-card][data-open="true"]');
    if (!card) return;
    scrollWithinScreen(card);
    card.classList.add('flash');
    setTimeout(() => card.classList.remove('flash'), 1300);
  }

  /**
   * Desplaza solo el contenedor de la pantalla. Evita que scrollIntoView
   * mueva la página completa y recorte la barra de demostración.
   */
  function scrollWithinScreen(element) {
    const screen = element.closest('.screen');
    if (!screen) return;
    const cardRect = element.getBoundingClientRect();
    const screenRect = screen.getBoundingClientRect();
    const target = screen.scrollTop + (cardRect.top - screenRect.top) - 76;
    screen.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
  }

  function goAlerts() {
    closeSheet();
    closeModal();
    closeInfo();
    setTab('alerts');
    setTimeout(focusFirstAlert, 80);
  }

  // ---------------------------------------------------------------------------
  // Notificaciones
  // ---------------------------------------------------------------------------
  function openNotifications() {
    const items = notifications
      .map((notification) => {
        const dot = notification.unread
          ? ''
          : ' style="background:#cbd5e4"';
        return (
          '<button class="notif-item" data-notif="' +
          notification.action +
          '">' +
          '<span class="notif-dot"' +
          dot +
          '></span>' +
          '<div><strong>' +
          notification.title +
          '</strong><p>' +
          notification.body +
          '</p><time>' +
          notification.time +
          '</time></div>' +
          '</button>'
        );
      })
      .join('');

    openSheet(
      'Notificaciones',
      'Novedades de tu almacén',
      '<div class="notif-list">' + items + '</div>',
    );
  }

  const bellButton = $('#bell-btn');
  if (bellButton) bellButton.addEventListener('click', openNotifications);

  // ---------------------------------------------------------------------------
  // Push simulada
  // ---------------------------------------------------------------------------
  const pushBanner = $('#push-banner');
  let pushTimer = null;

  function hidePush() {
    if (!pushBanner) return;
    pushBanner.classList.remove('show');
    clearTimeout(pushTimer);
  }

  function showPush() {
    if (!pushBanner) return;
    const body = $('#push-body');
    if (body) {
      body.textContent =
        'Faltan 5 unidades de Cerveza Club entre el cierre de ayer y la apertura de hoy.';
    }
    pushBanner.classList.remove('show');
    void pushBanner.offsetWidth;
    pushBanner.classList.add('show');
    clearTimeout(pushTimer);
    pushTimer = setTimeout(hidePush, 9000);
  }

  if (pushBanner) {
    pushBanner.addEventListener('click', (event) => {
      if (event.target.closest('#push-close')) return;
      hidePush();
      goAlerts();
    });
    pushBanner.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        hidePush();
        goAlerts();
      }
    });
  }

  const pushClose = $('#push-close');
  if (pushClose) {
    pushClose.addEventListener('click', (event) => {
      event.stopPropagation();
      hidePush();
    });
  }

  $$('[data-demo-push]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setTab('home');
      setTimeout(showPush, 120);
    });
  });

  // ---------------------------------------------------------------------------
  // Instalación PWA
  // ---------------------------------------------------------------------------
  const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  let deferredInstallPrompt = null;

  function wasInstallDismissed() {
    try {
      return localStorage.getItem('alohawin_install_dismissed') === '1';
    } catch {
      return false;
    }
  }

  function dismissInstall() {
    try {
      localStorage.setItem('alohawin_install_dismissed', '1');
    } catch {
      // El navegador puede bloquear localStorage en modo privado.
    }
    hideInstallBanner();
  }

  function showInstallBanner() {
    if (isStandalone || wasInstallDismissed()) return;
    const banner = $('#install-banner');
    if (banner) banner.hidden = false;
  }

  function hideInstallBanner() {
    const banner = $('#install-banner');
    if (banner) banner.hidden = true;
  }

  function installGuideHtml() {
    const intro =
      '<div class="install-guide">' +
      '<img src="icons/icon-192.png" alt="" width="52" height="52" />' +
      '<div><strong>AlohaWin Inventario</strong><span>Panel del Jefe · PWA</span></div>' +
      '</div>';

    if (isIOS) {
      return (
        intro +
        '<p class="sheet-sub">En iPhone la instalación se hace desde Safari, sin App Store.</p>' +
        '<ol class="install-steps">' +
        '<li>Abre esta página en <strong>Safari</strong>.</li>' +
        '<li>Toca el botón <strong>Compartir</strong> <span class="install-share">↑</span> en la barra inferior.</li>' +
        '<li>Desliza y elige <strong>Añadir a pantalla de inicio</strong>.</li>' +
        '<li>Toca <strong>Añadir</strong>. El icono de AlohaWin aparecerá como una app.</li>' +
        '</ol>' +
        '<p class="install-note">Ábrela siempre desde el icono para que funcione como app. Si quieres recibir avisos, acepta el permiso de notificaciones cuando se active el canal de WhatsApp.</p>' +
        '<button class="btn btn-primary btn-block" style="margin-top:14px" data-close-sheet>Entendido</button>'
      );
    }

    return (
      intro +
      '<p class="sheet-sub">Puedes instalarla desde Chrome, Edge o Safari de escritorio.</p>' +
      '<ol class="install-steps">' +
      '<li>Abre esta página en un navegador compatible.</li>' +
      '<li>En <strong>Chrome o Edge</strong>, abre el menú <strong>⋮</strong> y elige <strong>Instalar aplicación</strong>.</li>' +
      '<li>En <strong>Safari de Mac</strong>, usa <strong>Compartir → Añadir al Dock</strong>.</li>' +
      '<li>Confirma la instalación. La app se abrirá en su propia ventana.</li>' +
      '</ol>' +
      '<p class="install-note">La instalación requiere HTTPS. En localhost funciona para pruebas; si abres el archivo directamente con file:// el navegador no ofrecerá instalarla.</p>' +
      '<button class="btn btn-primary btn-block" style="margin-top:14px" data-close-sheet>Entendido</button>'
    );
  }

  function openInstallGuide() {
    openSheet(
      isIOS ? 'Instalar en tu iPhone' : 'Instalar AlohaWin',
      isIOS ? 'Safari · Agregar a pantalla de inicio' : 'Como una app de escritorio',
      installGuideHtml(),
    );
    const closeBtn = $('#sheet-body [data-close-sheet]');
    if (closeBtn) closeBtn.addEventListener('click', closeSheet);
  }

  async function installNow() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      try {
        await deferredInstallPrompt.userChoice;
      } catch {
        // Si el usuario cancela, se mantiene el aviso disponible.
      }
      deferredInstallPrompt = null;
      hideInstallBanner();
      return;
    }
    openInstallGuide();
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (!isStandalone) showInstallBanner();
  });

  window.addEventListener('appinstalled', () => {
    hideInstallBanner();
    showToast('AlohaWin se instaló correctamente.');
  });

  const installOpen = $('#install-open');
  if (installOpen) installOpen.addEventListener('click', installNow);

  const installDismiss = $('#install-dismiss');
  if (installDismiss) installDismiss.addEventListener('click', dismissInstall);

  if (isStandalone) {
    hideInstallBanner();
  } else if (isIOS) {
    setTimeout(showInstallBanner, 2800);
  } else {
    setTimeout(showInstallBanner, 4500);
  }

  // ---------------------------------------------------------------------------
  // Modales informativos
  // ---------------------------------------------------------------------------
  const infoContent = {
    calculation: {
      title: 'Así calculamos las ventas',
      body:
        '<p>No registramos cada venta: usamos los conteos del equipo para estimar cuánto salió del almacén.</p>' +
        '<span class="formula">Ventas estimadas = apertura + entradas − cierre − mermas</span>' +
        '<p><strong>Ejemplo:</strong> abriste con 20, entraron 30, cerraste con 40 y registraste 2 mermas: 20 + 30 − 40 − 2 = <strong>8 bebidas vendidas</strong>.</p>' +
        '<p>Por eso verás la palabra <strong>estimadas</strong>. Si falta registrar una merma, la estimación puede quedar corta.</p>',
    },
    method: {
      title: '¿Qué significa cada dato?',
      body:
        '<p><strong>La más vendida:</strong> la bebida con más unidades estimadas hoy, comparada con el mismo día de la semana pasada.</p>' +
        '<p><strong>Sorpresa del día:</strong> una bebida que se movió mucho más que su promedio diario. Puede ser una promoción, un evento o un error de conteo.</p>' +
        '<p><strong>Días de cobertura:</strong> cuánto durará el stock con el ritmo de venta actual. Se calcula como stock ÷ venta promedio diaria.</p>' +
        '<p>Los colores son una guía: rojo pide acción hoy, amarillo esta semana y verde no requiere nada.</p>',
    },
    accuracy: {
      title: '¿Cómo se calcula la precisión?',
      body:
        '<p>Comparamos el cierre de un empleado con la apertura del día siguiente. Si coinciden, el conteo fue preciso.</p>' +
        '<span class="formula">Precisión = 100 × (1 − unidades con diferencia ÷ unidades esperadas)</span>' +
        '<p><strong>Ejemplo:</strong> esperábamos 40 unidades y aparecieron 35: la diferencia es 5, así que la precisión de ese conteo es 87.5%.</p>' +
        '<p><strong>Etiquetas:</strong> 95% o más es Excelente; 85–94.9% es Bueno; 70–84.9% requiere revisión; menos de 70% requiere acompañamiento.</p>' +
        '<p>Es una señal de proceso, no una sanción. Una diferencia puntual no define a una persona.</p>',
    },
  };

  function openInfo(kind) {
    const content = infoContent[kind] || infoContent.calculation;
    const title = $('#info-title');
    const body = $('#info-body');
    if (title) title.textContent = content.title;
    if (body) body.innerHTML = content.body;
    setOverlay(infoOverlay, true);
  }

  $$('[data-info]').forEach((btn) => {
    btn.addEventListener('click', () => openInfo(btn.dataset.info));
  });

  // ---------------------------------------------------------------------------
  // Cierre de overlays
  // ---------------------------------------------------------------------------
  $$('[data-close-sheet]').forEach((el) => el.addEventListener('click', closeSheet));
  $$('[data-close-modal]').forEach((el) => el.addEventListener('click', closeModal));
  $$('[data-close-info]').forEach((el) => el.addEventListener('click', closeInfo));

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (modalOverlay && modalOverlay.classList.contains('open')) {
      closeModal();
    } else if (infoOverlay && infoOverlay.classList.contains('open')) {
      closeInfo();
    } else if (sheetOverlay && sheetOverlay.classList.contains('open')) {
      closeSheet();
    } else if (pushBanner && pushBanner.classList.contains('show')) {
      hidePush();
    }
  });

  // ---------------------------------------------------------------------------
  // Delegación general
  // ---------------------------------------------------------------------------
  document.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-tab]');
    if (tab) {
      setTab(tab.dataset.tab);
      return;
    }

    const goAlertsBtn = event.target.closest('[data-go-alerts]');
    if (goAlertsBtn) {
      goAlerts();
      return;
    }

    const goOrders = event.target.closest('[data-go-orders]');
    if (goOrders) {
      closeSheet();
      closeModal();
      closeInfo();
      setTab('orders');
      const afterApproval = goOrders.closest('.card-done');
      if (afterApproval) {
        setOrdersTab('transit');
        const first = $('#transit-list .order-card');
        if (first) {
          scrollWithinScreen(first);
          first.classList.add('flash');
          setTimeout(() => first.classList.remove('flash'), 1300);
        }
      } else {
        setOrdersTab('suggestions');
      }
      return;
    }

    const stockBuy = event.target.closest('[data-stock-buy]');
    if (stockBuy) {
      const id = stockBuy.dataset.stockBuy;
      closeSheet();
      setTab('home');
      openApprove(id);
      return;
    }

    const notif = event.target.closest('[data-notif]');
    if (notif) {
      const action = notif.dataset.notif;
      closeSheet();
      if (action === 'alerts') {
        goAlerts();
      } else if (action === 'orders') {
        setTab('orders');
        setOrdersTab('transit');
      } else if (action === 'team') {
        setTab('team');
      } else {
        showToast('Notificación marcada como leída.');
      }
      return;
    }

    const toastBtn = event.target.closest('[data-toast]');
    if (toastBtn) {
      showToast(toastBtn.dataset.toast);
    }
  });

  // ---------------------------------------------------------------------------
  // Acordeón del equipo
  // ---------------------------------------------------------------------------
  $$('.employee-toggle').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const card = toggle.closest('.employee-card');
      const isOpen = card.classList.contains('open');
      $$('.employee-card').forEach((other) => {
        other.classList.remove('open');
        const otherToggle = other.querySelector('.employee-toggle');
        if (otherToggle) otherToggle.setAttribute('aria-expanded', 'false');
      });
      if (!isOpen) {
        card.classList.add('open');
        toggle.setAttribute('aria-expanded', 'true');
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Arranque
  // ---------------------------------------------------------------------------
  renderOrders();
  refreshAlertCounts();
  applyFilter('all');
  setTab('home');
  setOrdersTab('suggestions');
  window.scrollTo(0, 0);

  // Enlaces directos para notificaciones (WhatsApp/Web Push).
  const initialScreen = new URLSearchParams(window.location.search).get('screen');
  if (['home', 'alerts', 'team', 'orders'].includes(initialScreen)) {
    setTab(initialScreen);
  }
  if (initialScreen === 'alerts') {
    setTimeout(focusFirstAlert, 600);
  }

  // El service worker solo existe bajo HTTPS o localhost.
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Sin service worker la app sigue funcionando en línea.
      });
    });
  }

  // La notificación automática se puede cerrar antes de que aparezca.
  pushTimer = setTimeout(showPush, 1700);
})();
