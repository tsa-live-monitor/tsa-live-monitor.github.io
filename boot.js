// boot.js — Theme init, anti-clickjacking frame-busting, and ETag cache-buster
(function () {
  // 1. Prevent clickjacking via iframe embedding
  try {
    if (window.top !== window.self) {
      window.top.location = window.self.location;
    }
  } catch {
    document.documentElement.style.display = 'none';
  }

  // 2. Apply saved theme immediately before first paint
  const saved = localStorage.getItem('tsa_monitor_theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved || (prefersDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);

  const curScript = document.currentScript;
  const appScript = curScript ? curScript.getAttribute('data-app-script') : '';
  const pageName = curScript ? curScript.getAttribute('data-page-name') : '';

  function appendScript(src) {
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    s.defer = true;
    document.head.appendChild(s);
  }

  if (location.protocol.startsWith('http')) {
    const url = new URL(location.href);
    if (url.searchParams.has('_v')) {
      url.searchParams.delete('_v');
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    }

    const bgVer = localStorage.getItem('tsa_bg_etag') || '1';
    const appVer = (appScript && localStorage.getItem('tsa_' + appScript + '_etag')) || '1';
    appendScript('./bg.js?v=' + encodeURIComponent(bgVer));
    if (appScript) {
      appendScript('./' + appScript + '?v=' + encodeURIComponent(appVer));
    }

    const targets = [
      { key: 'tsa_' + (pageName || 'index.html') + '_etag', path: './' + (pageName || 'index.html') },
      { key: 'tsa_bg_etag', path: './bg.js' },
    ];
    if (appScript) {
      targets.push({ key: 'tsa_' + appScript + '_etag', path: './' + appScript });
    }

    Promise.all(
      targets.map((t) => fetch(t.path + '?_cb=' + Date.now(), { method: 'HEAD', cache: 'no-store' }))
    )
      .then((responses) => {
        let changed = false;
        for (let i = 0; i < responses.length; i++) {
          const resp = responses[i];
          if (!resp.ok) continue;
          const tag = resp.headers.get('etag') || resp.headers.get('last-modified') || '';
          if (!tag) continue;
          const prev = localStorage.getItem(targets[i].key);
          localStorage.setItem(targets[i].key, tag);
          if (prev && prev !== tag) changed = true;
        }
        const lastReload = Number(sessionStorage.getItem('tsa_just_updated') || 0);
        if (changed && Date.now() - lastReload > 15000) {
          sessionStorage.setItem('tsa_just_updated', String(Date.now()));
          const nextUrl = new URL(location.href);
          nextUrl.searchParams.set('_v', String(Date.now()));
          location.replace(nextUrl.toString());
        }
      })
      .catch(() => {});
  } else {
    appendScript('./bg.js');
    if (appScript) appendScript('./' + appScript);
  }
})();
