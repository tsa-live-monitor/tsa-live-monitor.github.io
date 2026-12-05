const STORAGE_KEYS = {
  token: 'tsa_monitor_token',
  refreshToken: 'tsa_monitor_refresh_token',
  theme: 'tsa_monitor_theme',
};

const el = (id) => document.getElementById(id);

function syncThemeBtn() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  el('themeBtn').textContent = dark ? '☀️ Sáng' : '🌙 Tối';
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

function openWhyModal() {
  el('whyLoginModal').classList.remove('hidden');
}

function closeWhyModal() {
  el('whyLoginModal').classList.add('hidden');
}

function initLanding() {
  syncThemeBtn();
  el('themeBtn').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(STORAGE_KEYS.theme, next);
    syncThemeBtn();
  });

  const savedToken = localStorage.getItem(STORAGE_KEYS.token) || '';
  const savedRefresh = localStorage.getItem(STORAGE_KEYS.refreshToken) || '';
  if (isJwtValid(savedToken, 5) || isJwtValid(savedRefresh, 10)) {
    const statusNote = el('loggedInNote');
    if (statusNote) statusNote.classList.remove('hidden');
  }

  const whyBtn = el('whyLoginBtn');
  if (whyBtn) whyBtn.addEventListener('click', openWhyModal);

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

  const scrollHint = el('scrollHint');
  if (scrollHint) {
    const syncScrollHint = () => {
      const scrolled = window.scrollY > 80;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 40;
      scrollHint.classList.toggle('is-hidden', scrolled || atBottom);
    };
    syncScrollHint();
    window.addEventListener('scroll', syncScrollHint, { passive: true });
    scrollHint.addEventListener('click', () => {
      window.scrollBy({ top: Math.round(window.innerHeight * 0.72), behavior: 'smooth' });
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initLanding);
} else {
  initLanding();
}
