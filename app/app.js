'use strict';

/* ============================================================================
 * AlohaWin · PWA de inventario
 * Cliente de la API real (/v1): conteos del empleado, reportes del gerente,
 * dashboard, inventario, alertas, equipo y envío directo por WhatsApp.
 * ========================================================================== */

const APP_VERSION = '1.2.0';

const STORAGE_KEYS = Object.freeze({
  session: 'alohawin.session.v1',
  device: 'alohawin.device.v1',
  api: 'alohawin.api.v1',
  installDismissed: 'alohawin.install.dismissed.v1',
});

const SEVERITY = {
  CRITICAL: { label: 'Crítica', tone: 'red', rank: 0 },
  HIGH: { label: 'Alta', tone: 'amber', rank: 1 },
  MEDIUM: { label: 'Media', tone: 'amber', rank: 2 },
  LOW: { label: 'Baja', tone: 'gray', rank: 3 },
};

const STOCK = {
  RED: { label: 'Rojo', tone: 'red' },
  YELLOW: { label: 'Amarillo', tone: 'amber' },
  GREEN: { label: 'Verde', tone: 'green' },
  NO_DATA: { label: 'Sin datos', tone: 'gray' },
};

const ALERT_STATUS = {
  OPEN: { label: 'Abierta', tone: 'red' },
  ACKNOWLEDGED: { label: 'En revisión', tone: 'amber' },
  RESOLVED: { label: 'Resuelta', tone: 'green' },
  DISMISSED: { label: 'Descartada', tone: 'gray' },
};

const DELIVERY_STATUS = {
  PENDING: { label: 'Pendiente', tone: 'amber' },
  SENDING: { label: 'Enviando', tone: 'blue' },
  SENT: { label: 'Enviado', tone: 'green' },
  DELIVERED: { label: 'Entregado', tone: 'green' },
  READ: { label: 'Leído', tone: 'green' },
  FAILED: { label: 'Falló', tone: 'red' },
  SKIPPED: { label: 'Omitido', tone: 'gray' },
};

const REPORT_TYPES = {
  OPENING: {
    label: 'Apertura',
    icon: '🌅',
    submit: 'Sellar apertura',
    desc: 'Cuenta el stock al iniciar el día.',
  },
  ENTRY: {
    label: 'Entrada',
    icon: '📦',
    submit: 'Sellar entrada',
    desc: 'Registra la mercancía que entra al local.',
  },
  CLOSING: {
    label: 'Cierre',
    icon: '🌙',
    submit: 'Sellar cierre',
    desc: 'Cuenta el stock al cerrar y registra la merma.',
  },
  SPECIAL_AUDIT: {
    label: 'Auditoría especial',
    icon: '🔎',
    submit: 'Sellar auditoría',
    desc: 'Conteo solicitado por el Jefe.',
  },
};

const REPORT_STATUS = {
  SEALED: { label: 'Sellado', tone: 'green' },
  DRAFT: { label: 'Borrador', tone: 'amber' },
  VOIDED: { label: 'Anulado', tone: 'gray' },
};

const numberFmt = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 });
const intFmt = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 });

/* ---------------------------------- DOM ---------------------------------- */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const els = {
  loginOverlay: $('#login-overlay'),
  loginForm: $('#login-form'),
  loginUsername: $('#login-username'),
  loginPassword: $('#login-password'),
  loginError: $('#login-error'),
  loginSubmit: $('#login-submit'),
  loginApi: $('#login-api'),
  loginInstall: $('#login-install'),
  togglePassword: $('#toggle-password'),
  tabbar: $('#tabbar'),
  avatarBtn: $('#avatar-btn'),
  homeGreeting: $('#home-greeting'),
  homeSub: $('#home-sub'),
  homeAlert: $('#home-alert'),
  homeAlertTitle: $('#home-alert-title'),
  homeAlertBody: $('#home-alert-body'),
  heroVariation: $('#hero-variation'),
  heroValue: $('#hero-value'),
  heroCopy: $('#hero-copy'),
  kpiAlerts: $('#kpi-alerts'),
  kpiAlertsNote: $('#kpi-alerts-note'),
  kpiProducts: $('#kpi-products'),
  kpiProductsNote: $('#kpi-products-note'),
  kpiStock: $('#kpi-stock'),
  kpiTeam: $('#kpi-team'),
  kpiTeamNote: $('#kpi-team-note'),
  stockBars: $('#stock-bars'),
  stockSub: $('#stock-sub'),
  progressList: $('#progress-list'),
  progressSub: $('#progress-sub'),
  topList: $('#top-list'),
  inventorySub: $('#inventory-sub'),
  productSearch: $('#product-search'),
  categoryChips: $('#category-chips'),
  productList: $('#product-list'),
  alertsSub: $('#alerts-sub'),
  alertFilters: $('#alert-filters'),
  alertList: $('#alert-list'),
  teamSub: $('#team-sub'),
  teamList: $('#team-list'),
  reportsSub: $('#reports-sub'),
  reportFilters: $('#report-filters'),
  reportList: $('#report-list'),
  reportsRefresh: $('#reports-refresh'),
  countSub: $('#count-sub'),
  countStatus: $('#count-status'),
  countActions: $('#count-actions'),
  countRefresh: $('#count-refresh'),
  countAvatarBtn: $('#count-avatar-btn'),
  historySub: $('#history-sub'),
  historyFilters: $('#history-filters'),
  historyList: $('#history-list'),
  historyRefresh: $('#history-refresh'),
  tabAlertBadge: $('#tab-alert-badge'),
  refreshBtn: $('#refresh-btn'),
  alertsRefresh: $('#alerts-refresh'),
  addProduct: $('#add-product'),
  addUser: $('#add-user'),
  sheetOverlay: $('#sheet-overlay'),
  sheetTitle: $('#sheet-title'),
  sheetSub: $('#sheet-sub'),
  sheetBody: $('#sheet-body'),
  sheetClose: $('#sheet-close'),
  modalOverlay: $('#modal-overlay'),
  modalTitle: $('#modal-title'),
  modalSub: $('#modal-sub'),
  modalBody: $('#modal-body'),
  modalActions: $('#modal-actions'),
  modalClose: $('#modal-close'),
  toast: $('#toast'),
  installBanner: $('#install-banner'),
  installOpen: $('#install-open'),
  installDismiss: $('#install-dismiss'),
};

/* --------------------------------- Estado -------------------------------- */

const state = {
  session: loadStoredSession(),
  screen: 'home',
  catalog: null,
  categories: [],
  suppliers: [],
  dashboard: null,
  todayReports: null,
  openAlerts: [],
  alerts: [],
  alertCounts: {},
  alertFilter: 'OPEN',
  users: [],
  scorecard: [],
  locations: [],
  reports: [],
  historyReports: [],
  reportStatus: null,
  activeReport: null,
  reportRange: 'today',
  historyRange: 'all',
  search: '',
  selectedCategory: 'ALL',
  loading: {
    home: false,
    inventory: false,
    alerts: false,
    team: false,
    reports: false,
    count: false,
    history: false,
  },
  installPrompt: null,
  installDismissed: false,
};

/* -------------------------------- Utilidades ------------------------------ */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function initials(name) {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'AW';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function fmtQty(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return numberFmt.format(Number(value));
}

function fmtInt(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return intFmt.format(Number(value));
}

function fmtSigned(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `${number > 0 ? '+' : ''}${fmtQty(number)}`;
}

function capitalize(text) {
  const value = String(text ?? '');
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function timeZone() {
  return (
    state.reportStatus?.location?.timezone ||
    state.catalog?.location?.timezone ||
    state.dashboard?.location?.timezone ||
    'America/Mexico_City'
  );
}

function newUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = (Math.random() * 16) | 0;
    const value = character === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function addDays(dateString, delta) {
  const value = new Date(`${dateString}T12:00:00Z`);
  if (Number.isNaN(value.getTime())) return dateString;
  value.setUTCDate(value.getUTCDate() + delta);
  return value.toISOString().slice(0, 10);
}

function rangeQuery(range, businessDate) {
  if (range === 'today') return { from: businessDate, to: businessDate };
  if (range === '7d') return { from: addDays(businessDate, -6), to: businessDate };
  return {};
}

function formatBusinessDate(dateString) {
  if (!dateString) return 'Hoy';
  const date = new Date(`${dateString}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dateString;
  return capitalize(
    new Intl.DateTimeFormat('es-MX', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: timeZone(),
    }).format(date),
  );
}

function formatDateTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timeZone(),
  }).format(date);
}

function formatTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timeZone(),
  }).format(date);
}

function relativeTime(isoString) {
  if (!isoString) return '';
  const then = new Date(isoString).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Date.now() - then;
  if (diff < 45_000) return 'ahora';
  if (diff < 3_600_000) return `hace ${Math.max(1, Math.floor(diff / 60_000))} min`;
  if (diff < 86_400_000) return `hace ${Math.floor(diff / 3_600_000)} h`;
  return formatDateTime(isoString);
}

function truncate(text, length = 120) {
  const value = String(text ?? '');
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

function toNumber(value, fallback) {
  if (value === '' || value === null || value === undefined) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function toInt(value, fallback) {
  const number = toNumber(value, fallback);
  return Number.isFinite(number) ? Math.round(number) : fallback;
}

function roleLabel(role) {
  return role === 'MANAGER' ? 'Jefe' : 'Empleado';
}

function statusPill(value, map) {
  const info = map[value] || { label: value || '—', tone: 'gray' };
  return `<span class="status-pill ${info.tone}">${escapeHtml(info.label)}</span>`;
}

function greeting(name) {
  const first = String(name ?? '').trim().split(/\s+/)[0] || 'de nuevo';
  let hour = new Date().getHours();
  try {
    hour = Number(
      new Intl.DateTimeFormat('es-MX', {
        hour: 'numeric',
        hour12: false,
        timeZone: timeZone(),
      }).format(new Date()),
    );
  } catch {
    /* usa la hora local */
  }
  const part = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';
  return `${part}, ${first}`;
}

/* ------------------------------ Sesión y API ------------------------------ */

class ApiError extends Error {
  constructor(message, code, status, details) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function friendlyError(error) {
  if (error instanceof ApiError) {
    if (error.code === 'VALIDATION_ERROR') {
      if (Array.isArray(error.details) && error.details[0]?.message) return error.details[0].message;
      if (error.details && typeof error.details === 'object' && error.details.message) {
        return error.details.message;
      }
    }
    return error.message;
  }
  return error?.message || 'Ocurrió un error inesperado.';
}

function normalizeBase(value) {
  let base = String(value ?? '')
    .trim()
    .replace(/\/+$/, '');
  if (!base) return '';
  if (!/\/v1$/i.test(base)) base += '/v1';
  return base;
}

function resolveApiBase() {
  try {
    const fromQuery = new URLSearchParams(window.location.search).get('api');
    if (fromQuery) {
      const normalized = normalizeBase(fromQuery);
      localStorage.setItem(STORAGE_KEYS.api, normalized);
      return normalized;
    }
    const saved = localStorage.getItem(STORAGE_KEYS.api);
    if (saved) return normalizeBase(saved);
  } catch {
    /* almacenamiento no disponible */
  }

  const meta = document.querySelector('meta[name="alohawin-api"]')?.content?.trim();
  if (meta) return normalizeBase(meta);

  if (window.location.protocol === 'file:') return 'http://127.0.0.1:8080/v1';
  if (window.location.port === '8080') return `${window.location.origin}/v1`;
  if (['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname)) {
    return 'http://127.0.0.1:8080/v1';
  }
  return `${window.location.origin}/v1`;
}

let API_BASE = resolveApiBase();
let refreshInFlight = null;
let sessionExpiredNotified = false;

function getDeviceId() {
  try {
    let deviceId = localStorage.getItem(STORAGE_KEYS.device);
    if (!deviceId) {
      const random =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      deviceId = `web-${random}`;
      localStorage.setItem(STORAGE_KEYS.device, deviceId);
    }
    return deviceId;
  } catch {
    return 'web-sin-almacenamiento';
  }
}

function loadStoredSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.session);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.accessToken || !parsed?.refreshToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

function persistSession() {
  try {
    if (state.session) localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(state.session));
    else localStorage.removeItem(STORAGE_KEYS.session);
  } catch {
    /* modo privado sin almacenamiento */
  }
}

function setSession(payload) {
  state.session = {
    accessToken: payload.accessToken,
    refreshToken: payload.refreshToken,
    expiresAt: Date.now() + (payload.expiresIn || 900) * 1000,
    user: payload.user || state.session?.user || null,
  };
  persistSession();
}

function updateSessionUser(user) {
  if (!state.session || !user) return;
  state.session.user = user;
  persistSession();
}

function clearStoredSession() {
  state.session = null;
  state.dashboard = null;
  state.catalog = null;
  state.reportStatus = null;
  state.reports = [];
  state.historyReports = [];
  state.activeReport = null;
  state.loading = {
    home: false,
    inventory: false,
    alerts: false,
    team: false,
    reports: false,
    count: false,
    history: false,
  };
  try {
    localStorage.removeItem(STORAGE_KEYS.session);
  } catch {
    /* sin almacenamiento */
  }
}

async function refreshSession() {
  if (!state.session?.refreshToken) return false;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refreshToken: state.session.refreshToken,
          deviceId: getDeviceId(),
          userAgent: navigator.userAgent,
        }),
      });
      if (!response.ok) return false;
      const data = await response.json();
      if (!data?.accessToken || !data?.refreshToken) return false;
      setSession(data);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function request(path, options = {}) {
  return requestOnce(path, options, true);
}

async function requestOnce(path, options, allowRefresh) {
  const headers = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth !== false && state.session?.accessToken) {
    headers.Authorization = `Bearer ${state.session.accessToken}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(
      'No se pudo conectar con el servidor. Revisa tu red e inténtalo de nuevo.',
      'NETWORK_ERROR',
      0,
    );
  }

  if (response.status === 401 && allowRefresh && options.auth !== false && state.session?.refreshToken) {
    const refreshed = await refreshSession();
    if (refreshed) return requestOnce(path, options, false);
    handleSessionExpired();
    throw new ApiError('Tu sesión expiró. Vuelve a iniciar sesión.', 'SESSION_EXPIRED', 401);
  }

  if (response.status === 204) return null;

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const info = data?.error || {};
    if (response.status === 401 && options.auth !== false) handleSessionExpired();
    throw new ApiError(
      info.message || `No se pudo completar la solicitud (${response.status}).`,
      info.code,
      response.status,
      info.details,
    );
  }

  return data;
}

function handleSessionExpired() {
  clearStoredSession();
  closeSheet();
  closeModal();
  showLogin();
  if (!sessionExpiredNotified) {
    sessionExpiredNotified = true;
    toast('Tu sesión expiró. Vuelve a entrar.');
    window.setTimeout(() => {
      sessionExpiredNotified = false;
    }, 2500);
  }
}

/* ------------------------------- UI comunes ------------------------------- */

let toastTimer = null;

function toast(message) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.toast.classList.remove('show'), 3400);
}

function renderLoading(container, text) {
  if (!container) return;
  container.innerHTML = `<div class="empty-state"><span class="emoji">⏳</span><h3>Cargando…</h3><p>${escapeHtml(text)}</p></div>`;
}

function renderError(container, error, retryScreen) {
  if (!container) return;
  container.innerHTML = `
    <div class="empty-state">
      <span class="emoji">⚠️</span>
      <h3>No pudimos cargar</h3>
      <p>${escapeHtml(friendlyError(error))}</p>
      <button class="btn btn-soft" type="button" data-retry="${escapeHtml(retryScreen)}">Reintentar</button>
    </div>`;
}

function openSheet(title, subtitle, body) {
  els.sheetTitle.textContent = title;
  els.sheetSub.textContent = subtitle || '';
  els.sheetSub.hidden = !subtitle;
  els.sheetBody.innerHTML = body;
  els.sheetOverlay.hidden = false;
  $('.sheet', els.sheetOverlay).scrollTop = 0;
  return els.sheetBody;
}

function closeSheet() {
  if (!els.sheetOverlay) return;
  els.sheetOverlay.hidden = true;
  els.sheetBody.innerHTML = '';
}

function openModal({ title, subtitle = '', body = '', actions = [], onClose = null }) {
  els.modalTitle.textContent = title;
  els.modalSub.textContent = subtitle;
  els.modalSub.hidden = !subtitle;
  els.modalBody.innerHTML = body;
  els.modalActions.innerHTML = '';

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    els.modalOverlay.hidden = true;
    els.modalBody.innerHTML = '';
    els.modalActions.innerHTML = '';
    if (typeof onClose === 'function') onClose();
  };

  actions.forEach((action) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `btn ${action.variant || 'btn-ghost'}`;
    button.textContent = action.label;
    button.addEventListener('click', async () => {
      if (typeof action.onClick !== 'function') {
        close();
        return;
      }
      button.disabled = true;
      try {
        await action.onClick(close);
      } catch (error) {
        toast(friendlyError(error));
      } finally {
        button.disabled = false;
      }
    });
    els.modalActions.appendChild(button);
  });

  els.modalOverlay.hidden = false;
  return { close, body: els.modalBody };
}

function closeModal() {
  if (!els.modalOverlay) return;
  els.modalOverlay.hidden = true;
  els.modalBody.innerHTML = '';
  els.modalActions.innerHTML = '';
}

function openInfoModal({ title, subtitle, html, confirmLabel = 'Entendido' }) {
  openModal({
    title,
    subtitle,
    body: `<div class="info-content">${html}</div>`,
    actions: [{ label: confirmLabel, variant: 'btn-primary' }],
  });
}

function confirmAction({ title, subtitle = '', body = '', confirmLabel = 'Confirmar', confirmVariant = 'btn-primary', onConfirm }) {
  openModal({
    title,
    subtitle,
    body,
    actions: [
      { label: 'Cancelar', variant: 'btn-ghost', onClick: (close) => close() },
      {
        label: confirmLabel,
        variant: confirmVariant,
        onClick: async (close) => {
          await onConfirm();
          close();
        },
      },
    ],
  });
}

function askNote({ title, subtitle = '', placeholder = '', confirmLabel = 'Guardar', minLength = 3 }) {
  return new Promise((resolve) => {
    let result = null;
    openModal({
      title,
      subtitle,
      body: `
        <label class="field">
          <span>Nota</span>
          <textarea class="input" id="note-input" rows="3" maxlength="500" placeholder="${escapeHtml(placeholder)}"></textarea>
        </label>
        <p class="form-error" id="note-error" hidden></p>`,
      actions: [
        { label: 'Cancelar', variant: 'btn-ghost', onClick: (close) => close() },
        {
          label: confirmLabel,
          variant: 'btn-primary',
          onClick: (close) => {
            const input = $('#note-input');
            const value = (input?.value || '').trim();
            if (value.length < minLength) {
              const error = $('#note-error');
              if (error) {
                error.textContent = `Escribe al menos ${minLength} caracteres.`;
                error.hidden = false;
              }
              input?.focus();
              return;
            }
            result = value;
            close();
          },
        },
      ],
      onClose: () => resolve(result),
    });
  });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', 'readonly');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/* --------------------------- Arranque y sesión ---------------------------- */

function updateLoginApi() {
  if (!els.loginApi) return;
  try {
    const url = new URL(API_BASE);
    els.loginApi.textContent = url.host;
    els.loginApi.title = API_BASE;
  } catch {
    els.loginApi.textContent = API_BASE;
  }
}

function showLogin() {
  closeSheet();
  closeModal();
  els.loginOverlay.hidden = false;
  els.tabbar.hidden = true;
  els.productSearch.value = '';
  state.search = '';
  state.selectedCategory = 'ALL';
  els.loginError.hidden = true;
  els.loginSubmit.disabled = false;
  els.loginSubmit.textContent = 'Entrar';
  window.setTimeout(() => els.loginUsername?.focus(), 150);
}

function allowedScreens(role) {
  if (role === 'MANAGER') return ['home', 'inventory', 'reports', 'alerts', 'team'];
  return ['count', 'history'];
}

function configureRoleTabs(role) {
  $$('.tab', els.tabbar).forEach((tab) => {
    tab.hidden = tab.dataset.role !== role;
    tab.classList.remove('active');
    tab.removeAttribute('aria-current');
  });
}

function enterApp(user) {
  if (!user) return;
  updateSessionUser(user);
  els.loginOverlay.hidden = true;
  els.tabbar.hidden = false;
  configureRoleTabs(user.role);
  els.avatarBtn.textContent = initials(user.fullName);
  if (els.countAvatarBtn) els.countAvatarBtn.textContent = initials(user.fullName);
  els.homeGreeting.textContent = greeting(user.fullName);
  maybeShowInstallBanner();
}

async function login(username, password) {
  els.loginSubmit.disabled = true;
  els.loginSubmit.textContent = 'Entrando…';
  els.loginError.hidden = true;
  try {
    const data = await request('/auth/login', {
      method: 'POST',
      auth: false,
      body: {
        username,
        password,
        deviceId: getDeviceId(),
        userAgent: navigator.userAgent,
      },
    });
    setSession(data);
    enterApp(data.user);
    if (data.user?.mustChangePassword) {
      toast('Debes cambiar tu contraseña temporal.');
      window.setTimeout(() => openAccountSheet(true), 350);
    }
    await go(initialScreen(), { skipLoad: false });
  } catch (error) {
    els.loginError.textContent = friendlyError(error);
    els.loginError.hidden = false;
  } finally {
    els.loginSubmit.disabled = false;
    els.loginSubmit.textContent = 'Entrar';
  }
}

async function logout() {
  const refreshToken = state.session?.refreshToken;
  try {
    if (refreshToken) {
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    }
  } catch {
    /* el logout local es suficiente */
  }
  clearStoredSession();
  closeSheet();
  closeModal();
  showLogin();
  toast('Sesión cerrada.');
}

function initialScreen() {
  const role = state.session?.user?.role;
  const allowed = allowedScreens(role);
  const fromQuery = new URLSearchParams(window.location.search).get('screen');
  if (fromQuery && allowed.includes(fromQuery)) return fromQuery;
  return role === 'MANAGER' ? 'home' : 'count';
}

/* ------------------------------- Navegación ------------------------------- */

function go(screen, { skipLoad = false } = {}) {
  const role = state.session?.user?.role;
  const allowed = allowedScreens(role);
  const fallback = role === 'MANAGER' ? 'home' : 'count';
  const target = allowed.includes(screen) ? screen : fallback;
  state.screen = target;

  $$('.screen').forEach((section) => {
    section.classList.toggle('active', section.dataset.screen === target);
  });

  $$('.tab').forEach((tab) => {
    const active = tab.dataset.tab === target;
    tab.classList.toggle('active', active);
    if (active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });

  const section = $(`.screen[data-screen="${target}"]`);
  if (section) section.scrollTop = 0;

  if (!skipLoad) loadScreen(target);
}

function loadScreen(screen) {
  if (screen === 'home') return loadHome();
  if (screen === 'inventory') return loadInventory();
  if (screen === 'alerts') return loadAlerts();
  if (screen === 'team') return loadTeam();
  if (screen === 'reports') return loadReports();
  if (screen === 'count') return loadCountStatus();
  if (screen === 'history') return loadHistory();
  return Promise.resolve();
}

/* --------------------------------- Inicio --------------------------------- */

function updateAlertBadge() {
  const open = Number(state.alertCounts?.OPEN || 0);
  if (!els.tabAlertBadge) return;
  els.tabAlertBadge.hidden = open === 0;
  els.tabAlertBadge.textContent = open > 99 ? '99+' : String(open);
}

async function loadHome() {
  if (state.loading.home) return;
  state.loading.home = true;
  try {
    const [dashboard, catalog, users, openAlerts, today] = await Promise.all([
      request('/dashboard'),
      request('/catalog?includeInactive=true'),
      request('/users?active=true'),
      request('/alerts?status=OPEN&limit=50'),
      request('/reports/today'),
    ]);

    state.dashboard = dashboard;
    state.catalog = catalog;
    state.categories = catalog.categories || [];
    state.suppliers = catalog.suppliers || [];
    state.users = users.users || [];
    state.openAlerts = openAlerts.alerts || [];
    state.alertCounts = openAlerts.counts || {};
    state.todayReports = today;

    renderHome();
    updateAlertBadge();
  } catch (error) {
    if (error?.status === 401) return;
    if (state.dashboard) {
      toast(friendlyError(error));
    } else {
      els.homeSub.textContent = 'No pudimos cargar el panel.';
      els.stockBars.innerHTML = `<div class="empty-state"><span class="emoji">⚠️</span><h3>Sin conexión con la API</h3><p>${escapeHtml(friendlyError(error))}</p><button class="btn btn-soft" type="button" data-retry="home">Reintentar</button></div>`;
    }
  } finally {
    state.loading.home = false;
  }
}

function renderHome() {
  const dashboard = state.dashboard;
  if (!dashboard) return;

  const user = state.session?.user;
  const location = dashboard.location || {};
  const stockCounts = dashboard.stock?.counts || {};
  const reports = dashboard.reports || {};
  const activeBeverages = (state.catalog?.beverages || []).filter((item) => item.isActive);
  const openAlerts = state.openAlerts || [];
  const criticalAlerts = openAlerts.filter((alert) => alert.severity === 'CRITICAL');
  const openCount = Number(state.alertCounts?.OPEN ?? dashboard.alerts?.open ?? 0);
  const team = state.users || [];

  els.homeGreeting.textContent = greeting(user?.fullName);
  els.homeSub.textContent = `${location.name || 'Sucursal'} · ${formatBusinessDate(dashboard.businessDate)}`;
  els.avatarBtn.textContent = initials(user?.fullName);

  const units = Number(dashboard.sales?.estimatedUnits || 0);
  els.heroValue.innerHTML = `${fmtInt(units)} <small>bebidas vendidas</small>`;

  const variation = dashboard.sales?.variationPct;
  if (variation === null || variation === undefined) {
    els.heroVariation.textContent = 'Sin comparación';
    els.heroVariation.classList.remove('is-down');
  } else {
    const arrow = variation > 0 ? '↑' : variation < 0 ? '↓' : '=';
    els.heroVariation.textContent = `${arrow} ${fmtQty(Math.abs(variation))}% vs semana pasada`;
    els.heroVariation.classList.toggle('is-down', variation < 0);
  }

  if (units > 0) {
    const top = dashboard.sales?.topBeverages?.[0];
    els.heroCopy.innerHTML = top
      ? `La más vendida hoy es <strong>${escapeHtml(top.name)}</strong> con ${fmtQty(top.estimatedSold)} unidades estimadas.`
      : `Hoy llevas <strong>${fmtInt(units)}</strong> bebidas vendidas estimadas.`;
  } else {
    els.heroCopy.textContent = 'Aún no hay conteos de apertura y cierre para hoy.';
  }

  els.kpiAlerts.textContent = fmtInt(openCount);
  els.kpiAlertsNote.textContent = criticalAlerts.length
    ? `${criticalAlerts.length} crítica${criticalAlerts.length === 1 ? '' : 's'}`
    : openCount
      ? 'Requieren revisión'
      : 'Sin pendientes';
  els.kpiProducts.textContent = fmtInt(activeBeverages.length);
  els.kpiProductsNote.textContent = `${fmtInt((state.categories || []).length)} categorías`;
  els.kpiStock.textContent = fmtInt(stockCounts.red || 0);
  els.kpiTeam.textContent = fmtInt(team.length);
  els.kpiTeamNote.textContent = `${team.filter((member) => member.role === 'MANAGER').length} jefes`;

  renderStockBars(stockCounts);
  renderProgress(reports, state.todayReports);
  renderTopBeverages(dashboard.sales?.topBeverages || []);

  if (openAlerts.length) {
    const top = [...openAlerts].sort(
      (a, b) => (SEVERITY[a.severity]?.rank ?? 9) - (SEVERITY[b.severity]?.rank ?? 9),
    )[0];
    els.homeAlert.hidden = false;
    els.homeAlertTitle.textContent = `${SEVERITY[top.severity]?.label || 'Alerta'}: ${top.beverageName}`;
    els.homeAlertBody.textContent = truncate(top.message, 96);
  } else {
    els.homeAlert.hidden = true;
  }
}

function renderStockBars(counts) {
  const total = Number(counts.red || 0) + Number(counts.yellow || 0) + Number(counts.green || 0) + Number(counts.noData || 0);
  els.stockSub.textContent = total
    ? `${fmtInt(total)} productos en el semáforo`
    : 'Semáforo de tus productos';

  if (!total) {
    els.stockBars.innerHTML = `<div class="empty-state"><span class="emoji">📦</span><h3>Sin datos de stock</h3><p>El semáforo aparece cuando registres conteos.</p></div>`;
    return;
  }

  const segments = [
    { key: 'red', label: 'Rojos', value: Number(counts.red || 0) },
    { key: 'amber', label: 'Amarillos', value: Number(counts.yellow || 0) },
    { key: 'green', label: 'Verdes', value: Number(counts.green || 0) },
    { key: 'gray', label: 'Sin datos', value: Number(counts.noData || 0) },
  ];

  els.stockBars.innerHTML = `
    <div class="stock-bar" role="img" aria-label="${escapeHtml(
      segments.map((segment) => `${segment.label}: ${segment.value}`).join(', '),
    )}">
      ${segments
        .filter((segment) => segment.value > 0)
        .map(
          (segment) =>
            `<span class="stock-seg ${segment.key}" style="flex:${Math.max(segment.value, 0.4)}"></span>`,
        )
        .join('')}
    </div>
    <div class="stock-counts">
      ${segments
        .map(
          (segment) => `
        <div class="stock-count">
          <strong>${fmtInt(segment.value)}</strong>
          <span>${segment.label}</span>
        </div>`,
        )
        .join('')}
    </div>`;
}

function renderProgress(reports, today) {
  const entriesCount = Number(reports.entriesSealed || 0);
  const rows = [
    {
      label: 'Apertura',
      done: Boolean(reports.openingSealed),
      detail: today?.opening?.sealedAt ? `Sellada ${formatTime(today.opening.sealedAt)}` : 'Pendiente',
    },
    {
      label: 'Entradas',
      done: entriesCount > 0,
      detail: entriesCount ? `${entriesCount} registro${entriesCount === 1 ? '' : 's'}` : 'Sin registros',
    },
    {
      label: 'Cierre',
      done: Boolean(reports.closingSealed),
      detail: today?.closing?.sealedAt ? `Sellado ${formatTime(today.closing.sealedAt)}` : 'Pendiente',
    },
  ];

  const done = rows.filter((row) => row.done).length;
  els.progressSub.textContent = `${done} de 3 pasos completados · ${formatBusinessDate(today?.businessDate)}`;

  els.progressList.innerHTML = `
    <div class="progress-line"><span style="width:${(done / 3) * 100}%"></span></div>
    ${rows
      .map(
        (row) => `
      <div class="progress-row ${row.done ? 'is-done' : ''}">
        <span class="progress-check">${row.done ? '✓' : '·'}</span>
        <div class="progress-copy">
          <strong>${row.label}</strong>
          <span>${escapeHtml(row.detail)}</span>
        </div>
        <span class="status-pill ${row.done ? 'green' : 'gray'}">${row.done ? 'Listo' : 'Pendiente'}</span>
      </div>`,
      )
      .join('')}`;
}

function renderTopBeverages(beverages) {
  if (!beverages.length) {
    els.topList.innerHTML = `<div class="empty-state"><span class="emoji">🥤</span><h3>Aún no hay ventas estimadas</h3><p>Se calculan con la apertura y el cierre del día.</p></div>`;
    return;
  }

  els.topList.innerHTML = beverages
    .map(
      (beverage, index) => `
      <div class="top-row">
        <span class="top-index">${index + 1}</span>
        <div class="top-main">
          <strong>${escapeHtml(beverage.name)}</strong>
          <span>${beverage.opening === null ? 'Sin apertura' : `Apertura ${fmtQty(beverage.opening)}`} · ${beverage.closing === null ? 'sin cierre' : `Cierre ${fmtQty(beverage.closing)}`}</span>
        </div>
        <span class="top-qty">${beverage.estimatedSold === null ? '—' : fmtQty(beverage.estimatedSold)}</span>
      </div>`,
    )
    .join('');
}

/* -------------------------------- Inventario ------------------------------- */

async function loadInventory(force = false) {
  if (state.loading.inventory) return;

  if (!state.catalog || force) {
    state.loading.inventory = true;
    if (!state.catalog) renderLoading(els.productList, 'Leyendo el catálogo de productos…');
    try {
      const catalog = await request('/catalog?includeInactive=true');
      state.catalog = catalog;
      state.categories = catalog.categories || [];
      state.suppliers = catalog.suppliers || [];
      renderInventory();
    } catch (error) {
      if (error?.status !== 401) renderError(els.productList, error, 'inventory');
    } finally {
      state.loading.inventory = false;
    }
    return;
  }

  renderInventory();
}

function visibleBeverages() {
  const query = state.search.trim().toLowerCase();
  return (state.catalog?.beverages || []).filter((beverage) => {
    if (state.selectedCategory !== 'ALL' && beverage.categoryId !== state.selectedCategory) return false;
    if (!query) return true;
    const haystack = `${beverage.name} ${beverage.sku} ${beverage.categoryName || ''}`.toLowerCase();
    return haystack.includes(query);
  });
}

function renderInventory() {
  const all = state.catalog?.beverages || [];
  const active = all.filter((beverage) => beverage.isActive).length;
  els.inventorySub.textContent = `${fmtInt(all.length)} productos · ${fmtInt(active)} activos`;

  const categories = state.categories || [];
  const chips = [
    `<button class="chip ${state.selectedCategory === 'ALL' ? 'is-active' : ''}" type="button" data-category-id="ALL">Todas <strong>${all.length}</strong></button>`,
    ...categories.map((category) => {
      const count = all.filter((beverage) => beverage.categoryId === category.id).length;
      return `<button class="chip ${state.selectedCategory === category.id ? 'is-active' : ''}" type="button" data-category-id="${escapeHtml(category.id)}">${escapeHtml(category.name)} <strong>${count}</strong></button>`;
    }),
  ];
  els.categoryChips.innerHTML = chips.join('');

  const beverages = visibleBeverages();
  if (!beverages.length) {
    els.productList.innerHTML = `<div class="empty-state"><span class="emoji">🔎</span><h3>Sin productos</h3><p>${all.length ? 'No hay coincidencias con tu búsqueda.' : 'Toca el botón + para agregar tu primer producto.'}</p></div>`;
    return;
  }

  els.productList.innerHTML = beverages
    .map((beverage) => {
      const stock = STOCK[beverage.stockStatus] || STOCK.NO_DATA;
      const stockText =
        beverage.stockQty === null || beverage.stockQty === undefined
          ? 'Sin conteo'
          : `${fmtQty(beverage.stockQty)} ${escapeHtml(beverage.unitLabel || '')}`.trim();
      const coverText =
        beverage.daysOfCover === null || beverage.daysOfCover === undefined
          ? 'Sin ventas 14 días'
          : `${fmtQty(beverage.daysOfCover)} días de cobertura`;
      return `
        <button class="product-row ${beverage.isActive ? '' : 'is-inactive'}" type="button" data-product-id="${escapeHtml(beverage.id)}">
          <span class="product-emoji">${beverage.categoryIcon || '🥤'}</span>
          <span class="product-main">
            <span class="product-name">${escapeHtml(beverage.name)}</span>
            <span class="product-meta">${escapeHtml(beverage.sku)} · ${escapeHtml(beverage.categoryName || 'Sin categoría')}</span>
            <span class="product-stats">${stockText} · ${escapeHtml(coverText)}</span>
          </span>
          <span class="product-right">
            ${beverage.isActive ? `<span class="status-pill ${stock.tone}">${escapeHtml(stock.label)}</span>` : '<span class="status-pill gray">Inactivo</span>'}
          </span>
        </button>`;
    })
    .join('');
}

function selectOptions(items, selectedId, emptyLabel) {
  const options = [`<option value="">${escapeHtml(emptyLabel)}</option>`];
  items.forEach((item) => {
    options.push(
      `<option value="${escapeHtml(item.id)}" ${item.id === selectedId ? 'selected' : ''}>${escapeHtml(item.name)}</option>`,
    );
  });
  return options.join('');
}

function productFormHtml(product) {
  const item = product || {};
  const isEdit = Boolean(product);
  return `
    <form class="form" id="product-form" novalidate>
      <div class="form-grid">
        <label class="field field-full">
          <span>Nombre del producto *</span>
          <input class="input" name="name" value="${escapeHtml(item.name || '')}" maxlength="160" required placeholder="Coca-Cola 600 ml" autocomplete="off" />
        </label>
        <label class="field">
          <span>SKU *</span>
          <input class="input" name="sku" value="${escapeHtml(item.sku || '')}" maxlength="40" required placeholder="COCA-600" autocapitalize="characters" autocomplete="off" />
        </label>
        <label class="field">
          <span>Unidad</span>
          <input class="input" name="unitLabel" value="${escapeHtml(item.unitLabel || 'botella')}" maxlength="40" placeholder="botella" />
        </label>
        <label class="field">
          <span>Categoría</span>
          <select class="input" name="categoryId">${selectOptions(state.categories || [], item.categoryId, 'Sin categoría')}</select>
        </label>
        <label class="field">
          <span>Proveedor</span>
          <select class="input" name="supplierId">${selectOptions(state.suppliers || [], item.supplierId, 'Sin proveedor')}</select>
        </label>
        <label class="field">
          <span>Unidades por caja</span>
          <input class="input" name="unitsPerCase" type="number" inputmode="numeric" min="1" step="1" value="${escapeHtml(item.unitsPerCase ?? 1)}" />
        </label>
        <label class="field">
          <span>Stock crítico</span>
          <input class="input" name="criticalStock" type="number" inputmode="decimal" min="0" step="any" value="${escapeHtml(item.criticalStock ?? 0)}" />
        </label>
        <label class="field">
          <span>Cobertura objetivo (días)</span>
          <input class="input" name="targetCoverDays" type="number" inputmode="numeric" min="1" max="60" step="1" value="${escapeHtml(item.targetCoverDays ?? 7)}" />
        </label>
        <label class="field">
          <span>Rojo hasta (días)</span>
          <input class="input" name="redMaxCoverDays" type="number" inputmode="numeric" min="0" max="60" step="1" value="${escapeHtml(item.redMaxCoverDays ?? 3)}" />
        </label>
        <label class="field">
          <span>Amarillo hasta (días)</span>
          <input class="input" name="yellowMaxCoverDays" type="number" inputmode="numeric" min="0" max="60" step="1" value="${escapeHtml(item.yellowMaxCoverDays ?? 7)}" />
        </label>
        <label class="field">
          <span>Tolerancia de conteo</span>
          <input class="input" name="countTolerance" type="number" inputmode="decimal" min="0" step="any" value="${escapeHtml(item.countTolerance ?? 0)}" />
        </label>
        <label class="field">
          <span>Costo por unidad</span>
          <input class="input" name="costPerUnit" type="number" inputmode="decimal" min="0" step="any" value="${item.costPerUnit === null || item.costPerUnit === undefined ? '' : escapeHtml(item.costPerUnit)}" placeholder="Opcional" />
        </label>
        <label class="field field-full">
          <span>URL de imagen (opcional)</span>
          <input class="input" name="imageUrl" type="url" value="${escapeHtml(item.imageUrl || '')}" placeholder="https://…" autocomplete="off" />
        </label>
      </div>
      <label class="check-row">
        <input type="checkbox" name="isActive" ${item.isActive === false ? '' : 'checked'} />
        <span>Producto activo</span>
      </label>
      <p class="form-hint">El stock aparece cuando se registren conteos. Los umbrales rojo y amarillo se miden en días de cobertura.</p>
      <p class="form-error" hidden></p>
      <div class="sheet-footer">
        <button class="btn btn-primary btn-block" type="submit">${isEdit ? 'Guardar cambios' : 'Agregar producto'}</button>
        ${
          isEdit
            ? `<button class="btn btn-ghost btn-block" type="button" id="product-toggle">${product.isActive ? 'Desactivar producto' : 'Reactivar producto'}</button>`
            : ''
        }
      </div>
    </form>`;
}

function openProductSheet(productId) {
  const product = productId
    ? (state.catalog?.beverages || []).find((item) => item.id === productId)
    : null;

  if (productId && !product) {
    toast('No encontramos ese producto. Actualiza la lista.');
    return;
  }

  const status = product ? STOCK[product.stockStatus] || STOCK.NO_DATA : null;
  const subtitle = product
    ? `${product.sku} · ${status.label}${product.isActive ? '' : ' · inactivo'}`
    : 'Agregar inventario es dar de alta un producto nuevo.';

  openSheet(product ? product.name : 'Nuevo producto', subtitle, productFormHtml(product));
  const form = $('#product-form');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = form.querySelector('.form-error');
    errorBox.hidden = true;

    const data = new FormData(form);
    const text = (key) => String(data.get(key) ?? '').trim();
    const name = text('name');
    const sku = text('sku').toUpperCase();
    const red = toInt(text('redMaxCoverDays'), 3);
    const yellow = toInt(text('yellowMaxCoverDays'), 7);

    if (name.length < 2) return showFormError(errorBox, 'Escribe el nombre del producto.');
    if (!/^[A-Z0-9._-]{2,40}$/.test(sku)) {
      return showFormError(errorBox, 'El SKU admite letras, números, punto, guion y guion bajo (2–40).');
    }
    if (red > yellow) {
      return showFormError(errorBox, 'El umbral rojo no puede ser mayor que el amarillo.');
    }

    const payload = {
      name,
      sku,
      categoryId: text('categoryId') || null,
      supplierId: text('supplierId') || null,
      unitLabel: text('unitLabel') || 'botella',
      unitsPerCase: toInt(text('unitsPerCase'), 1),
      criticalStock: toNumber(text('criticalStock'), 0),
      targetCoverDays: toInt(text('targetCoverDays'), 7),
      redMaxCoverDays: red,
      yellowMaxCoverDays: yellow,
      countTolerance: toNumber(text('countTolerance'), 0),
      costPerUnit: text('costPerUnit') === '' ? null : toNumber(text('costPerUnit'), null),
      imageUrl: text('imageUrl') || null,
      isActive: data.get('isActive') === 'on',
    };

    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Guardando…';
    try {
      if (product) {
        await request(`/beverages/${product.id}`, { method: 'PATCH', body: payload });
      } else {
        await request('/beverages', { method: 'POST', body: payload });
      }
      closeSheet();
      toast(product ? 'Producto actualizado.' : 'Producto agregado al inventario.');
      state.catalog = null;
      if (state.screen === 'inventory') await loadInventory(true);
    } catch (error) {
      showFormError(errorBox, friendlyError(error));
      submit.disabled = false;
      submit.textContent = product ? 'Guardar cambios' : 'Agregar producto';
    }
  });

  const toggle = $('#product-toggle');
  if (toggle && product) {
    toggle.addEventListener('click', () => {
      const deactivate = product.isActive;
      confirmAction({
        title: deactivate ? 'Desactivar producto' : 'Reactivar producto',
        subtitle: product.name,
        body: `<p class="form-hint">${deactivate ? 'Dejará de aparecer como activo, pero conserva su historial. Nunca se borra.' : 'Volverá a aparecer en el catálogo activo.'}</p>`,
        confirmLabel: deactivate ? 'Desactivar' : 'Reactivar',
        confirmVariant: deactivate ? 'btn-danger' : 'btn-primary',
        onConfirm: async () => {
          if (deactivate) {
            await request(`/beverages/${product.id}`, { method: 'DELETE' });
          } else {
            await request(`/beverages/${product.id}`, { method: 'PATCH', body: { isActive: true } });
          }
          closeSheet();
          toast(deactivate ? 'Producto desactivado.' : 'Producto reactivado.');
          state.catalog = null;
          if (state.screen === 'inventory') await loadInventory(true);
        },
      });
    });
  }
}

function showFormError(element, message) {
  if (!element) return;
  element.textContent = message;
  element.hidden = false;
  element.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/* --------------------------------- Alertas -------------------------------- */

async function loadAlerts() {
  if (state.loading.alerts) return;
  state.loading.alerts = true;
  renderLoading(els.alertList, 'Revisando descuadres…');
  try {
    const countsResponse = await request('/alerts?limit=1');
    state.alertCounts = countsResponse.counts || {};
    updateAlertBadge();

    let alerts = [];
    if (state.alertFilter === 'OPEN') {
      const response = await request('/alerts?status=OPEN&limit=50');
      alerts = response.alerts || [];
    } else if (state.alertFilter === 'CLOSED') {
      const [resolved, dismissed] = await Promise.all([
        request('/alerts?status=RESOLVED&limit=50'),
        request('/alerts?status=DISMISSED&limit=50'),
      ]);
      alerts = [...(resolved.alerts || []), ...(dismissed.alerts || [])].sort(
        (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
      );
    } else {
      const response = await request('/alerts?limit=50');
      alerts = response.alerts || [];
    }

    state.alerts = alerts;
    state.openAlerts = state.alertFilter === 'OPEN' ? alerts : state.openAlerts;
    renderAlerts();
  } catch (error) {
    if (error?.status !== 401) renderError(els.alertList, error, 'alerts');
  } finally {
    state.loading.alerts = false;
  }
}

function renderAlerts() {
  const open = Number(state.alertCounts?.OPEN || 0);
  const acknowledged = Number(state.alertCounts?.ACKNOWLEDGED || 0);
  const resolved = Number(state.alertCounts?.RESOLVED || 0);
  const dismissed = Number(state.alertCounts?.DISMISSED || 0);
  els.alertsSub.textContent = `${open + acknowledged} activas · ${resolved} resueltas · ${dismissed} descartadas`;

  $$('.seg', els.alertFilters).forEach((button) => {
    const active = button.dataset.alertFilter === state.alertFilter;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  if (!state.alerts.length) {
    els.alertList.innerHTML = `<div class="empty-state"><span class="emoji">✅</span><h3>Sin alertas</h3><p>${
      state.alertFilter === 'OPEN'
        ? 'No hay descuadres abiertos. Buen trabajo.'
        : 'No hay alertas en este filtro.'
    }</p></div>`;
    return;
  }

  els.alertList.innerHTML = state.alerts
    .map((alert) => {
      const severity = SEVERITY[alert.severity] || SEVERITY.LOW;
      const status = ALERT_STATUS[alert.status] || ALERT_STATUS.OPEN;
      const isClosed = alert.status === 'RESOLVED' || alert.status === 'DISMISSED';
      const difference = Number(alert.differenceQty);
      return `
        <article class="alert-card ${isClosed ? 'is-resolved' : ''}" data-severity="${escapeHtml(alert.severity.toLowerCase())}">
          <div class="alert-top">
            <span class="status-pill ${severity.tone}">${escapeHtml(severity.label)}</span>
            <span class="alert-time">${escapeHtml(relativeTime(alert.createdAt))}</span>
          </div>
          <h2>${escapeHtml(alert.beverageName)}</h2>
          <p>${escapeHtml(alert.message)}</p>
          <div class="compare">
            <div><span>Esperado</span><strong>${fmtQty(alert.expectedQty)}</strong></div>
            <div class="${difference < 0 ? 'diff' : 'surplus'}"><span>Contado</span><strong>${fmtQty(alert.countedQty)}</strong></div>
            <div class="${difference < 0 ? 'diff' : 'surplus'}"><span>Diferencia</span><strong>${fmtSigned(alert.differenceQty)}</strong></div>
          </div>
          ${
            isClosed
              ? `<div class="resolved-note">${status.label}${alert.resolutionNote ? ` · ${escapeHtml(truncate(alert.resolutionNote, 80))}` : ''}</div>`
              : `
              <div class="alert-actions">
                <button class="btn btn-soft" type="button" data-alert-action="recount" data-alert-id="${escapeHtml(alert.id)}">Pedir reconteo</button>
                <button class="btn btn-primary" type="button" data-alert-action="resolve" data-alert-id="${escapeHtml(alert.id)}">Resolver</button>
              </div>
              <div class="alert-secondary">
                <span>${status.label}</span>
                <button class="link-btn" type="button" data-alert-action="dismiss" data-alert-id="${escapeHtml(alert.id)}">Descartar</button>
              </div>`
          }
        </article>`;
    })
    .join('');
}

async function handleAlertAction(action, alertId) {
  const alert =
    (state.alerts || []).find((item) => item.id === alertId) ||
    (state.openAlerts || []).find((item) => item.id === alertId);
  if (!alert) return;

  if (action === 'recount') {
    confirmAction({
      title: 'Pedir reconteo',
      subtitle: `${alert.beverageName} · ${formatBusinessDate(alert.businessDate)}`,
      body: `<p class="form-hint">Se creará una solicitud de auditoría especial para que el equipo vuelva a contar este producto.</p>`,
      confirmLabel: 'Pedir reconteo',
      onConfirm: async () => {
        await request(`/alerts/${alert.id}/acknowledge`, {
          method: 'POST',
          body: { note: 'Reconteo solicitado desde la app del Jefe.', requestRecount: true },
        });
        toast('Reconteo solicitado al equipo.');
        await loadAlerts();
      },
    });
    return;
  }

  if (action === 'resolve') {
    const note = await askNote({
      title: 'Resolver alerta',
      subtitle: `${alert.beverageName} · diferencia ${fmtSigned(alert.differenceQty)}`,
      placeholder: 'Explica qué pasó y cómo se corrigió.',
      confirmLabel: 'Resolver',
    });
    if (!note) return;
    try {
      await request(`/alerts/${alert.id}/resolve`, { method: 'POST', body: { note } });
      toast('Alerta resuelta.');
      await loadAlerts();
    } catch (error) {
      toast(friendlyError(error));
    }
    return;
  }

  if (action === 'dismiss') {
    const reason = await askNote({
      title: 'Descartar alerta',
      subtitle: alert.beverageName,
      placeholder: 'Motivo por el que no requiere acción.',
      confirmLabel: 'Descartar',
    });
    if (!reason) return;
    try {
      await request(`/alerts/${alert.id}/dismiss`, { method: 'POST', body: { reason } });
      toast('Alerta descartada.');
      await loadAlerts();
    } catch (error) {
      toast(friendlyError(error));
    }
  }
}

/* ---------------------------------- Equipo -------------------------------- */

async function loadTeam() {
  if (state.loading.team) return;
  state.loading.team = true;
  renderLoading(els.teamList, 'Cargando usuarios y precisión…');
  try {
    const [users, scorecard, locations] = await Promise.all([
      request('/users'),
      request('/team/scorecard'),
      request('/locations'),
    ]);
    state.users = users.users || [];
    state.scorecard = scorecard.employees || [];
    state.locations = locations.locations || [];
    renderTeam();
  } catch (error) {
    if (error?.status !== 401) renderError(els.teamList, error, 'team');
  } finally {
    state.loading.team = false;
  }
}

function scoreFor(userId) {
  return (state.scorecard || []).find((row) => row.id === userId) || null;
}

function accuracyTone(value) {
  if (value === null || value === undefined) return 'gray';
  if (value >= 97) return 'green';
  if (value >= 90) return 'blue';
  if (value >= 80) return 'amber';
  return 'red';
}

function renderTeam() {
  const users = state.users || [];
  const active = users.filter((user) => user.isActive).length;
  const managers = users.filter((user) => user.role === 'MANAGER').length;
  els.teamSub.textContent = `${fmtInt(active)} activos · ${fmtInt(managers)} jefe${managers === 1 ? '' : 's'} · cuentas creadas por el dueño`;

  if (!users.length) {
    els.teamList.innerHTML = `<div class="empty-state"><span class="emoji">👥</span><h3>Sin usuarios</h3><p>Toca el botón + para crear la primera cuenta.</p></div>`;
    return;
  }

  els.teamList.innerHTML = users
    .map((user) => {
      const score = scoreFor(user.id);
      const accuracy = score?.accuracyPct;
      const tone = accuracyTone(accuracy);
      const percentage = accuracy === null || accuracy === undefined ? 0 : Math.max(0, Math.min(100, accuracy));
      const locations = (user.locations || []).map((location) => location.name).join(', ') || 'Sin sucursal';
      const whatsapp = user.phone
        ? user.whatsappAlertsEnabled
          ? 'WhatsApp activo'
          : 'WhatsApp desactivado'
        : 'Sin WhatsApp';
      return `
        <article class="employee-card ${user.isActive ? '' : 'is-inactive'}">
          <button class="employee-toggle" type="button" data-user-id="${escapeHtml(user.id)}">
            <span class="avatar small">${escapeHtml(initials(user.fullName))}</span>
            <span class="employee-main">
              <strong>${escapeHtml(user.fullName)}</strong>
              <span>@${escapeHtml(user.username)} · ${roleLabel(user.role)} · ${escapeHtml(locations)}</span>
              <span class="employee-meta">${escapeHtml(whatsapp)} · ${user.lastLoginAt ? `Último acceso ${escapeHtml(relativeTime(user.lastLoginAt))}` : 'Nunca ha entrado'}</span>
            </span>
            <span class="employee-score">
              <strong>${accuracy === null || accuracy === undefined ? '—' : `${fmtQty(accuracy)}%`}</strong>
              <span class="status-pill ${tone}">${user.isActive ? 'Activo' : 'Inactivo'}</span>
            </span>
            <span class="chev">›</span>
          </button>
          <div class="accuracy-track"><span class="${tone}" style="width:${percentage}%"></span></div>
        </article>`;
    })
    .join('');
}

function userLocationChecks(user) {
  const selected = new Set((user?.locations || []).map((location) => location.id));
  return (state.locations || [])
    .map(
      (location) => `
      <label class="check-row">
        <input type="checkbox" name="locationIds" value="${escapeHtml(location.id)}" ${selected.has(location.id) ? 'checked' : ''} />
        <span>${escapeHtml(location.name)}</span>
      </label>`,
    )
    .join('');
}

function userFormHtml(user) {
  const isEdit = Boolean(user);
  return `
    <form class="form" id="user-form" novalidate>
      <div class="form-grid">
        <label class="field">
          <span>Usuario *</span>
          <input class="input" name="username" value="${escapeHtml(user?.username || '')}" maxlength="32" required ${isEdit ? 'disabled' : ''} placeholder="juan.perez" autocapitalize="none" spellcheck="false" autocomplete="off" />
        </label>
        <label class="field">
          <span>Nombre completo *</span>
          <input class="input" name="fullName" value="${escapeHtml(user?.fullName || '')}" maxlength="120" required placeholder="Juan Pérez" />
        </label>
        <label class="field">
          <span>Rol</span>
          <select class="input" name="role">
            <option value="EMPLOYEE" ${user?.role !== 'MANAGER' ? 'selected' : ''}>Empleado</option>
            <option value="MANAGER" ${user?.role === 'MANAGER' ? 'selected' : ''}>Jefe</option>
          </select>
        </label>
        <label class="field">
          <span>WhatsApp</span>
          <input class="input" name="phone" value="${escapeHtml(user?.phone || '')}" maxlength="40" inputmode="tel" placeholder="+52 1 55 1234 5678" />
        </label>
        ${
          isEdit
            ? ''
            : `<label class="field field-full">
                <span>Contraseña inicial (opcional)</span>
                <input class="input" name="password" type="password" minlength="10" maxlength="128" placeholder="Si la dejas vacía, generamos una temporal" autocomplete="new-password" />
              </label>`
        }
      </div>
      <fieldset class="field location-field">
        <legend>Sucursales *</legend>
        <div class="check-list">${userLocationChecks(user)}</div>
        <p class="form-hint" id="user-location-hint">Un empleado debe tener exactamente una sucursal.</p>
      </fieldset>
      <label class="check-row">
        <input type="checkbox" name="whatsappAlertsEnabled" ${user?.whatsappAlertsEnabled === false ? '' : 'checked'} />
        <span>Recibir alertas por WhatsApp</span>
      </label>
      ${
        isEdit
          ? `<label class="check-row">
              <input type="checkbox" name="isActive" ${user.isActive ? 'checked' : ''} />
              <span>Cuenta activa</span>
            </label>`
          : ''
      }
      <p class="form-hint">El teléfono debe incluir lada internacional. Ejemplo: +5215512345678.</p>
      <p class="form-error" hidden></p>
      <div class="sheet-footer">
        <button class="btn btn-primary btn-block" type="submit">${isEdit ? 'Guardar cambios' : 'Crear usuario'}</button>
        ${
          isEdit
            ? `<div class="button-row">
                <button class="btn btn-ghost" type="button" id="user-reset">Restablecer contraseña</button>
                <button class="btn btn-ghost btn-danger" type="button" id="user-deactivate">${user.isActive ? 'Desactivar' : 'Reactivar'}</button>
              </div>`
            : ''
        }
      </div>
    </form>`;
}

async function openUserSheet(userId) {
  const user = userId ? (state.users || []).find((item) => item.id === userId) : null;
  if (userId && !user) {
    toast('No encontramos ese usuario.');
    return;
  }

  if (!state.locations.length) {
    try {
      const locations = await request('/locations');
      state.locations = locations.locations || [];
    } catch (error) {
      toast(friendlyError(error));
      return;
    }
  }

  openSheet(
    user ? user.fullName : 'Nuevo usuario',
    user ? `@${user.username} · ${roleLabel(user.role)}` : 'La cuenta la crea el dueño; no hay registro público.',
    userFormHtml(user),
  );

  const form = $('#user-form');
  if (!form) return;

  const roleSelect = form.elements.namedItem('role');
  const locationInputs = () => $$('input[name="locationIds"]', form);
  roleSelect?.addEventListener('change', () => {
    if (roleSelect.value === 'EMPLOYEE') {
      const checked = locationInputs().filter((input) => input.checked);
      checked.slice(1).forEach((input) => {
        input.checked = false;
      });
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = form.querySelector('.form-error');
    errorBox.hidden = true;

    const data = new FormData(form);
    const text = (key) => String(data.get(key) ?? '').trim();
    const role = text('role') || 'EMPLOYEE';
    const locationIds = data.getAll('locationIds').map(String);

    if (text('fullName').length < 2) return showFormError(errorBox, 'Escribe el nombre completo.');
    if (!user && !/^[a-z0-9._-]{3,32}$/.test(text('username').toLowerCase())) {
      return showFormError(errorBox, 'El usuario debe tener 3–32 caracteres: minúsculas, números, punto, guion o guion bajo.');
    }
    if (!locationIds.length) return showFormError(errorBox, 'Selecciona al menos una sucursal.');
    if (role === 'EMPLOYEE' && locationIds.length !== 1) {
      return showFormError(errorBox, 'Un empleado debe tener exactamente una sucursal.');
    }
    if (!user && text('password') && text('password').length < 10) {
      return showFormError(errorBox, 'La contraseña debe tener al menos 10 caracteres.');
    }

    const payload = {
      fullName: text('fullName'),
      role,
      phone: text('phone') || null,
      whatsappAlertsEnabled: data.get('whatsappAlertsEnabled') === 'on',
      locationIds,
    };

    if (user) {
      payload.isActive = data.get('isActive') === 'on';
    } else {
      payload.username = text('username').toLowerCase();
      if (text('password')) payload.password = text('password');
    }

    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Guardando…';
    try {
      if (user) {
        await request(`/users/${user.id}`, { method: 'PATCH', body: payload });
        closeSheet();
        toast('Usuario actualizado.');
        if (user.id === state.session?.user?.id) {
          const me = await request('/me');
          enterApp(me);
        }
      } else {
        const result = await request('/users', { method: 'POST', body: payload });
        closeSheet();
        toast('Usuario creado.');
        if (result.temporaryPassword) showTemporaryPassword(result.user, result.temporaryPassword);
      }
      await loadTeam();
    } catch (error) {
      showFormError(errorBox, friendlyError(error));
      submit.disabled = false;
      submit.textContent = user ? 'Guardar cambios' : 'Crear usuario';
    }
  });

  const resetButton = $('#user-reset');
  if (resetButton && user) {
    resetButton.addEventListener('click', () => {
      confirmAction({
        title: 'Restablecer contraseña',
        subtitle: `${user.fullName} · @${user.username}`,
        body: `<p class="form-hint">Se generará una contraseña temporal y se cerrarán todas las sesiones de este usuario.</p>`,
        confirmLabel: 'Restablecer',
        onConfirm: async () => {
          const result = await request(`/users/${user.id}/reset-password`, { method: 'POST' });
          closeSheet();
          showTemporaryPassword(result.user, result.temporaryPassword);
          await loadTeam();
        },
      });
    });
  }

  const deactivateButton = $('#user-deactivate');
  if (deactivateButton && user) {
    deactivateButton.addEventListener('click', () => {
      const deactivate = user.isActive;
      confirmAction({
        title: deactivate ? 'Desactivar usuario' : 'Reactivar usuario',
        subtitle: `${user.fullName} · @${user.username}`,
        body: `<p class="form-hint">${deactivate ? 'No podrá iniciar sesión y se cerrarán sus sesiones.' : 'Podrá volver a iniciar sesión.'}</p>`,
        confirmLabel: deactivate ? 'Desactivar' : 'Reactivar',
        confirmVariant: deactivate ? 'btn-danger' : 'btn-primary',
        onConfirm: async () => {
          await request(`/users/${user.id}`, {
            method: 'PATCH',
            body: { isActive: !deactivate },
          });
          closeSheet();
          toast(deactivate ? 'Usuario desactivado.' : 'Usuario reactivado.');
          await loadTeam();
        },
      });
    });
  }
}

function showTemporaryPassword(user, password) {
  const combo = `${user.username}\n${password}`;
  openModal({
    title: 'Contraseña temporal',
    subtitle: `${user.fullName} · @${user.username}`,
    body: `
      <div class="copy-box">
        <span>Usuario</span>
        <strong>${escapeHtml(user.username)}</strong>
        <span>Contraseña temporal</span>
        <code>${escapeHtml(password)}</code>
      </div>
      <p class="form-hint">Cópiala ahora: no se volverá a mostrar. El usuario deberá cambiarla al entrar.</p>`,
    actions: [
      {
        label: 'Copiar',
        variant: 'btn-soft',
        onClick: async () => {
          const ok = await copyText(combo);
          toast(ok ? 'Usuario y contraseña copiados.' : 'No se pudo copiar. Selecciona el texto manualmente.');
        },
      },
      { label: 'Listo', variant: 'btn-primary' },
    ],
  });
}

/* --------------------------------- Mi cuenta ------------------------------- */

async function openAccountSheet(highlightPassword = false) {
  let me = state.session?.user;
  try {
    me = await request('/me');
    updateSessionUser(me);
  } catch (error) {
    if (error?.status === 401) return;
    toast(friendlyError(error));
  }
  if (!me) return;

  const locations = (me.locations || []).map((location) => location.name).join(', ') || 'Sin sucursal';
  const isManager = me.role === 'MANAGER';
  openSheet(
    'Mi cuenta',
    'Perfil, WhatsApp y seguridad',
    `
    <div class="account-head">
      <span class="avatar big">${escapeHtml(initials(me.fullName))}</span>
      <div>
        <strong>${escapeHtml(me.fullName)}</strong>
        <span>@${escapeHtml(me.username)} · ${roleLabel(me.role)}</span>
        <span>${escapeHtml(locations)}</span>
      </div>
    </div>

    <form class="form" id="account-form">
      <div class="form-grid">
        <label class="field">
          <span>Nombre</span>
          <input class="input" name="fullName" value="${escapeHtml(me.fullName)}" maxlength="120" required />
        </label>
        <label class="field">
          <span>${isManager ? 'WhatsApp del gerente' : 'Tu WhatsApp'}</span>
          <input class="input" name="phone" value="${escapeHtml(me.phone || '')}" maxlength="40" inputmode="tel" placeholder="+52 1 55 1234 5678" />
        </label>
      </div>
      <label class="check-row">
        <input type="checkbox" name="whatsappAlertsEnabled" ${me.whatsappAlertsEnabled ? 'checked' : ''} />
        <span>Recibir alertas críticas por WhatsApp</span>
      </label>
      <p class="form-hint">${
        isManager
          ? 'Con este número los empleados te envían los reportes por WhatsApp y recibes las alertas críticas.'
          : 'Opcional. El reporte se envía al WhatsApp del gerente; tu número solo se usa para alertas.'
      } Usa lada internacional; ejemplo: +52 55 1234 5678.</p>
      <p class="form-error" hidden></p>
      <button class="btn btn-primary btn-block" type="submit">Guardar mis datos</button>
    </form>

    <div class="divider"></div>
    <h3 class="mini-title ${highlightPassword ? 'is-highlight' : ''}">Cambiar contraseña</h3>
    <form class="form" id="password-form">
      <div class="form-grid">
        <label class="field">
          <span>Contraseña actual</span>
          <input class="input" name="currentPassword" type="password" autocomplete="current-password" required />
        </label>
        <label class="field">
          <span>Nueva contraseña</span>
          <input class="input" name="newPassword" type="password" minlength="10" autocomplete="new-password" required />
        </label>
        <label class="field field-full">
          <span>Repite la nueva contraseña</span>
          <input class="input" name="confirmPassword" type="password" minlength="10" autocomplete="new-password" required />
        </label>
      </div>
      <p class="form-hint">Mínimo 10 caracteres. Al cambiarla se cerrarán todas tus sesiones.</p>
      <p class="form-error" hidden></p>
      <button class="btn btn-soft btn-block" type="submit">Cambiar contraseña</button>
    </form>

    <div class="divider"></div>
    <div class="button-stack">
      ${isManager ? '<button class="btn btn-ghost" type="button" id="whatsapp-status-btn">Estado de WhatsApp</button>' : ''}
      <button class="btn btn-ghost btn-danger" type="button" id="logout-btn">Cerrar sesión</button>
    </div>
    <p class="form-hint">AlohaWin v${APP_VERSION} · ${escapeHtml(API_BASE)}</p>`,
  );

  const accountForm = $('#account-form');
  accountForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = accountForm.querySelector('.form-error');
    errorBox.hidden = true;
    const data = new FormData(accountForm);
    const fullName = String(data.get('fullName') || '').trim();
    const phone = String(data.get('phone') || '').trim();
    if (fullName.length < 2) return showFormError(errorBox, 'Escribe tu nombre.');

    const submit = accountForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Guardando…';
    try {
      const updated = await request('/me', {
        method: 'PATCH',
        body: {
          fullName,
          phone: phone || null,
          whatsappAlertsEnabled: data.get('whatsappAlertsEnabled') === 'on',
        },
      });
      updateSessionUser(updated);
      enterApp(updated);
      closeSheet();
      if (state.screen === 'count' && state.reportStatus) renderCount();
      toast('Datos guardados.');
    } catch (error) {
      showFormError(errorBox, friendlyError(error));
      submit.disabled = false;
      submit.textContent = 'Guardar mis datos';
    }
  });

  const passwordForm = $('#password-form');
  passwordForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = passwordForm.querySelector('.form-error');
    errorBox.hidden = true;
    const data = new FormData(passwordForm);
    const currentPassword = String(data.get('currentPassword') || '');
    const newPassword = String(data.get('newPassword') || '');
    const confirmPassword = String(data.get('confirmPassword') || '');

    if (newPassword.length < 10) return showFormError(errorBox, 'La nueva contraseña debe tener al menos 10 caracteres.');
    if (newPassword !== confirmPassword) return showFormError(errorBox, 'Las contraseñas no coinciden.');
    if (newPassword === currentPassword) return showFormError(errorBox, 'La nueva contraseña debe ser diferente.');

    const submit = passwordForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Cambiando…';
    try {
      await request('/me/password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      clearStoredSession();
      closeSheet();
      showLogin();
      toast('Contraseña actualizada. Entra de nuevo.');
    } catch (error) {
      showFormError(errorBox, friendlyError(error));
      submit.disabled = false;
      submit.textContent = 'Cambiar contraseña';
    }
  });

  $('#whatsapp-status-btn')?.addEventListener('click', () => openWhatsAppStatus());
  $('#logout-btn')?.addEventListener('click', () => {
    confirmAction({
      title: 'Cerrar sesión',
      subtitle: me.fullName,
      body: `<p class="form-hint">Tendrás que volver a escribir tu usuario y contraseña.</p>`,
      confirmLabel: 'Cerrar sesión',
      confirmVariant: 'btn-danger',
      onConfirm: logout,
    });
  });
}

async function openWhatsAppStatus() {
  let data;
  try {
    data = await request('/whatsapp/status');
  } catch (error) {
    toast(friendlyError(error));
    return;
  }

  const counts = data.counts || {};
  const recent = data.recent || [];
  const body = `
    <div class="status-grid">
      <div class="status-tile"><span>Canal</span><strong>${data.enabled ? 'Activo' : 'Apagado'}</strong></div>
      <div class="status-tile"><span>Modo</span><strong class="${data.dryRun ? 'text-amber' : 'text-green'}">${data.dryRun ? 'Prueba' : 'Real'}</strong></div>
      <div class="status-tile"><span>Credenciales</span><strong class="${data.configured ? 'text-green' : 'text-red'}">${data.configured ? 'Listas' : 'Faltan'}</strong></div>
      <div class="status-tile"><span>Mínimo</span><strong>${escapeHtml(data.minSeverity)}</strong></div>
    </div>
    <p class="form-hint">Plantilla <strong>${escapeHtml(data.template)}</strong> · idioma ${escapeHtml(data.language)}.</p>
    ${
      data.dryRun
        ? `<p class="install-note">Modo prueba: los mensajes se marcan como enviados sin llamar a Meta. Para enviar de verdad configura <strong>WHATSAPP_DRY_RUN=false</strong> y las credenciales de Meta.</p>`
        : ''
    }
    <div class="mini-list">
      <div class="mini-row"><span>En cola</span><strong>${fmtInt((counts.PENDING || 0) + (counts.SENDING || 0))}</strong></div>
      <div class="mini-row"><span>Enviados</span><strong>${fmtInt(counts.SENT || 0)}</strong></div>
      <div class="mini-row"><span>Fallidos</span><strong>${fmtInt(counts.FAILED || 0)}</strong></div>
      <div class="mini-row"><span>Omitidos</span><strong>${fmtInt(counts.SKIPPED || 0)}</strong></div>
    </div>
    <div class="divider"></div>
    <h3 class="mini-title">Últimos envíos</h3>
    <div class="mini-list">
      ${
        recent.length
          ? recent
              .map(
                (delivery) => `
          <div class="mini-row">
            <div>
              <strong>${escapeHtml(delivery.phone)}</strong>
              <span>${escapeHtml(formatDateTime(delivery.createdAt))} · ${escapeHtml(delivery.severity)}</span>
            </div>
            ${statusPill(delivery.status, DELIVERY_STATUS)}
          </div>`,
              )
              .join('')
          : '<div class="empty-state small"><p>Sin envíos registrados.</p></div>'
      }
    </div>
    <button class="btn btn-ghost btn-block" type="button" id="whatsapp-refresh">Actualizar</button>`;

  openSheet('WhatsApp', 'Estado de las alertas por WhatsApp', body);
  $('#whatsapp-refresh')?.addEventListener('click', () => openWhatsAppStatus());
}

/* --------------------------- Conteo del empleado --------------------------- */

async function ensureCountCatalog(force = false) {
  if (!force && state.catalog?.beverages?.length) return state.catalog;
  const catalog = await request('/catalog');
  state.catalog = catalog;
  state.categories = catalog.categories || [];
  state.suppliers = catalog.suppliers || [];
  return catalog;
}

async function loadCountStatus() {
  if (state.loading.count) return;
  state.loading.count = true;
  if (!state.reportStatus) {
    els.countStatus.innerHTML = `<div class="empty-state small"><span class="emoji">⏳</span><p>Revisando la jornada…</p></div>`;
    els.countActions.innerHTML = '';
  }
  try {
    const [status] = await Promise.all([request('/reports/status'), ensureCountCatalog()]);
    state.reportStatus = status;
    renderCount();
  } catch (error) {
    if (error?.status !== 401) renderError(els.countStatus, error, 'count');
  } finally {
    state.loading.count = false;
  }
}

function renderCount() {
  const status = state.reportStatus;
  if (!status) return;
  const user = state.session?.user;
  const location = status.location || {};
  const progress = status.progress || {};
  const openingDone = Boolean(progress.openingDone);
  const closingDone = Boolean(progress.closingDone);
  const entriesCount = Number(progress.entriesCount || 0);
  const doneBase = (openingDone ? 1 : 0) + (closingDone ? 1 : 0);

  els.countSub.textContent = `${location.name || 'Sucursal'} · ${formatBusinessDate(status.businessDate)}`;
  if (els.countAvatarBtn) els.countAvatarBtn.textContent = initials(user?.fullName);

  els.countStatus.innerHTML = `
    <section class="count-hero">
      <div class="count-hero-top">
        <span class="eyebrow">Jornada de hoy</span>
        <span class="count-hero-date">${escapeHtml(formatBusinessDate(status.businessDate))}</span>
      </div>
      <h2>${escapeHtml(greeting(user?.fullName))}</h2>
      <p>${escapeHtml(location.name || 'Sucursal')} · ${doneBase} de 2 conteos base listos</p>
      <div class="count-progress">
        <div class="count-progress-item ${openingDone ? 'is-done' : ''}">
          <span>Apertura</span><strong>${openingDone ? 'Lista' : 'Pendiente'}</strong>
        </div>
        <div class="count-progress-item ${entriesCount > 0 ? 'is-done' : ''}">
          <span>Entradas</span><strong>${fmtInt(entriesCount)} hoy</strong>
        </div>
        <div class="count-progress-item ${closingDone ? 'is-done' : ''}">
          <span>Cierre</span><strong>${closingDone ? 'Listo' : 'Pendiente'}</strong>
        </div>
      </div>
    </section>`;

  const options = [
    {
      type: 'OPENING',
      tone: openingDone ? 'green' : 'amber',
      statusText: openingDone ? 'Registrada hoy' : 'Pendiente',
      disabled: openingDone,
      buttonLabel: openingDone ? 'Apertura ya registrada' : 'Iniciar apertura',
      note: openingDone ? 'Ya hay una apertura sellada para hoy.' : REPORT_TYPES.OPENING.desc,
    },
    {
      type: 'ENTRY',
      tone: entriesCount > 0 ? 'green' : 'blue',
      statusText: `${fmtInt(entriesCount)} hoy`,
      disabled: false,
      buttonLabel: 'Registrar entrada',
      note: REPORT_TYPES.ENTRY.desc,
    },
    {
      type: 'CLOSING',
      tone: closingDone ? 'green' : openingDone ? 'amber' : 'gray',
      statusText: closingDone ? 'Registrado hoy' : openingDone ? 'Pendiente' : 'Requiere apertura',
      disabled: closingDone || !openingDone,
      buttonLabel: closingDone
        ? 'Cierre ya registrado'
        : !openingDone
          ? 'Primero registra la apertura'
          : 'Iniciar cierre',
      note: !openingDone
        ? 'El cierre se habilita cuando exista la apertura de hoy.'
        : REPORT_TYPES.CLOSING.desc,
    },
  ];

  els.countActions.innerHTML = options
    .map((option) => {
      const meta = REPORT_TYPES[option.type];
      return `
        <article class="count-option ${option.disabled ? 'is-disabled' : ''}">
          <div class="count-option-head">
            <span class="count-option-icon">${meta.icon}</span>
            <div class="count-option-copy">
              <strong>${escapeHtml(meta.label)}</strong>
              <span>${escapeHtml(option.note)}</span>
            </div>
            <span class="status-pill ${option.tone}">${escapeHtml(option.statusText)}</span>
          </div>
          <button class="btn ${option.type === 'ENTRY' ? 'btn-primary' : 'btn-soft'} btn-block" type="button" data-count-type="${option.type}" ${option.disabled ? 'disabled' : ''}>${escapeHtml(option.buttonLabel)}</button>
        </article>`;
    })
    .join('');
}

function countItemHtml(type, beverage) {
  const unit = beverage.unitLabel || 'unidad';
  const search = `${beverage.name} ${beverage.sku} ${beverage.categoryName || ''}`.toLowerCase();
  return `
    <div class="count-item" data-beverage-id="${escapeHtml(beverage.id)}" data-search="${escapeHtml(search)}">
      <div class="count-item-head">
        <span class="product-emoji">🥤</span>
        <div class="count-item-copy">
          <strong>${escapeHtml(beverage.name)}</strong>
          <span>${escapeHtml(beverage.sku)} · ${escapeHtml(unit)}</span>
        </div>
      </div>
      <div class="count-item-inputs ${type === 'CLOSING' ? 'has-waste' : ''}">
        <label class="count-qty">
          <span>Cantidad</span>
          <input class="input" type="number" inputmode="decimal" min="0" step="any" placeholder="0"
            data-qty-input data-beverage-id="${escapeHtml(beverage.id)}" aria-label="Cantidad de ${escapeHtml(beverage.name)}" />
        </label>
        ${
          type === 'CLOSING'
            ? `<label class="count-qty">
                <span>Merma</span>
                <input class="input" type="number" inputmode="decimal" min="0" step="any" placeholder="0"
                  data-waste-input data-beverage-id="${escapeHtml(beverage.id)}" aria-label="Merma de ${escapeHtml(beverage.name)}" />
              </label>`
            : ''
        }
      </div>
    </div>`;
}

function countFormHtml(type, beverages, catalog, status) {
  const meta = REPORT_TYPES[type];
  const suppliers = (catalog.suppliers || []).filter((supplier) => supplier.isActive !== false);
  const supplierOptions = [
    '<option value="">Sin proveedor</option>',
    ...suppliers.map(
      (supplier) => `<option value="${escapeHtml(supplier.id)}">${escapeHtml(supplier.name)}</option>`,
    ),
  ].join('');
  return `
    <form class="form count-form" id="count-form" novalidate>
      <div class="count-form-banner">
        <span class="count-option-icon small">${meta.icon}</span>
        <p>${escapeHtml(meta.desc)} Escribe solo los productos que contaste; deja vacío lo que no aplica.</p>
      </div>
      <label class="search-box count-search">
        <svg><use href="#i-search"/></svg>
        <input id="count-search" type="search" placeholder="Buscar producto por nombre o SKU" autocomplete="off" />
      </label>
      ${
        type === 'ENTRY'
          ? `<div class="form-grid">
              <label class="field">
                <span>Proveedor (opcional)</span>
                <select class="input" name="supplierId">${supplierOptions}</select>
              </label>
              <label class="field">
                <span>Factura o remisión</span>
                <input class="input" name="invoiceRef" maxlength="80" placeholder="Folio opcional" autocomplete="off" />
              </label>
            </div>`
          : ''
      }
      <div class="count-items" id="count-items">
        ${beverages.map((beverage) => countItemHtml(type, beverage)).join('')}
      </div>
      <div class="empty-state small" id="count-no-results" hidden><p>No hay productos con esa búsqueda.</p></div>
      <label class="field">
        <span>Notas (opcional)</span>
        <textarea class="input" name="notes" rows="2" maxlength="2000" placeholder="${
          type === 'CLOSING' ? 'Ej. merma por producto vencido' : 'Observaciones del conteo'
        }"></textarea>
      </label>
      <p class="form-hint">Sucursal: <strong>${escapeHtml(status.location?.name || '—')}</strong> · Fecha: <strong>${escapeHtml(
        formatBusinessDate(status.businessDate),
      )}</strong></p>
      <p class="form-error" hidden></p>
      <div class="sheet-footer button-stack">
        <button class="btn btn-primary btn-block" type="submit">${escapeHtml(meta.submit)}</button>
        <button class="btn btn-ghost btn-block" type="button" id="count-cancel">Cancelar</button>
      </div>
    </form>`;
}

async function openCountSheet(type) {
  const meta = REPORT_TYPES[type];
  if (!meta || type === 'SPECIAL_AUDIT') return;
  if (state.session?.user?.role !== 'EMPLOYEE') {
    toast('Solo los empleados registran conteos.');
    return;
  }

  openSheet(
    meta.label,
    'Preparando la hoja de conteo…',
    `<div class="empty-state small"><span class="emoji">⏳</span><p>Cargando productos…</p></div>`,
  );

  let status;
  let catalog;
  try {
    [status, catalog] = await Promise.all([
      request('/reports/status'),
      ensureCountCatalog(true),
    ]);
    state.reportStatus = status;
  } catch (error) {
    if (error?.status === 401) return;
    closeSheet();
    toast(friendlyError(error));
    return;
  }

  const progress = status.progress || {};
  if (type === 'OPENING' && progress.openingDone) {
    closeSheet();
    toast('La apertura de hoy ya está registrada.');
    renderCount();
    return;
  }
  if (type === 'CLOSING' && progress.closingDone) {
    closeSheet();
    toast('El cierre de hoy ya está registrado.');
    renderCount();
    return;
  }
  if (type === 'CLOSING' && !progress.openingDone) {
    closeSheet();
    toast('Primero registra la apertura de hoy.');
    renderCount();
    return;
  }

  const beverages = (catalog.beverages || []).filter((beverage) => beverage.isActive);
  if (!beverages.length) {
    closeSheet();
    toast('No hay productos activos en el catálogo.');
    return;
  }

  const subtitle = `${status.location?.name || 'Sucursal'} · ${formatBusinessDate(status.businessDate)}`;
  openSheet(meta.label, subtitle, countFormHtml(type, beverages, catalog, status));

  const form = $('#count-form');
  if (!form) return;
  const errorBox = form.querySelector('.form-error');
  const search = $('#count-search');
  const noResults = $('#count-no-results');
  let clientUuid = newUuid();

  search?.addEventListener('input', () => {
    const query = search.value.trim().toLowerCase();
    let visible = 0;
    $$('.count-item', form).forEach((item) => {
      const match = !query || (item.dataset.search || '').includes(query);
      item.hidden = !match;
      if (match) visible += 1;
    });
    if (noResults) noResults.hidden = visible > 0;
  });

  $('#count-cancel')?.addEventListener('click', closeSheet);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.hidden = true;

    const data = new FormData(form);
    const notes = String(data.get('notes') || '').trim();
    const supplierId = type === 'ENTRY' ? String(data.get('supplierId') || '') : '';
    const invoiceRef = type === 'ENTRY' ? String(data.get('invoiceRef') || '').trim() : '';
    const items = [];

    for (const itemEl of $$('.count-item', form)) {
      const beverageId = itemEl.dataset.beverageId;
      const qtyEl = $('[data-qty-input]', itemEl);
      const wasteEl = $('[data-waste-input]', itemEl);
      const qtyRaw = qtyEl ? qtyEl.value.trim() : '';
      const wasteRaw = wasteEl ? wasteEl.value.trim() : '';
      if (!qtyRaw && (!wasteRaw || Number(wasteRaw) === 0)) continue;

      const quantity = qtyRaw === '' ? 0 : Number(qtyRaw);
      const wasteQuantity = wasteRaw === '' ? 0 : Number(wasteRaw);
      if (!Number.isFinite(quantity) || quantity < 0) {
        return showFormError(errorBox, 'Las cantidades deben ser números mayores o iguales a cero.');
      }
      if (!Number.isFinite(wasteQuantity) || wasteQuantity < 0) {
        return showFormError(errorBox, 'La merma debe ser un número mayor o igual a cero.');
      }
      if (type === 'ENTRY' && quantity <= 0) continue;

      const beverage = beverages.find((item) => item.id === beverageId);
      items.push({
        beverageId,
        quantity,
        wasteQuantity: type === 'CLOSING' ? wasteQuantity : 0,
        unitLabel: beverage?.unitLabel || null,
      });
    }

    if (!items.length) {
      return showFormError(
        errorBox,
        type === 'ENTRY'
          ? 'Registra al menos un producto con cantidad mayor a cero.'
          : 'Escribe la cantidad de al menos un producto.',
      );
    }

    const payload = {
      clientUuid,
      type,
      locationId: status.locationId,
      businessDate: status.businessDate,
      deviceId: getDeviceId(),
      appVersion: APP_VERSION,
      notes: notes || null,
      items,
    };
    if (type === 'ENTRY') {
      payload.supplierId = supplierId || null;
      payload.invoiceRef = invoiceRef || null;
    }

    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Sellando…';
    try {
      const sealed = await request('/reports/seal', { method: 'POST', body: payload });
      state.reportStatus = null;
      toast(type === 'CLOSING' ? 'Cierre sellado y guardado.' : 'Reporte sellado y guardado.');
      await loadCountStatus();
      await openReportDetail(sealed.id, { justSealed: true });
    } catch (error) {
      showFormError(errorBox, friendlyError(error));
      submit.disabled = false;
      submit.textContent = meta.submit;
      if (error?.code === 'OPENING_REQUIRED' || error?.code === 'REPORT_ALREADY_SEALED') {
        state.reportStatus = null;
        loadCountStatus();
      }
    }
  });
}

async function loadHistory() {
  if (state.loading.history) return;
  state.loading.history = true;
  renderLoading(els.historyList, 'Revisando tus envíos…');
  try {
    const status = await request('/reports/status');
    state.reportStatus = status;
    const query = new URLSearchParams({
      limit: '100',
      ...rangeQuery(state.historyRange, status.businessDate),
    });
    const data = await request(`/reports?${query.toString()}`);
    state.historyReports = data.reports || [];
    renderHistory();
  } catch (error) {
    if (error?.status !== 401) renderError(els.historyList, error, 'history');
  } finally {
    state.loading.history = false;
  }
}

function reportCardHtml(report, { showEmployee = false } = {}) {
  const meta = REPORT_TYPES[report.type] || { label: report.type, icon: '📋' };
  const itemsLabel = `${fmtInt(report.itemsCount)} producto${Number(report.itemsCount) === 1 ? '' : 's'}`;
  return `
    <article class="report-card-wrap">
      <button class="report-card" type="button" data-report-id="${escapeHtml(report.id)}">
        <span class="report-type-icon">${meta.icon}</span>
        <span class="report-card-main">
          <span class="report-card-top">
            <strong>${escapeHtml(meta.label)}</strong>
            ${statusPill(report.status, REPORT_STATUS)}
          </span>
          <span class="report-card-meta">${escapeHtml(formatBusinessDate(report.businessDate))} · ${escapeHtml(formatTime(report.sealedAt))}</span>
          <span class="report-card-meta">${
            showEmployee ? `${escapeHtml(report.employee?.fullName || 'Empleado')} · ` : ''
          }${itemsLabel} · ${fmtQty(report.totalUnits)} unidades</span>
        </span>
        <span class="chev">›</span>
      </button>
    </article>`;
}

function renderHistory() {
  $$('.seg', els.historyFilters).forEach((button) => {
    const active = button.dataset.historyRange === state.historyRange;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const reports = state.historyReports || [];
  els.historySub.textContent = reports.length
    ? `${fmtInt(reports.length)} reporte${reports.length === 1 ? '' : 's'} sellado${reports.length === 1 ? '' : 's'}`
    : 'Tus conteos sellados';

  if (!reports.length) {
    els.historyList.innerHTML = `
      <div class="empty-state">
        <span class="emoji">📋</span>
        <h3>Sin envíos en este periodo</h3>
        <p>${
          state.historyRange === 'all'
            ? 'Cuando selles un conteo aparecerá aquí con su botón de WhatsApp.'
            : 'Cambia el filtro o registra un conteo nuevo.'
        }</p>
        <button class="btn btn-primary" type="button" data-go="count">Ir a Conteo</button>
      </div>`;
    return;
  }

  els.historyList.innerHTML = reports.map((report) => reportCardHtml(report)).join('');
}

/* ---------------------------- Reportes del Jefe ---------------------------- */

async function loadReports() {
  if (state.loading.reports) return;
  state.loading.reports = true;
  renderLoading(els.reportList, 'Buscando reportes sellados…');
  try {
    const status = await request('/reports/status');
    state.reportStatus = status;
    const query = new URLSearchParams({
      limit: '100',
      ...rangeQuery(state.reportRange, status.businessDate),
    });
    const data = await request(`/reports?${query.toString()}`);
    state.reports = data.reports || [];
    renderReports();
  } catch (error) {
    if (error?.status !== 401) renderError(els.reportList, error, 'reports');
  } finally {
    state.loading.reports = false;
  }
}

function renderReports() {
  $$('.seg', els.reportFilters).forEach((button) => {
    const active = button.dataset.reportRange === state.reportRange;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const reports = state.reports || [];
  const businessDate = state.reportStatus?.businessDate;
  els.reportsSub.textContent = reports.length
    ? `${fmtInt(reports.length)} reporte${reports.length === 1 ? '' : 's'} recibido${reports.length === 1 ? '' : 's'}`
    : 'Conteos sellados por fecha';

  if (!reports.length) {
    els.reportList.innerHTML = `
      <div class="empty-state">
        <span class="emoji">🧾</span>
        <h3>Sin reportes en este periodo</h3>
        <p>Los conteos que sellen los empleados aparecerán aquí con su fecha, sello y botón de WhatsApp.</p>
      </div>`;
    return;
  }

  const groups = new Map();
  reports.forEach((report) => {
    if (!groups.has(report.businessDate)) groups.set(report.businessDate, []);
    groups.get(report.businessDate).push(report);
  });

  els.reportList.innerHTML = [...groups.entries()]
    .map(([date, items]) => `
      <div class="report-date-group">
        <div class="report-date-head">
          <span>${date === businessDate ? 'Hoy · ' : ''}${escapeHtml(formatBusinessDate(date))}</span>
          <small>${fmtInt(items.length)} reporte${items.length === 1 ? '' : 's'}</small>
        </div>
        ${items.map((report) => reportCardHtml(report, { showEmployee: true })).join('')}
      </div>`)
    .join('');
}

/* ----------------------- Detalle, sello y WhatsApp ------------------------ */

function buildReportText(report) {
  const meta = REPORT_TYPES[report.type] || { label: report.type };
  const items = report.items || [];
  const totalQty = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const totalWaste = items.reduce((sum, item) => sum + Number(item.wasteQuantity || 0), 0);
  const lines = [
    '*AlohaWin · Reporte de inventario*',
    `Sucursal: ${report.location?.name || '—'}`,
    `Fecha: ${formatBusinessDate(report.businessDate)} (${report.businessDate})`,
    `Tipo: ${meta.label}`,
    `Empleado: ${report.employee?.fullName || '—'}`,
    `Sellado: ${formatDateTime(report.sealedAt)}`,
    `Folio: ${String(report.id || '').slice(0, 8).toUpperCase()}`,
    '',
    '*Productos*',
  ];

  items.forEach((item) => {
    const unit = item.unitLabel ? ` ${item.unitLabel}` : '';
    const waste =
      Number(item.wasteQuantity) > 0 ? ` · merma ${fmtQty(item.wasteQuantity)}` : '';
    lines.push(`• ${item.name}: ${fmtQty(item.quantity)}${unit}${waste}`);
  });

  lines.push('', `Total unidades: ${fmtQty(totalQty)}`);
  if (totalWaste > 0) lines.push(`Merma total: ${fmtQty(totalWaste)}`);
  if (report.invoiceRef) lines.push(`Factura/remisión: ${report.invoiceRef}`);
  if (report.notes) lines.push('', `Notas: ${report.notes}`);
  lines.push('', `Sello: ${String(report.contentHash || '').slice(0, 16)}…`);
  return lines.join('\n');
}

function whatsappUrl(recipient, text) {
  const digits = String(recipient?.waPhone || recipient?.phone || '').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

async function openReportDetail(reportId, { justSealed = false } = {}) {
  openSheet(
    justSealed ? 'Reporte sellado' : 'Reporte',
    'Leyendo el detalle…',
    `<div class="empty-state small"><span class="emoji">⏳</span><p>Cargando reporte…</p></div>`,
  );

  let report;
  let recipients = [];
  try {
    report = await request(`/reports/${reportId}`);
    const recipientsQuery = report.location?.id
      ? `?locationId=${encodeURIComponent(report.location.id)}`
      : '';
    const recipientsResponse = await request(`/whatsapp/recipients${recipientsQuery}`).catch(
      (error) => {
        if (error?.status === 401) throw error;
        return { recipients: [] };
      },
    );
    recipients = recipientsResponse.recipients || [];
  } catch (error) {
    if (error?.status === 401) return;
    closeSheet();
    toast(friendlyError(error));
    return;
  }

  const meta = REPORT_TYPES[report.type] || { label: report.type, icon: '📋' };
  const canVerify = state.session?.user?.role === 'MANAGER';
  const text = buildReportText(report);
  state.activeReport = { report, recipients, text };
  const items = report.items || [];
  const totalQty = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const totalWaste = items.reduce((sum, item) => sum + Number(item.wasteQuantity || 0), 0);

  const recipientBlock = recipients.length
    ? `
      ${
        recipients.length > 1
          ? `<label class="field">
              <span>¿A qué gerente?</span>
              <select class="input" id="wa-recipient">
                ${recipients
                  .map(
                    (recipient, index) =>
                      `<option value="${index}">${escapeHtml(recipient.fullName)} · ${escapeHtml(recipient.phone)}</option>`,
                  )
                  .join('')}
              </select>
            </label>`
          : ''
      }
      <a class="btn btn-whatsapp btn-block" id="wa-send" href="${escapeHtml(
        whatsappUrl(recipients[0], text),
      )}" target="_blank" rel="noopener">
        <svg><use href="#i-whatsapp"/></svg>
        <span>Abrir WhatsApp de ${escapeHtml(recipients[0].fullName)}</span>
      </a>
      <p class="form-hint" id="wa-hint">Se abrirá WhatsApp con el mensaje ya escrito; solo pulsa enviar.</p>`
    : `<p class="wa-warning">El gerente aún no tiene un número de WhatsApp configurado. Pídele que lo agregue en <strong>Mi cuenta</strong>.</p>`;

  const body = `
    ${
      justSealed
        ? `<div class="sealed-banner">
            <span>✓</span>
            <div>
              <strong>Reporte sellado y guardado en el servidor</strong>
              <small>${escapeHtml(formatDateTime(report.sealedAt))}</small>
            </div>
          </div>`
        : ''
    }
    <div class="detail-meta-grid">
      <div><span>Sucursal</span><strong>${escapeHtml(report.location?.name || '—')}</strong></div>
      <div><span>Fecha</span><strong>${escapeHtml(formatBusinessDate(report.businessDate))}</strong></div>
      <div><span>Empleado</span><strong>${escapeHtml(report.employee?.fullName || '—')}</strong></div>
      <div><span>Sellado</span><strong>${escapeHtml(formatDateTime(report.sealedAt) || '—')}</strong></div>
      <div><span>Estado</span><span>${statusPill(report.status, REPORT_STATUS)}</span></div>
      <div><span>Folio</span><strong>${escapeHtml(String(report.id || '').slice(0, 8).toUpperCase())}</strong></div>
    </div>

    <div class="whatsapp-panel">
      <div class="whatsapp-panel-head">
        <span class="whatsapp-icon"><svg><use href="#i-whatsapp"/></svg></span>
        <div>
          <strong>Enviar por WhatsApp</strong>
          <span>El reporte va escrito y listo para enviar.</span>
        </div>
      </div>
      ${recipientBlock}
      <button class="btn btn-ghost btn-block" type="button" id="copy-report">Copiar texto del reporte</button>
    </div>

    <div class="divider"></div>
    <div class="section-mini-head">
      <h3 class="mini-title">Productos (${fmtInt(items.length)})</h3>
      <span>${fmtQty(totalQty)} unidades${totalWaste > 0 ? ` · ${fmtQty(totalWaste)} merma` : ''}</span>
    </div>
    <div class="detail-items">
      ${items
        .map(
          (item) => `
          <div class="detail-item">
            <div class="detail-item-main">
              <strong>${escapeHtml(item.name)}</strong>
              <span>${escapeHtml(item.sku)}${item.note ? ` · ${escapeHtml(item.note)}` : ''}</span>
            </div>
            <div class="detail-item-qty">
              <strong>${fmtQty(item.quantity)}</strong>
              <span>${escapeHtml(item.unitLabel || 'unidad')}</span>
              ${Number(item.wasteQuantity) > 0 ? `<small>Merma ${fmtQty(item.wasteQuantity)}</small>` : ''}
            </div>
          </div>`,
        )
        .join('')}
    </div>
    ${report.notes ? `<div class="detail-notes"><span>Notas</span><p>${escapeHtml(report.notes)}</p></div>` : ''}
    ${report.invoiceRef ? `<div class="detail-notes"><span>Factura / remisión</span><p>${escapeHtml(report.invoiceRef)}</p></div>` : ''}

    <div class="seal-box">
      <div class="seal-head">
        <div>
          <span>Sello de integridad</span>
          <strong>${escapeHtml(report.signatureAlg || 'Ed25519')}</strong>
        </div>
        ${
          canVerify
            ? `<button class="btn btn-soft btn-small" type="button" id="verify-report">Verificar sello</button>`
            : ''
        }
      </div>
      <code class="hash-code">${escapeHtml(report.contentHash || '—')}</code>
      <div id="verify-result" class="verify-result" hidden></div>
    </div>`;

  openSheet(
    justSealed ? 'Reporte sellado' : `Reporte de ${meta.label.toLowerCase()}`,
    `${formatBusinessDate(report.businessDate)} · ${report.employee?.fullName || 'Empleado'}`,
    body,
  );

  $('#wa-recipient')?.addEventListener('change', (event) => {
    const index = Number(event.target.value) || 0;
    const recipient = recipients[index] || recipients[0];
    const link = $('#wa-send');
    if (!link || !recipient) return;
    link.href = whatsappUrl(recipient, text);
    const label = link.querySelector('span');
    if (label) label.textContent = `Abrir WhatsApp de ${recipient.fullName}`;
  });

  $('#copy-report')?.addEventListener('click', async () => {
    const ok = await copyText(text);
    toast(ok ? 'Texto del reporte copiado.' : 'No se pudo copiar. Intenta de nuevo.');
  });

  $('#verify-report')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const box = $('#verify-result');
    if (!box) return;
    button.disabled = true;
    button.textContent = 'Verificando…';
    try {
      const result = await request(`/reports/${report.id}/verify`);
      box.hidden = false;
      box.className = `verify-result ${result.valid ? 'is-valid' : 'is-invalid'}`;
      box.innerHTML = result.valid
        ? `<strong>✓ Sello válido</strong><span>El contenido coincide con el hash y la firma es auténtica.</span>`
        : `<strong>⚠ Sello no válido</strong><span>Hash: ${
            result.contentHashMatches ? 'coincide' : 'no coincide'
          } · Firma: ${result.signatureValid ? 'válida' : 'no válida'}.</span>`;
    } catch (error) {
      if (error?.status === 401) return;
      box.hidden = false;
      box.className = 'verify-result is-invalid';
      box.innerHTML = `<strong>No se pudo verificar</strong><span>${escapeHtml(friendlyError(error))}</span>`;
    } finally {
      button.disabled = false;
      button.textContent = 'Verificar sello';
    }
  });
}

/* ---------------------------- Instalación y SW ---------------------------- */

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isiOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function maybeShowInstallBanner() {
  if (!els.installBanner || isStandalone() || state.installDismissed) return;
  els.installBanner.hidden = false;
}

function openInstallGuide() {
  const ios = isiOS();
  openSheet(
    'Instalar AlohaWin',
    'Úsala como app, sin pasar por una tienda',
    `
    <div class="install-guide">
      <img src="icons/icon-192.png" alt="" width="54" height="54" />
      <div>
        <strong>En tu iPhone</strong>
        <span>${ios ? 'Safari · Añadir a pantalla de inicio' : 'Chrome · Instalar aplicación'}</span>
      </div>
    </div>
    ${
      ios
        ? `<ol class="install-steps">
            <li>Abre esta página en <strong>Safari</strong>, no dentro de otra app.</li>
            <li>Toca el botón <strong>Compartir</strong> <span class="install-share">↑</span> en la barra inferior.</li>
            <li>Desliza y elige <strong>Añadir a pantalla de inicio</strong>.</li>
            <li>Toca <strong>Añadir</strong>. El ícono de AlohaWin quedará en tu iPhone.</li>
          </ol>
          <p class="install-note">Los reportes sellados se comparten por <strong>WhatsApp</strong> con el botón del detalle. Instalar la PWA requiere abrir la página por HTTPS en Safari.</p>`
        : `<ol class="install-steps">
            <li>Abre esta página en <strong>Chrome</strong> o Edge.</li>
            <li>Toca el menú <strong>⋮</strong> del navegador.</li>
            <li>Elige <strong>Instalar aplicación</strong> o <strong>Añadir a pantalla de inicio</strong>.</li>
            <li>Confirma. AlohaWin se abrirá como app independiente.</li>
          </ol>
          <p class="install-note">Los reportes sellados se comparten por <strong>WhatsApp</strong> con el botón del detalle. Instálala en la PC central o por HTTPS en el celular.</p>`
    }`,
  );
}

function setupInstall() {
  try {
    state.installDismissed = localStorage.getItem(STORAGE_KEYS.installDismissed) === 'true';
  } catch {
    state.installDismissed = false;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.installPrompt = event;
    maybeShowInstallBanner();
  });

  window.addEventListener('appinstalled', () => {
    state.installPrompt = null;
    els.installBanner.hidden = true;
    toast('AlohaWin instalada.');
  });

  els.installOpen?.addEventListener('click', async () => {
    if (state.installPrompt) {
      state.installPrompt.prompt();
      try {
        await state.installPrompt.userChoice;
      } catch {
        /* el usuario canceló */
      }
      state.installPrompt = null;
      els.installBanner.hidden = true;
      return;
    }
    openInstallGuide();
  });

  els.installDismiss?.addEventListener('click', () => {
    els.installBanner.hidden = true;
    state.installDismissed = true;
    try {
      localStorage.setItem(STORAGE_KEYS.installDismissed, 'true');
    } catch {
      /* sin almacenamiento */
    }
  });

  window.setTimeout(() => {
    if (isStandalone()) return;
    maybeShowInstallBanner();
  }, 4000);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const secure =
    window.location.protocol === 'https:' ||
    ['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname);
  if (!secure) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* la app sigue funcionando sin caché */
    });
  });
}

/* -------------------------------- Eventos -------------------------------- */

function configureServer() {
  const value = window.prompt(
    'Dirección de la API. Ejemplo: https://api.tudominio.com/v1\nDéjala vacía para usar la detección automática.',
    API_BASE,
  );
  if (value === null) return;
  const trimmed = value.trim();
  if (!trimmed) {
    try {
      localStorage.removeItem(STORAGE_KEYS.api);
    } catch {
      /* sin almacenamiento */
    }
    API_BASE = resolveApiBase();
  } else {
    API_BASE = normalizeBase(trimmed);
    try {
      localStorage.setItem(STORAGE_KEYS.api, API_BASE);
    } catch {
      /* sin almacenamiento */
    }
  }
  updateLoginApi();
  toast('Servidor guardado. Vuelve a iniciar sesión.');
}

function bindEvents() {
  els.loginForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const username = els.loginUsername.value.trim().toLowerCase();
    const password = els.loginPassword.value;
    if (!username || !password) {
      els.loginError.textContent = 'Escribe tu usuario y contraseña.';
      els.loginError.hidden = false;
      return;
    }
    login(username, password);
  });

  els.togglePassword?.addEventListener('click', () => {
    const show = els.loginPassword.type === 'password';
    els.loginPassword.type = show ? 'text' : 'password';
    els.togglePassword.textContent = show ? 'Ocultar' : 'Ver';
    els.togglePassword.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
    els.loginPassword.focus();
  });

  els.loginApi?.addEventListener('click', configureServer);
  els.loginInstall?.addEventListener('click', openInstallGuide);
  els.sheetClose?.addEventListener('click', closeSheet);
  els.modalClose?.addEventListener('click', closeModal);

  els.sheetOverlay?.addEventListener('click', (event) => {
    if (event.target === els.sheetOverlay) closeSheet();
  });
  els.modalOverlay?.addEventListener('click', (event) => {
    if (event.target === els.modalOverlay) closeModal();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!els.sheetOverlay.hidden) closeSheet();
    else if (!els.modalOverlay.hidden) closeModal();
  });

  els.refreshBtn?.addEventListener('click', () => {
    state.dashboard = null;
    state.catalog = null;
    loadHome();
    toast('Actualizando…');
  });

  els.alertsRefresh?.addEventListener('click', () => loadAlerts());
  els.addProduct?.addEventListener('click', () => openProductSheet(null));
  els.addUser?.addEventListener('click', () => openUserSheet(null));
  els.avatarBtn?.addEventListener('click', () => openAccountSheet());
  els.countAvatarBtn?.addEventListener('click', () => openAccountSheet());
  els.homeAlert?.addEventListener('click', () => go('alerts'));
  els.reportsRefresh?.addEventListener('click', () => loadReports());
  els.countRefresh?.addEventListener('click', () => {
    state.reportStatus = null;
    loadCountStatus();
  });
  els.historyRefresh?.addEventListener('click', () => loadHistory());

  els.productSearch?.addEventListener('input', (event) => {
    state.search = event.target.value;
    renderInventory();
  });

  document.addEventListener('click', (event) => {
    const target = event.target;

    const goButton = target.closest('[data-go]');
    if (goButton) {
      go(goButton.dataset.go);
      return;
    }

    const tab = target.closest('[data-tab]');
    if (tab) {
      go(tab.dataset.tab);
      return;
    }

    const category = target.closest('[data-category-id]');
    if (category) {
      state.selectedCategory = category.dataset.categoryId;
      renderInventory();
      return;
    }

    const filter = target.closest('[data-alert-filter]');
    if (filter) {
      state.alertFilter = filter.dataset.alertFilter;
      loadAlerts();
      return;
    }

    const alertAction = target.closest('[data-alert-action]');
    if (alertAction) {
      handleAlertAction(alertAction.dataset.alertAction, alertAction.dataset.alertId);
      return;
    }

    const reportRange = target.closest('[data-report-range]');
    if (reportRange) {
      state.reportRange = reportRange.dataset.reportRange;
      loadReports();
      return;
    }

    const historyRange = target.closest('[data-history-range]');
    if (historyRange) {
      state.historyRange = historyRange.dataset.historyRange;
      loadHistory();
      return;
    }

    const countType = target.closest('button[data-count-type]');
    if (countType) {
      openCountSheet(countType.dataset.countType);
      return;
    }

    const reportCard = target.closest('[data-report-id]');
    if (reportCard) {
      openReportDetail(reportCard.dataset.reportId);
      return;
    }

    const product = target.closest('[data-product-id]');
    if (product) {
      openProductSheet(product.dataset.productId);
      return;
    }

    const user = target.closest('[data-user-id]');
    if (user) {
      openUserSheet(user.dataset.userId);
      return;
    }

    const info = target.closest('[data-info]');
    if (info) {
      openCalculationInfo();
      return;
    }

    const retry = target.closest('[data-retry]');
    if (retry) {
      const screen = retry.dataset.retry;
      if (screen === 'home') loadHome();
      else if (screen === 'inventory') loadInventory(true);
      else if (screen === 'alerts') loadAlerts();
      else if (screen === 'team') loadTeam();
      else if (screen === 'reports') loadReports();
      else if (screen === 'count') loadCountStatus();
      else if (screen === 'history') loadHistory();
    }
  });

  window.addEventListener('online', () => {
    toast('Conexión restablecida.');
    loadScreen(state.screen);
  });
  window.addEventListener('offline', () => {
    toast('Sin conexión. Los datos pueden estar desactualizados.');
  });
}

function openCalculationInfo() {
  openInfoModal({
    title: '¿Cómo lo calculamos?',
    subtitle: 'Sin POS: la venta es una estimación de consumo',
    html: `
      <p>El sistema compara el <strong>cierre de ayer</strong> con la <strong>apertura de hoy</strong>. La diferencia es el descuadre de inventario.</p>
      <span class="formula">ventas estimadas = apertura + entradas − cierre − mermas</span>
      <p>Si abres y cierras el mismo día, todavía no hay base para estimar ventas: primero debe cerrar el día anterior.</p>
      <p><strong>Días de cobertura</strong> = stock actual ÷ promedio de ventas diarias de los últimos 14 días.</p>
      <p><strong>Alertas:</strong> CRÍTICA y ALTA se envían por WhatsApp al Jefe; todas quedan en la bandeja de la app.</p>`,
  });
}

/* -------------------------------- Arranque -------------------------------- */

async function boot() {
  updateLoginApi();
  bindEvents();
  setupInstall();
  registerServiceWorker();

  if (!state.session) {
    showLogin();
    return;
  }

  if (state.session.user) enterApp(state.session.user);

  try {
    const me = await request('/me');
    updateSessionUser(me);
    enterApp(me);
    if (me.mustChangePassword) {
      toast('Debes cambiar tu contraseña temporal.');
      window.setTimeout(() => openAccountSheet(true), 400);
    }
    await go(initialScreen());
  } catch (error) {
    if (error?.status === 401) {
      showLogin();
      return;
    }
    if (state.session?.user) {
      enterApp(state.session.user);
      toast(friendlyError(error));
      await go(initialScreen());
    } else {
      showLogin();
    }
  }
}

boot();
