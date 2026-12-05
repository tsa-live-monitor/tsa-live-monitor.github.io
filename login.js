const KEYCLOAK_TOKEN_URL = 'https://keycloak.khaothi.online/realms/xcbt-my-hust/protocol/openid-connect/token';
const KEYCLOAK_CLIENT_ID = 'xcbt-student-portal';

const STORAGE_KEYS = {
  token: 'tsa_monitor_token',
  refreshToken: 'tsa_monitor_refresh_token',
  reauthFlag: 'tsa_reauth_required',
  theme: 'tsa_monitor_theme',
};

let hasLocalBackend = false;
const el = (id) => document.getElementById(id);

function syncThemeBtn() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  el('themeBtn').textContent = dark ? '☀️ Giao diện sáng' : '🌙 Giao diện tối';
}

function showBanner(id, text) {
  const box = el(id);
  if (!text) {
    box.classList.remove('show');
    box.textContent = '';
    return;
  }
  box.textContent = text;
  box.classList.add('show');
}

function decodeJwt(jwt) {
  try {
    const parts = (jwt || '').split('.');
    if (parts.length !== 3) return null;
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    return JSON.parse(atob(b64));
  } catch {
    return null;
  }
}

function isJwtValid(jwt, bufferSec = 10) {
  if (!jwt) return false;
  const p = decodeJwt(jwt);
  return Boolean(p && p.exp && p.exp > Math.floor(Date.now() / 1000) + bufferSec);
}

// Redirect immediately back to monitor if already logged in with a valid token/refresh token
(function redirectIfAlreadyLoggedIn() {
  const savedToken = localStorage.getItem(STORAGE_KEYS.token) || '';
  const savedRefresh = localStorage.getItem(STORAGE_KEYS.refreshToken) || '';
  if (isJwtValid(savedToken, 5) || isJwtValid(savedRefresh, 10)) {
    sessionStorage.removeItem(STORAGE_KEYS.reauthFlag);
    window.location.replace('./monitor.html');
  }
})();

async function detectBackend() {
  try {
    const resp = await fetch('./api/har-token', { cache: 'no-store' });
    const ctype = resp.headers.get('content-type') || '';
    if (resp.ok && ctype.includes('application/json')) {
      hasLocalBackend = true;
      el('orDivider').classList.remove('hidden');
      el('harActionsBox').classList.remove('hidden');
    }
  } catch {
    hasLocalBackend = false;
  }
}

function openWhyModal() { el('whyLoginModal').classList.remove('hidden'); }
function closeWhyModal() { el('whyLoginModal').classList.add('hidden'); }

async function performLogin(username, password) {
  if (hasLocalBackend) {
    return fetch('./api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
  }
  const body = new URLSearchParams({
    grant_type: 'password',
    client_id: KEYCLOAK_CLIENT_ID,
    username,
    password,
  });
  return fetch(KEYCLOAK_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
}

function initLogin() {
  syncThemeBtn();
  el('themeBtn').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(STORAGE_KEYS.theme, next);
    syncThemeBtn();
  });

  detectBackend();

  const params = new URLSearchParams(window.location.search);
  const reason = params.get('reason');
  if (reason === 'expired') {
    showBanner('reasonBanner', 'Phiên đăng nhập hoặc Token đã hết hạn (401). Vui lòng đăng nhập lại tài khoản TSA để làm mới Token.');
  } else if (reason === 'missing') {
    showBanner('reasonBanner', 'Chưa có Token xác thực hợp lệ. Vui lòng đăng nhập tài khoản TSA để bắt đầu cập nhật live.');
  }

  el('togglePwBtn').addEventListener('click', () => {
    const pw = el('passwordInput');
    const isPw = pw.type === 'password';
    pw.type = isPw ? 'text' : 'password';
    el('togglePwBtn').textContent = isPw ? 'Ẩn' : 'Hiện';
  });

  el('whyLoginBtn').addEventListener('click', openWhyModal);
  el('closeWhyModalBtn').addEventListener('click', closeWhyModal);
  el('okWhyModalBtn').addEventListener('click', closeWhyModal);
  el('whyLoginModal').addEventListener('click', (e) => {
    if (e.target === el('whyLoginModal')) closeWhyModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el('whyLoginModal').classList.contains('hidden')) {
      closeWhyModal();
    }
  });

  el('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    showBanner('errorBanner', '');
    showBanner('successBanner', '');

    const username = el('usernameInput').value.trim();
    const password = el('passwordInput').value;
    const btn = el('submitBtn');
    btn.disabled = true;
    btn.textContent = 'Đang đăng nhập...';

    try {
      const resp = await performLogin(username, password);
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.access_token) {
        const msg = data.error_description || data.error || data.message || `Đăng nhập thất bại (HTTP ${resp.status})`;
        throw new Error(msg);
      }

      el('passwordInput').value = '';
      localStorage.setItem(STORAGE_KEYS.token, data.access_token);
      if (data.refresh_token) {
        localStorage.setItem(STORAGE_KEYS.refreshToken, data.refresh_token);
      }
      sessionStorage.removeItem(STORAGE_KEYS.reauthFlag);

      showBanner('successBanner', 'Đăng nhập thành công! Đang chuyển về màn hình theo dõi...');
      setTimeout(() => {
        window.location.replace('./monitor.html');
      }, 400);
    } catch (err) {
      showBanner('errorBanner', err.message);
      btn.disabled = false;
      btn.textContent = 'Đăng nhập & Quay lại theo dõi';
    }
  });

  el('loadHarBtn').addEventListener('click', async () => {
    showBanner('errorBanner', '');
    showBanner('successBanner', '');
    try {
      const resp = await fetch('./api/har-token');
      const data = await resp.json();
      if (!data.found) {
        throw new Error('Không tìm thấy access_token hoặc refresh_token trong các file .har.');
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const accessPayload = decodeJwt(data.access_token);
      const refreshPayload = decodeJwt(data.refresh_token);
      const accessValid = accessPayload && accessPayload.exp > nowSec + 10;
      const refreshValid = refreshPayload && refreshPayload.exp > nowSec + 10;

      if (!accessValid && !refreshValid) {
        throw new Error(`Token trong ${data.source || 'file HAR'} đã hết hạn. Vui lòng đăng nhập bằng tài khoản bên trên.`);
      }

      if (data.access_token) localStorage.setItem(STORAGE_KEYS.token, data.access_token);
      if (data.refresh_token) localStorage.setItem(STORAGE_KEYS.refreshToken, data.refresh_token);
      sessionStorage.removeItem(STORAGE_KEYS.reauthFlag);

      showBanner('successBanner', `Đã nạp token từ ${data.source}. Đang chuyển về trang theo dõi...`);
      setTimeout(() => {
        window.location.replace('./monitor.html');
      }, 400);
    } catch (err) {
      showBanner('errorBanner', err.message);
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initLogin);
} else {
  initLogin();
}
