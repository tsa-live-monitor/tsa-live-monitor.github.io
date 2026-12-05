const DIRECT_API_BASE = 'https://api-hust.khaothi.online/my/apiv1';
const KEYCLOAK_TOKEN_URL = 'https://keycloak.khaothi.online/realms/xcbt-my-hust/protocol/openid-connect/token';
const KEYCLOAK_CLIENT_ID = 'xcbt-student-portal';

const STORAGE_KEYS = {
  token: 'tsa_monitor_token',
  refreshToken: 'tsa_monitor_refresh_token',
  pinned: 'tsa_monitor_pinned_ids',
  interval: 'tsa_monitor_interval_ms',
  sound: 'tsa_monitor_sound',
  notify: 'tsa_monitor_notify',
  autoRedirect: 'tsa_monitor_auto_redirect',
  reauthFlag: 'tsa_reauth_required',
  theme: 'tsa_monitor_theme',
};

function getSavedPinned() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.pinned) || '[]');
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function getSavedIntervalMs() {
  const raw = localStorage.getItem(STORAGE_KEYS.interval);
  if (raw === null) return 5000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.min(2147483647, n) : 5000;
}

const state = {
  hasLocalBackend: false,
  token: localStorage.getItem(STORAGE_KEYS.token) || '',
  refreshToken: localStorage.getItem(STORAGE_KEYS.refreshToken) || '',
  pinned: getSavedPinned(),
  intervalMs: getSavedIntervalMs(),
  soundEnabled: localStorage.getItem(STORAGE_KEYS.sound) !== 'false',
  notifyEnabled: localStorage.getItem(STORAGE_KEYS.notify) !== 'false',
  autoRedirect: localStorage.getItem(STORAGE_KEYS.autoRedirect) !== 'false',
  showAllExams: false,
  examId: '',
  paused: false,
  filter: 'all',
  search: '',
  sort: 'default',
  sites: [],
  prevById: new Map(),
  deltas: new Map(),
  rowNodes: new Map(),
  lastUpdatedAt: null,
  nextPollAt: null,
  pollTimer: null,
  isFetching: false,
  refreshingPromise: null,
  logs: [],
};

const el = (id) => document.getElementById(id);

function syncThemeBtn() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  el('themeBtn').textContent = dark ? '☀️ Sáng' : '🌙 Tối';
}

function openAuthModal() {
  el('authModal').classList.remove('hidden');
}

function closeAuthModal() {
  el('authModal').classList.add('hidden');
}

function normalizeToken(raw) {
  const s = (raw || '').trim();
  if (!s) return '';
  return s.toLowerCase().startsWith('bearer ') ? s.slice(7).trim() : s;
}

function decodeJwt(jwt) {
  try {
    const parts = jwt.split('.');
    if (parts.length !== 3) return null;
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const json = decodeURIComponent(
      atob(b64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function formatDuration(seconds) {
  if (seconds <= 0) return '0s';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function playAlertChime() {
  if (!state.soundEnabled) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const notes = [659.25, 880, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.11;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  } catch {
    // Ignore audio context autoplay restrictions until user interaction
  }
}

function sendWebNotification(title, body) {
  if (state.notifyEnabled && 'Notification' in window && Notification.permission === 'granted') {
    new Notification(title, { body });
  }
}

function updateNotifyBtn() {
  const btn = el('notifyBtn');
  if (!('Notification' in window)) {
    btn.textContent = 'Thông báo: Không hỗ trợ';
    btn.classList.remove('btn-active');
    btn.disabled = true;
    return;
  }
  const perm = Notification.permission;
  if (perm === 'denied') {
    btn.textContent = 'Thông báo: Bị chặn';
    btn.classList.remove('btn-active');
  } else if (perm === 'granted' && state.notifyEnabled) {
    btn.textContent = 'Thông báo: Đang bật';
    btn.classList.add('btn-active');
  } else {
    btn.textContent = 'Thông báo: Tắt';
    btn.classList.remove('btn-active');
  }
}

function addLog(message, type = 'info') {
  const now = new Date().toLocaleTimeString('vi-VN', { hour12: false });
  state.logs.unshift({ time: now, message, type });
  if (state.logs.length > 80) state.logs.length = 80;
  renderLogs();
}

function renderLogs() {
  const box = el('activityLog');
  if (state.logs.length === 0) {
    box.innerHTML = '<div class="log-item" style="color: var(--text-muted);">Chưa có biến động nào được ghi nhận trong phiên này.</div>';
    return;
  }
  box.innerHTML = state.logs
    .map((item) => {
      const badge =
        item.type === 'up'
          ? '<span class="badge badge-green">Mở chỗ</span>'
          : item.type === 'down'
          ? '<span class="badge badge-red">Giảm chỗ</span>'
          : '<span class="badge badge-blue">Hệ thống</span>';
      return `<div class="log-item"><span class="log-time">${item.time}</span>${badge}<span>${escapeHtml(item.message)}</span></div>`;
    })
    .join('');
}

function showError(msg) {
  const banner = el('errorBanner');
  if (!msg) {
    banner.classList.remove('show');
    banner.textContent = '';
    return;
  }
  banner.textContent = msg;
  banner.classList.add('show');
}

function showNotifyNotice(msg) {
  const banner = el('notifyBanner');
  const text = el('notifyBannerText');
  if (!msg) {
    banner.classList.remove('show');
    text.textContent = '';
    return;
  }
  text.textContent = msg;
  banner.classList.add('show');
}

function isLoggedIn() {
  return isJwtValid(state.token, 0) || isJwtValid(state.refreshToken, 10);
}

function syncAuthActionButton() {
  const btn = el('authActionBtn');
  if (!btn) return;
  if (isLoggedIn()) {
    btn.textContent = 'Đăng xuất & Xóa Token';
    btn.className = 'btn btn-danger';
  } else {
    btn.textContent = 'Đăng nhập TSA';
    btn.className = 'btn btn-primary';
  }
}

function logoutAndClearToken() {
  state.token = '';
  state.refreshToken = '';
  state.sites = [];
  state.prevById.clear();
  state.deltas.clear();
  localStorage.removeItem(STORAGE_KEYS.token);
  localStorage.removeItem(STORAGE_KEYS.refreshToken);
  el('tokenInput').value = '';
  el('refreshInput').value = '';
  updateTokenUI();
  updateLivePill('error', 'Đã đăng xuất');
  if (state.pollTimer) clearTimeout(state.pollTimer);
  state.nextPollAt = null;
  closeAuthModal();
  renderAll();
}

function updateTokenUI() {
  const badge = el('tokenStatusBadge');
  const userText = el('tokenUserText');
  const countdown = el('tokenCountdown');
  syncAuthActionButton();

  if (!state.token) {
    badge.className = 'badge badge-gray';
    badge.textContent = 'Chưa có Token';
    userText.textContent = '';
    countdown.textContent = '';
    return;
  }

  const payload = decodeJwt(state.token);
  if (!payload) {
    badge.className = 'badge badge-red';
    badge.textContent = 'Token không hợp lệ';
    userText.textContent = '';
    countdown.textContent = '';
    return;
  }

  const email = payload.email || payload.preferred_username || '';
  userText.textContent = email ? `Tài khoản: ${email}` : '';

  const nowSec = Math.floor(Date.now() / 1000);
  const left = (payload.exp || 0) - nowSec;

  if (left <= 0) {
    badge.className = 'badge badge-red';
    badge.textContent = 'Token đã hết hạn';
    countdown.textContent = 'Hết hạn (cần cập nhật token mới)';
    countdown.style.color = 'var(--red)';
  } else if (left < 300) {
    badge.className = 'badge badge-amber';
    badge.textContent = 'Sắp hết hạn';
    countdown.textContent = `Còn ${formatDuration(left)}`;
    countdown.style.color = 'var(--amber)';
  } else {
    badge.className = 'badge badge-green';
    badge.textContent = 'Token hợp lệ';
    countdown.textContent = `Còn ${formatDuration(left)}`;
    countdown.style.color = 'var(--green)';
  }
}

function updateLivePill(mode, text) {
  const dot = el('liveDot');
  dot.className = 'dot' + (mode ? ` ${mode}` : '');
  el('liveStatusText').textContent = text;
}

async function detectBackend() {
  try {
    const resp = await fetch('./api/har-token', { cache: 'no-store' });
    const ctype = resp.headers.get('content-type') || '';
    if (resp.ok && ctype.includes('application/json')) {
      state.hasLocalBackend = true;
      el('loadHarBtn').classList.remove('hidden');
      el('modeBadge').textContent = 'Chế độ: Local Proxy (server.py)';
      return;
    }
  } catch {}
  state.hasLocalBackend = false;
  el('modeBadge').textContent = 'Chế độ: Static Web (Trực tiếp qua CORS)';
}

async function tryRefreshToken() {
  if (!state.refreshToken) return false;
  if (state.refreshingPromise) return state.refreshingPromise;

  state.refreshingPromise = (async () => {
    try {
      let resp;
      if (state.hasLocalBackend) {
        resp = await fetch('./api/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: state.refreshToken }),
        });
      } else {
        const body = new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: KEYCLOAK_CLIENT_ID,
          refresh_token: state.refreshToken,
        });
        resp = await fetch(KEYCLOAK_TOKEN_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        });
      }
      if (!resp.ok) return false;
      const data = await resp.json();
      if (data.access_token) {
        state.token = data.access_token;
        localStorage.setItem(STORAGE_KEYS.token, state.token);
        el('tokenInput').value = state.token;
        if (data.refresh_token) {
          state.refreshToken = data.refresh_token;
          localStorage.setItem(STORAGE_KEYS.refreshToken, state.refreshToken);
          el('refreshInput').value = state.refreshToken;
        }
        updateTokenUI();
        addLog('Đã tự động gia hạn Access Token bằng Refresh Token.');
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      state.refreshingPromise = null;
    }
  })();

  return state.refreshingPromise;
}

function buildEndpointUrl(endpoint, params = {}) {
  const qs = new URLSearchParams(params).toString();
  if (state.hasLocalBackend) {
    if (endpoint === 'exams') return `./api/exams?${qs}`;
    if (endpoint === 'test-sites') return `./api/test-sites?${qs}`;
  } else {
    if (endpoint === 'exams') return `${DIRECT_API_BASE}/exams/list?${qs}`;
    if (endpoint === 'test-sites') return `${DIRECT_API_BASE}/exam-plan/get-test-sites?${qs}`;
  }
  throw new Error(`Unknown endpoint: ${endpoint}`);
}

async function apiGet(endpoint, params = {}) {
  const url = buildEndpointUrl(endpoint, params);
  const payload = decodeJwt(state.token);
  if (payload && payload.exp) {
    const left = payload.exp - Math.floor(Date.now() / 1000);
    if (left < 90 && state.refreshToken) {
      await tryRefreshToken();
    }
  }

  let resp = await fetch(url, {
    headers: {
      Accept: 'application/json, text/plain, */*',
      Authorization: `Bearer ${state.token}`,
    },
  });

  if (resp.status === 401 && state.refreshToken) {
    const ok = await tryRefreshToken();
    if (ok) {
      resp = await fetch(url, {
        headers: {
          Accept: 'application/json, text/plain, */*',
          Authorization: `Bearer ${state.token}`,
        },
      });
    }
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = data.message || `HTTP ${resp.status}`;
    const err = new Error(msg);
    err.status = resp.status;
    throw err;
  }
  return data;
}

function parseExamTime(val) {
  if (!val) return 0;
  const ts = Date.parse(String(val).replace(' ', 'T') + '+07:00');
  return Number.isFinite(ts) ? ts : 0;
}

function isMockExam(ex) {
  return Number(ex.type) === 3 || /thi\s*thử/i.test(ex.name || '');
}

function isRegOpen(ex, nowMs) {
  const start = parseExamTime(ex.start_register_at);
  const end = parseExamTime(ex.end_register_at);
  return start > 0 && end > 0 && start <= nowMs && nowMs <= end;
}

function sortExamsLatestFirst(exams) {
  const nowMs = Date.now();
  return [...exams].sort((a, b) => {
    const aOfficial = isMockExam(a) ? 0 : 1;
    const bOfficial = isMockExam(b) ? 0 : 1;
    if (aOfficial !== bOfficial) return bOfficial - aOfficial;

    const aOpen = isRegOpen(a, nowMs) ? 1 : 0;
    const bOpen = isRegOpen(b, nowMs) ? 1 : 0;
    if (aOpen !== bOpen) return bOpen - aOpen;

    const aReg = parseExamTime(a.start_register_at);
    const bReg = parseExamTime(b.start_register_at);
    if (aReg !== bReg) return bReg - aReg;

    const aStart = parseExamTime(a.start_at);
    const bStart = parseExamTime(b.start_at);
    if (aStart !== bStart) return bStart - aStart;

    return Number(b.id || 0) - Number(a.id || 0);
  });
}

async function loadExams(forceLatest = true) {
  if (!state.token) return;
  try {
    const res = await apiGet('exams', { getAllExam: state.showAllExams ? 'true' : 'false' });
    const rawExams = res?.data?.exams || [];
    const select = el('examSelect');
    if (rawExams.length === 0) {
      select.innerHTML = '<option value="">Không có kỳ thi nào khả dụng</option>';
      state.examId = '';
      return;
    }

    const exams = sortExamsLatestFirst(rawExams);
    const current = state.examId;
    select.innerHTML = exams
      .map((ex, idx) => {
        const safeId = escapeHtml(ex.id);
        return `<option value="${safeId}">${escapeHtml(ex.name)}${idx === 0 ? ' (Mới nhất)' : ''} (ID: ${safeId})</option>`;
      })
      .join('');

    const hasCurrent = !forceLatest && current && exams.some((e) => String(e.id) === String(current));
    const chosen = hasCurrent ? exams.find((e) => String(e.id) === String(current)) : exams[0];
    select.value = String(chosen.id);
    state.examId = String(chosen.id);
  } catch {
    // Keep current exam selection if exams/list fails
  }
}

function isJwtValid(jwt, bufferSec = 10) {
  if (!jwt) return false;
  const p = decodeJwt(jwt);
  if (!p || !p.exp) return false;
  return p.exp > Math.floor(Date.now() / 1000) + bufferSec;
}

function redirectToLogin(reason = 'expired') {
  if (state.pollTimer) clearTimeout(state.pollTimer);
  state.token = '';
  state.refreshToken = '';
  localStorage.removeItem(STORAGE_KEYS.token);
  localStorage.removeItem(STORAGE_KEYS.refreshToken);
  sessionStorage.setItem(STORAGE_KEYS.reauthFlag, '1');
  window.location.replace(`./login.html?reason=${encodeURIComponent(reason)}`);
}

async function fetchSites() {
  if (!state.token) {
    if (state.autoRedirect) {
      redirectToLogin('missing');
      return;
    }
    updateLivePill('error', 'Thiếu Token');
    openAuthModal();
    return;
  }
  if (!state.examId) {
    await loadExams(true);
    if (!state.examId) {
      updateLivePill('error', 'Không có kỳ thi');
      showError('Chưa có kỳ thi nào đang mở để theo dõi.');
      return;
    }
  }
  if (state.isFetching) return;
  state.isFetching = true;

  try {
    const res = await apiGet('test-sites', { exam_id: state.examId });
    const list = res?.data?.test_sites || [];
    const newDeltas = new Map();
    const alerts = [];

    if (state.prevById.size > 0) {
      for (const site of list) {
        const prev = state.prevById.get(site.id);
        if (!prev) continue;
        const diffAvail = Number(site.available) - Number(prev.available);
        if (diffAvail !== 0) {
          newDeltas.set(site.id, diffAvail);
          const sign = diffAvail > 0 ? `+${diffAvail}` : `${diffAvail}`;
          addLog(
            `${site.name}: chỗ trống ${prev.available} → ${site.available} (${sign})`,
            diffAvail > 0 ? 'up' : 'down'
          );
          if (diffAvail > 0 && (state.pinned.has(site.id) || Number(prev.available) === 0)) {
            alerts.push(`${site.name}: vừa mở thêm ${diffAvail} chỗ (còn ${site.available})`);
          }
        }
      }
    }

    state.deltas = newDeltas;
    state.sites = list;
    state.prevById = new Map(list.map((s) => [s.id, s]));
    state.lastUpdatedAt = new Date();

    if (alerts.length > 0) {
      playAlertChime();
      sendWebNotification('TSA Live Monitor — Có chỗ trống!', alerts.join('\n'));
    }

    showError('');
    updateLivePill(state.paused ? 'paused' : 'live', state.paused ? 'Đang tạm dừng' : 'Đang cập nhật live');
    el('lastUpdateText').textContent = `Cập nhật gần nhất: ${state.lastUpdatedAt.toLocaleTimeString('vi-VN', { hour12: false })}`;
    renderAll();
  } catch (err) {
    updateLivePill('error', `Lỗi (${err.status || 'Mạng'})`);
    if (err.status === 401) {
      if (state.autoRedirect) {
        redirectToLogin('expired');
        return;
      }
      showError('Token đã hết hạn hoặc không hợp lệ (401 Unauthorized). Vui lòng đăng nhập lại hoặc nạp Token mới.');
      openAuthModal();
    } else {
      showError(`Không thể tải dữ liệu từ API: ${err.message}`);
    }
  } finally {
    state.isFetching = false;
  }
}

function scheduleNextPoll() {
  if (state.pollTimer) clearTimeout(state.pollTimer);
  if (state.paused || !state.token) {
    state.nextPollAt = null;
    return;
  }
  state.nextPollAt = Date.now() + state.intervalMs;
  state.pollTimer = setTimeout(async () => {
    await fetchSites();
    scheduleNextPoll();
  }, state.intervalMs);
}

function getProgressColor(pct, available) {
  if (available <= 0 || pct >= 95) return '#f30000';
  if (pct >= 70) return '#f37b00';
  return '#00ab1d';
}

function renderKPIs() {
  const total = state.sites.length;
  const openSites = state.sites.filter((s) => Number(s.available) > 0).length;
  const totalAvail = state.sites.reduce((acc, s) => acc + Number(s.available || 0), 0);
  const totalHeld = state.sites.reduce((acc, s) => acc + Number(s.held_count || 0), 0);
  const totalPaid = state.sites.reduce((acc, s) => acc + Number(s.paid_count || 0), 0);
  const totalMax = state.sites.reduce((acc, s) => acc + Number(s.max_test_taker || 0), 0);

  el('kpiOpenSites').textContent = total ? `${openSites}` : '-';
  el('kpiTotalSites').textContent = `trên tổng số ${total} điểm thi`;
  el('kpiAvailable').textContent = total ? totalAvail.toLocaleString('vi-VN') : '-';
  el('kpiHeld').textContent = total ? totalHeld.toLocaleString('vi-VN') : '-';
  el('kpiPaid').textContent = total ? totalPaid.toLocaleString('vi-VN') : '-';
  el('kpiCapacitySub').textContent = `Tổng chỉ tiêu: ${totalMax.toLocaleString('vi-VN')}`;

  el('cntAll').textContent = total;
  el('cntOpen').textContent = openSites;
  el('cntFull').textContent = total - openSites;
  el('cntPinned').textContent = state.sites.filter((s) => state.pinned.has(s.id)).length;
}

function createSiteRow(siteId) {
  const safeId = Number(siteId) || 0;
  const tr = document.createElement('tr');
  tr.dataset.siteId = String(safeId);
  tr.innerHTML = `
    <td>
      <button type="button" class="pin-btn" data-pin-id="${safeId}" title="Ghim để nhận cảnh báo khi có chỗ trống">☆</button>
    </td>
    <td><div class="site-name"><span class="site-title"></span><span class="badge badge-amber held-badge hidden">Đang giữ chỗ</span></div></td>
    <td class="cell-status"></td>
    <td class="progress-wrap">
      <div class="progress-top"><span class="pct-label"></span><span class="pct-sub" style="color:var(--text-muted);"></span></div>
      <div class="progress-track"><div class="progress-fill"></div></div>
    </td>
    <td class="num cell-count"></td>
    <td class="num cell-paid"></td>
    <td class="num cell-held"></td>
    <td class="num cell-avail"></td>
    <td class="cell-delta"></td>
    <td class="cell-updated" style="color:var(--text-muted); font-size:0.8rem; font-variant-numeric:tabular-nums;"></td>
    <td class="cell-mobile-stats"></td>
  `;
  return tr;
}

function updateSiteRow(tr, s) {
  const max = Number(s.max_test_taker || 0);
  const count = Number(s.count_test_taker || 0);
  const avail = Number(s.available || 0);
  const paid = Number(s.paid_count || 0);
  const held = Number(s.held_count || 0);
  const pct = max > 0 ? Math.min(100, (count / max) * 100) : 100;
  const pctLabel = pct === 100 ? '100%' : `${pct.toFixed(1)}%`;
  const color = getProgressColor(pct, avail);
  const isPinned = state.pinned.has(s.id);

  const pinBtn = tr.querySelector('.pin-btn');
  pinBtn.classList.toggle('pinned', isPinned);
  pinBtn.setAttribute('aria-pressed', isPinned ? 'true' : 'false');
  pinBtn.textContent = isPinned ? '★' : '☆';

  tr.querySelector('.site-title').textContent = s.name;
  tr.querySelector('.held-badge').classList.toggle('hidden', !s.held_by_me);

  const statusCell = tr.querySelector('.cell-status');
  if (avail <= 0) {
    statusCell.innerHTML = '<span class="badge badge-red">Đã hết chỗ</span>';
  } else if (pct >= 90) {
    statusCell.innerHTML = `<span class="badge badge-orange">Sắp đầy • ${avail}</span>`;
  } else {
    statusCell.innerHTML = `<span class="badge badge-green">Còn ${avail} chỗ</span>`;
  }

  tr.querySelector('.pct-label').textContent = pctLabel;
  tr.querySelector('.pct-sub').textContent = avail > 0 ? `trống ${avail}` : 'đầy';
  const fill = tr.querySelector('.progress-fill');
  fill.style.width = `${pct}%`;
  fill.style.background = color;

  tr.querySelector('.cell-count').textContent = `${count.toLocaleString('vi-VN')} / ${max.toLocaleString('vi-VN')}`;
  tr.querySelector('.cell-paid').textContent = paid.toLocaleString('vi-VN');

  const heldCell = tr.querySelector('.cell-held');
  heldCell.textContent = held.toLocaleString('vi-VN');
  heldCell.style.color = held > 0 ? 'var(--orange)' : 'var(--text-muted)';

  const availCell = tr.querySelector('.cell-avail');
  availCell.textContent = avail.toLocaleString('vi-VN');
  availCell.style.color = avail > 0 ? 'var(--green)' : 'var(--red)';

  const delta = state.deltas.get(s.id) || 0;
  const deltaCell = tr.querySelector('.cell-delta');
  tr.classList.remove('flash-up', 'flash-down');
  if (delta > 0) {
    deltaCell.innerHTML = `<span class="delta-up">+${delta} chỗ</span>`;
    void tr.offsetWidth;
    tr.classList.add('flash-up');
  } else if (delta < 0) {
    deltaCell.innerHTML = `<span class="delta-down">${delta} chỗ</span>`;
    void tr.offsetWidth;
    tr.classList.add('flash-down');
  } else {
    deltaCell.innerHTML = '<span style="color:var(--text-muted); opacity:0.45;">—</span>';
  }

  const updatedShort = (s.updated_at || '').split(' ')[1] || s.updated_at || '-';
  const safeUpdatedShort = escapeHtml(updatedShort);
  tr.querySelector('.cell-updated').textContent = updatedShort;

  const deltaLabel = delta > 0 ? `+${delta}` : delta < 0 ? `${delta}` : '—';
  const deltaColor = delta > 0 ? 'var(--green)' : delta < 0 ? 'var(--red)' : 'var(--text-muted)';
  tr.querySelector('.cell-mobile-stats').innerHTML = `
    <div class="mobile-stat-box"><span class="mobile-stat-label">Đã ĐK / Max</span><span class="num">${count.toLocaleString('vi-VN')}/${max.toLocaleString('vi-VN')}</span></div>
    <div class="mobile-stat-box"><span class="mobile-stat-label">Đã TT / Giữ</span><span class="num">${paid.toLocaleString('vi-VN')} / <span style="color:${held > 0 ? 'var(--orange)' : 'inherit'}">${held.toLocaleString('vi-VN')}</span></span></div>
    <div class="mobile-stat-box"><span class="mobile-stat-label">Trống (${safeUpdatedShort})</span><span class="num" style="color:${avail > 0 ? 'var(--green)' : 'var(--red)'}">${avail.toLocaleString('vi-VN')}</span> <span style="color:${deltaColor}; font-weight:700;">(${deltaLabel})</span></div>
  `;
}

function renderTable() {
  const tbody = el('sitesTbody');
  if (state.sites.length === 0) {
    state.rowNodes.clear();
    tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:32px; color:var(--text-muted);">Chưa có dữ liệu điểm thi.</td></tr>';
    return;
  }

  const q = state.search.trim().toLowerCase();
  let rows = state.sites.filter((s) => {
    if (q && !s.name.toLowerCase().includes(q)) return false;
    if (state.filter === 'open') return Number(s.available) > 0;
    if (state.filter === 'full') return Number(s.available) <= 0;
    if (state.filter === 'pinned') return state.pinned.has(s.id);
    return true;
  });

  if (state.sort === 'avail_desc') {
    rows = [...rows].sort((a, b) => Number(b.available) - Number(a.available));
  } else if (state.sort === 'pct_asc') {
    const pctOf = (x) => (x.max_test_taker ? x.count_test_taker / x.max_test_taker : 1);
    rows = [...rows].sort((a, b) => pctOf(a) - pctOf(b));
  } else if (state.sort === 'held_desc') {
    rows = [...rows].sort((a, b) => Number(b.held_count) - Number(a.held_count));
  }

  if (rows.length === 0) {
    state.rowNodes.clear();
    tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:28px; color:var(--text-muted);">Không có điểm thi phù hợp bộ lọc.</td></tr>';
    return;
  }

  // Clear placeholder row if present
  if (tbody.firstElementChild && !tbody.firstElementChild.dataset.siteId) {
    tbody.innerHTML = '';
  }

  const desiredIds = rows.map((r) => String(r.id));
  const existingIds = Array.from(tbody.children).map((tr) => tr.dataset.siteId);
  const sameOrder =
    desiredIds.length === existingIds.length &&
    desiredIds.every((id, idx) => id === existingIds[idx]);

  if (sameOrder) {
    for (const site of rows) {
      const tr = state.rowNodes.get(site.id);
      if (tr) updateSiteRow(tr, site);
    }
    return;
  }

  const activeIdSet = new Set(rows.map((r) => r.id));
  for (const [id, node] of state.rowNodes.entries()) {
    if (!activeIdSet.has(id)) {
      node.remove();
      state.rowNodes.delete(id);
    }
  }

  const frag = document.createDocumentFragment();
  for (const site of rows) {
    let tr = state.rowNodes.get(site.id);
    if (!tr) {
      tr = createSiteRow(site.id);
      state.rowNodes.set(site.id, tr);
    }
    updateSiteRow(tr, site);
    frag.appendChild(tr);
  }
  tbody.appendChild(frag);
}

function renderAll() {
  renderKPIs();
  renderTable();
}

function applyTokenPair(accessToken, refreshToken) {
  const cleanAccess = normalizeToken(accessToken);
  const cleanRefresh = (refreshToken || '').trim();
  if (cleanAccess) {
    state.token = cleanAccess;
    localStorage.setItem(STORAGE_KEYS.token, cleanAccess);
    el('tokenInput').value = cleanAccess;
  }
  if (cleanRefresh) {
    state.refreshToken = cleanRefresh;
    localStorage.setItem(STORAGE_KEYS.refreshToken, cleanRefresh);
    el('refreshInput').value = cleanRefresh;
  }
  sessionStorage.removeItem(STORAGE_KEYS.reauthFlag);
  updateTokenUI();
}

async function loadTokenFromServerHar(silent = false) {
  if (!state.hasLocalBackend) return false;
  try {
    const resp = await fetch('./api/har-token');
    const data = await resp.json();
    const access = normalizeToken(data.access_token || data.token || '');
    const refresh = (data.refresh_token || '').trim();
    const accessOk = isJwtValid(access, 5);
    const refreshOk = isJwtValid(refresh, 10);

    if (data.found && (accessOk || refreshOk)) {
      applyTokenPair(access, refresh);
      if (!accessOk && refreshOk) {
        const refreshed = await tryRefreshToken();
        if (!refreshed) return false;
      }
      if (!silent) addLog(`Đã nạp token từ file ${data.source || '.har'}.`);
      closeAuthModal();
      await loadExams(true);
      await fetchSites();
      scheduleNextPoll();
      return true;
    }
    if (!silent) showError(`Không tìm thấy token còn hạn trong file ${data.source || '.har'}.`);
    return false;
  } catch (err) {
    if (!silent) showError(`Lỗi đọc file .har: ${err.message}`);
    return false;
  }
}

function extractTokensFromHarText(harText) {
  const har = JSON.parse(harText);
  let access = '';
  let refresh = '';
  for (const entry of har?.log?.entries || []) {
    const url = entry?.request?.url || '';
    if (url.includes('openid-connect/token')) {
      const text = entry?.response?.content?.text || '';
      if (text) {
        try {
          const parsed = JSON.parse(text);
          if (parsed.access_token) access = parsed.access_token;
          if (parsed.refresh_token) refresh = parsed.refresh_token;
        } catch {}
      }
    }
    for (const h of entry?.request?.headers || []) {
      if ((h.name || '').toLowerCase() === 'authorization' && h.value && !access) {
        access = h.value;
      }
    }
  }
  return { access_token: normalizeToken(access), refresh_token: refresh.trim() };
}

async function applyUploadedHar(file) {
  try {
    const text = await file.text();
    const { access_token, refresh_token } = extractTokensFromHarText(text);
    if (!access_token && !refresh_token) {
      showError('File HAR vừa chọn không chứa Access Token hay Refresh Token.');
      return;
    }
    applyTokenPair(access_token, refresh_token);
    if (!isJwtValid(state.token, 5) && isJwtValid(state.refreshToken, 10)) {
      await tryRefreshToken();
    }
    closeAuthModal();
    addLog(`Đã trích xuất token từ file ${file.name}.`);
    await loadExams(true);
    await fetchSites();
    scheduleNextPoll();
  } catch (err) {
    showError(`Không đọc được file HAR: ${err.message}`);
  }
}

function setIntervalSeconds(sec) {
  const raw = String(sec ?? '').trim().replace(',', '.');
  const num = Number(raw);
  if (raw === '' || !Number.isFinite(num) || num < 0) {
    showError('Chu kỳ cập nhật phải là số >= 0 giây (ví dụ: 0.5, 2, 5, 10).');
    el('intervalSecondsInput').value = String(state.intervalMs / 1000);
    return;
  }
  showError('');
  state.intervalMs = Math.min(2147483647, Math.round(num * 1000));
  localStorage.setItem(STORAGE_KEYS.interval, String(state.intervalMs));
  el('intervalSecondsInput').value = String(num);
  document.querySelectorAll('#intervalPresets [data-sec]').forEach((btn) => {
    btn.classList.toggle('active', Math.abs(Number(btn.dataset.sec) - num) < 1e-9);
  });
  scheduleNextPoll();
}

function togglePin(siteId) {
  if (state.pinned.has(siteId)) state.pinned.delete(siteId);
  else state.pinned.add(siteId);
  localStorage.setItem(STORAGE_KEYS.pinned, JSON.stringify([...state.pinned]));
  renderAll();
}

function bindEvents() {
  syncThemeBtn();
  el('themeBtn').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(STORAGE_KEYS.theme, next);
    syncThemeBtn();
  });

  el('authActionBtn').addEventListener('click', () => {
    if (isLoggedIn()) {
      logoutAndClearToken();
    } else {
      window.location.href = './login.html';
    }
  });

  el('openAuthModalBtn').addEventListener('click', openAuthModal);
  el('closeAuthModalBtn').addEventListener('click', closeAuthModal);
  el('authModal').addEventListener('click', (e) => {
    if (e.target === el('authModal')) closeAuthModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el('authModal').classList.contains('hidden')) {
      closeAuthModal();
    }
  });

  el('autoRedirectCheck').checked = state.autoRedirect;
  el('autoRedirectCheck').addEventListener('change', (e) => {
    state.autoRedirect = e.target.checked;
    localStorage.setItem(STORAGE_KEYS.autoRedirect, String(state.autoRedirect));
  });

  el('loadHarBtn').addEventListener('click', () => loadTokenFromServerHar(false));

  el('saveTokenBtn').addEventListener('click', async () => {
    const clean = normalizeToken(el('tokenInput').value);
    const ref = el('refreshInput').value.trim();
    state.token = clean;
    state.refreshToken = ref;
    localStorage.setItem(STORAGE_KEYS.token, clean);
    localStorage.setItem(STORAGE_KEYS.refreshToken, ref);
    sessionStorage.removeItem(STORAGE_KEYS.reauthFlag);
    updateTokenUI();
    if (clean || ref) {
      closeAuthModal();
      if (!isJwtValid(clean, 5) && ref) await tryRefreshToken();
      await loadExams(true);
      await fetchSites();
      scheduleNextPoll();
    }
  });

  el('refreshNowBtn').addEventListener('click', async () => {
    state.refreshToken = el('refreshInput').value.trim();
    localStorage.setItem(STORAGE_KEYS.refreshToken, state.refreshToken);
    const ok = await tryRefreshToken();
    if (ok) {
      closeAuthModal();
      await fetchSites();
      scheduleNextPoll();
    } else if (state.autoRedirect) {
      redirectToLogin('expired');
    } else {
      showError('Không gia hạn được bằng Refresh Token. Hãy đăng nhập lại tài khoản TSA.');
    }
  });

  el('clearTokenBtn').addEventListener('click', logoutAndClearToken);

  const dropzone = el('harDropzone');
  const fileInput = el('harFileInput');
  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.[0]) applyUploadedHar(e.target.files[0]);
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files?.[0]) applyUploadedHar(e.dataTransfer.files[0]);
  });

  el('allExamsCheck').addEventListener('change', async (e) => {
    state.showAllExams = e.target.checked;
    const prevId = state.examId;
    await loadExams(false);
    if (state.examId && state.examId !== prevId) {
      state.prevById.clear();
      state.deltas.clear();
      await fetchSites();
    }
  });

  el('examSelect').addEventListener('change', async (e) => {
    state.examId = e.target.value;
    state.prevById.clear();
    state.deltas.clear();
    await fetchSites();
    scheduleNextPoll();
  });

  setIntervalSeconds(state.intervalMs / 1000);
  el('applyIntervalBtn').addEventListener('click', () => {
    setIntervalSeconds(el('intervalSecondsInput').value);
  });
  el('intervalSecondsInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      setIntervalSeconds(el('intervalSecondsInput').value);
    }
  });
  el('intervalPresets').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sec]');
    if (btn) setIntervalSeconds(btn.dataset.sec);
  });

  el('pollNowBtn').addEventListener('click', async () => {
    await fetchSites();
    scheduleNextPoll();
  });

  el('pauseBtn').addEventListener('click', () => {
    state.paused = !state.paused;
    el('pauseBtn').textContent = state.paused ? 'Tiếp tục' : 'Tạm dừng';
    el('pauseBtn').classList.toggle('btn-active', state.paused);
    updateLivePill(state.paused ? 'paused' : 'live', state.paused ? 'Đang tạm dừng' : 'Đang cập nhật live');
    scheduleNextPoll();
  });

  const updateSoundBtn = () => {
    el('soundBtn').textContent = state.soundEnabled ? 'Âm báo: Bật' : 'Âm báo: Tắt';
    el('soundBtn').classList.toggle('btn-active', state.soundEnabled);
  };
  updateSoundBtn();
  el('soundBtn').addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    localStorage.setItem(STORAGE_KEYS.sound, String(state.soundEnabled));
    updateSoundBtn();
    if (state.soundEnabled) playAlertChime();
  });

  el('closeNotifyBannerBtn').addEventListener('click', () => showNotifyNotice(''));

  updateNotifyBtn();
  el('notifyBtn').addEventListener('click', async () => {
    if (!('Notification' in window)) {
      showNotifyNotice('Trình duyệt của bạn không hỗ trợ Web Notification.');
      return;
    }
    const currentPerm = Notification.permission;
    if (currentPerm === 'denied') {
      updateNotifyBtn();
      showNotifyNotice('Quyền thông báo đang bị trình duyệt chặn (tắt thủ công). Hãy bấm biểu tượng ổ khóa/cài đặt bên trái thanh địa chỉ (URL) → bật lại "Thông báo (Notifications)" → tải lại trang.');
      return;
    }
    if (currentPerm === 'granted') {
      state.notifyEnabled = !state.notifyEnabled;
      localStorage.setItem(STORAGE_KEYS.notify, String(state.notifyEnabled));
      updateNotifyBtn();
      showNotifyNotice('');
      if (state.notifyEnabled) {
        sendWebNotification('TSA Live Monitor', 'Đã bật thông báo khi điểm thi có chỗ trống!');
      }
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      state.notifyEnabled = true;
      localStorage.setItem(STORAGE_KEYS.notify, 'true');
      updateNotifyBtn();
      showNotifyNotice('');
      sendWebNotification('TSA Live Monitor', 'Đã bật thông báo khi điểm thi có chỗ trống!');
    } else {
      updateNotifyBtn();
      if (perm === 'denied') {
        showNotifyNotice('Bạn đã từ chối quyền thông báo. Để bật lại, hãy vào biểu tượng cài đặt bên trái thanh địa chỉ (URL) và cho phép Notifications.');
      }
    }
  });

  el('filterPills').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (!btn) return;
    state.filter = btn.dataset.filter;
    document.querySelectorAll('.filter-pill').forEach((p) => p.classList.toggle('active', p === btn));
    renderTable();
  });

  el('searchInput').addEventListener('input', (e) => {
    state.search = e.target.value;
    renderTable();
  });

  el('sortSelect').addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderTable();
  });

  // Reliable pin interaction (mouse pointerdown avoids click loss during reordering, touch/keyboard uses click)
  let lastPointerPinTime = 0;
  el('sitesTbody').addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    const btn = e.target.closest('[data-pin-id]');
    if (!btn) return;
    e.preventDefault();
    lastPointerPinTime = Date.now();
    togglePin(Number(btn.dataset.pinId));
  });
  el('sitesTbody').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pin-id]');
    if (!btn) return;
    if (Date.now() - lastPointerPinTime < 400) return;
    togglePin(Number(btn.dataset.pinId));
  });

  el('clearLogBtn').addEventListener('click', () => {
    state.logs = [];
    renderLogs();
  });
}

async function init() {
  bindEvents();
  await detectBackend();

  el('tokenInput').value = state.token;
  el('refreshInput').value = state.refreshToken;
  updateNotifyBtn();

  setInterval(() => {
    updateTokenUI();
    if (state.paused) {
      el('nextPollText').textContent = 'Đã tạm dừng tự động cập nhật';
    } else if (state.nextPollAt) {
      const leftMs = Math.max(0, state.nextPollAt - Date.now());
      const label = leftMs < 1000 ? `${(leftMs / 1000).toFixed(1)}s` : `${Math.ceil(leftMs / 1000)}s`;
      el('nextPollText').textContent = `Cập nhật tiếp sau ${label}...`;
    } else {
      el('nextPollText').textContent = '';
    }
  }, 250);

  updateTokenUI();

  if (sessionStorage.getItem(STORAGE_KEYS.reauthFlag) === '1' && !isJwtValid(state.token, 5)) {
    if (state.autoRedirect) {
      window.location.replace('./login.html?reason=expired');
      return;
    }
  }

  // 1. Check saved access token; if expired, try saved refresh token first
  let hasValidSession = isJwtValid(state.token, 5);
  if (!hasValidSession && isJwtValid(state.refreshToken, 10)) {
    hasValidSession = await tryRefreshToken();
  }

  // 2. Otherwise try loading newest .har file if local server is running
  if (!hasValidSession) {
    const loaded = await loadTokenFromServerHar(true);
    if (loaded) return;

    // 3. No valid session anywhere -> auto redirect to TSA login page
    if (state.autoRedirect) {
      redirectToLogin('missing');
      return;
    }
    openAuthModal();
    return;
  }

  await loadExams(true);
  await fetchSites();
  scheduleNextPoll();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
