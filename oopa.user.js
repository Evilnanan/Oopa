// ==UserScript==
// @name         Oopa · Oopz 网页精简版
// @namespace    https://github.com/Evilnanan/Oopa
// @version      0.1.1
// @description  给 Oopz 网页端加上手机视图，精简广告和发现推广。
// @match        https://web.oopz.cn/*
// @run-at       document-start
// @grant        none
// @sandbox      raw
// @noframes
// @updateURL    https://raw.githubusercontent.com/Evilnanan/Oopa/main/oopa.user.js
// @downloadURL  https://raw.githubusercontent.com/Evilnanan/Oopa/main/oopa.user.js
// ==/UserScript==

(() => {
  'use strict';

  if (new URLSearchParams(location.search).get('oopa') === 'off') {
    if (document.body) addResumeButton();
    else document.addEventListener('DOMContentLoaded', addResumeButton, { once: true });
    return;
  }

  const filters = new Map([
    ['/advertisement/v2/list', (data) => {
      if (!data.advs || typeof data.advs !== 'object') return false;
      for (const [key, ads] of Object.entries(data.advs)) {
        if (Array.isArray(ads)) data.advs[key] = [];
      }
      return true;
    }],
    ['/uni/sidebar/v1/menus', (data) => {
      if (!Array.isArray(data.menus)) return false;
      data.menus = data.menus.filter((item) => !['discover', 'mall'].includes(item?.navigatorKey));
      return true;
    }],
    ['/discovery/v3/home', (data) => {
      for (const group of [data.lobby, data.hotArea, data.entertainmentSection]) {
        if (Array.isArray(group?.list)) group.list = [];
      }
      for (const key of ['advertisementBannerList', 'hotTagGameList', 'tagCarouselList']) {
        if (Array.isArray(data[key])) data[key] = [];
      }
      return true;
    }],
  ]);

  const stylesheet = `
    @media (max-width: 760px) {
      #loading#loading {
        width: min(630px, calc(100% - 24px)) !important;
        height: min(380px, 84vw) !important;
      }
      #loading > img {
        width: 60% !important; height: 56% !important; object-fit: contain;
        left: 20% !important; top: 12% !important;
      }
      #loading > div {
        left: 12px !important; right: 12px; top: auto !important; bottom: 18%;
        text-align: center; font-size: 14px !important;
      }
    }
    #oopa-mobile {
      position: fixed; inset: 0 0 auto;
      height: 100vh; height: 100dvh;
      box-sizing: border-box;
      display: flex; flex-direction: column;
      padding: env(safe-area-inset-top) 0 0;
      background: #121418;
      color: #edf0f6;
      z-index: 1;
    }
    #oopa-mobile[hidden], #oopa-position[hidden] { display: none; }
    #oopa-stage { position: relative; flex: 1; min-height: 0; overflow: hidden; }
    #oopa-host { position: absolute; top: 0; left: 0; transform-origin: 0 0; overflow: hidden; }
    #oopa-controls {
      box-sizing: border-box;
      font: 14px/1.3 system-ui, sans-serif;
      background: #1d2027;
      border-top: 1px solid #3a4150;
      padding: 4px max(6px, env(safe-area-inset-right))
        calc(4px + env(safe-area-inset-bottom)) max(6px, env(safe-area-inset-left));
    }
    #oopa-tabs { display: flex; gap: 3px; }
    #oopa-controls button, #oopa-controls a {
      box-sizing: border-box; min-height: 44px; padding: 0 6px;
      color: inherit; background: transparent; border: 0; border-radius: 8px;
      font: inherit; text-align: center; text-decoration: none; white-space: nowrap;
      cursor: pointer; touch-action: manipulation;
    }
    #oopa-controls button { flex: 1; }
    #oopa-controls button[aria-pressed="true"], #oopa-controls button[aria-expanded="true"] {
      color: #fff; background: #364768;
    }
    #oopa-controls :focus-visible { outline: 2px solid #8ebaff; outline-offset: -2px; }
    #oopa-position { display: flex; align-items: center; gap: 8px; padding: 0 8px 4px; }
    #oopa-position label { white-space: nowrap; }
    #oopa-position input { flex: 1; min-width: 0; min-height: 44px; accent-color: #8ebaff; }
    #oopa-position a { display: grid; place-items: center; }
  `;

  installFilters();
  if (document.head) addStyles();
  else document.addEventListener('DOMContentLoaded', addStyles, { once: true });

  // Flutter uses one canvas. Give the original view a host that can be shifted
  // behind a phone-sized window, using Flutter's single-view embedding option.
  onAssigned(window, '_flutter', (flutter) => {
    onAssigned(flutter, 'loader', (loader) => {
      if (typeof loader?.load !== 'function') return;
      const load = loader.load;
      loader.load = function (options, ...args) {
        loader.load = load;
        const narrow = matchMedia('(max-width: 760px), (max-width: 1000px) and (pointer: coarse)').matches;
        if (!narrow || !options?.config ||
            options.config.hostElement || options.config.multiViewEnabled) {
          return Reflect.apply(load, this, [options, ...args]);
        }

        // Oopz also passes this object to initializeEngine in its callback.
        const stage = createMobileView();
        options.config.hostElement = stage.host;
        const result = Reflect.apply(load, this, [options, ...args]);
        Promise.resolve(result).catch(() => stage.dispose());
        return result;
      };
    });
  });

  function installFilters() {
    const xhr = XMLHttpRequest.prototype;
    const open = xhr.open;
    const responses = new WeakMap();

    xhr.open = function (method, url, ...args) {
      const result = Reflect.apply(open, this, [method, url, ...args]);
      const filter = filterFor(url, method);
      if (filter) responses.set(this, { filter });
      else responses.delete(this);
      return result;
    };

    for (const property of ['response', 'responseText']) {
      const descriptor = Object.getOwnPropertyDescriptor(xhr, property);
      Object.defineProperty(xhr, property, {
        ...descriptor,
        get() {
          const original = Reflect.apply(descriptor.get, this, []);
          const entry = responses.get(this);
          if (!entry || this.readyState !== XMLHttpRequest.DONE || this.status < 200 || this.status >= 300) {
            return original;
          }
          if (Object.hasOwn(entry, 'result')) return entry.result;

          try {
            if (typeof original === 'string') {
              const filtered = filterPayload(JSON.parse(original), entry.filter);
              entry.result = filtered ? JSON.stringify(filtered) : original;
            } else if (original instanceof ArrayBuffer) {
              const filtered = filterPayload(JSON.parse(new TextDecoder().decode(original)), entry.filter);
              entry.result = filtered ? new TextEncoder().encode(JSON.stringify(filtered)).buffer : original;
            } else if (this.responseType === 'json') {
              entry.result = filterPayload(original, entry.filter) ?? original;
            }
          } catch {
            entry.result = original;
          }
          return entry.result ?? original;
        },
      });
    }

    const fetch = window.fetch;
    window.fetch = async function (input, options) {
      const filter = filterFor(input instanceof Request ? input.url : input, options?.method ?? input?.method ?? 'GET');
      const response = await Reflect.apply(fetch, this, arguments);
      if (!filter || !response.ok) return response;

      try {
        const filtered = filterPayload(await response.clone().json(), filter);
        if (!filtered) return response;
        const headers = new Headers(response.headers);
        headers.delete('content-length');
        headers.delete('content-encoding');
        const replacement = new Response(JSON.stringify(filtered), {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
        for (const key of ['url', 'redirected', 'type']) {
          Object.defineProperty(replacement, key, { value: response[key] });
        }
        return replacement;
      } catch {
        return response;
      }
    };
  }

  function filterFor(input, method) {
    if (String(method).toUpperCase() !== 'GET') return undefined;
    try {
      const url = new URL(input, location.href);
      if (url.protocol === 'https:' && /^gateway(?:1|2|-n)?\.oopz\.cn$/.test(url.host)) {
        return filters.get(url.pathname);
      }
    } catch {
      // The browser handles invalid URLs for the original request.
    }
    return undefined;
  }

  function filterPayload(payload, filter) {
    if (payload?.status === true && payload.data && filter(payload.data)) return payload;
    return undefined;
  }

  function addStyles() {
    if (!document.head || document.getElementById('oopa-style')) return;
    const style = document.createElement('style');
    style.id = 'oopa-style';
    style.textContent = stylesheet;
    document.head.append(style);
  }

  function addResumeButton() {
    if (document.getElementById('oopa-resume')) return;

    const button = document.createElement('button');
    button.id = 'oopa-resume';
    button.type = 'button';
    button.textContent = '恢复 Oopa';
    Object.assign(button.style, {
      position: 'fixed',
      right: 'max(12px, env(safe-area-inset-right))',
      bottom: 'calc(60px + env(safe-area-inset-bottom))',
      zIndex: '1000',
      minHeight: '44px',
      padding: '0 12px',
      border: '1px solid #566680',
      borderRadius: '18px',
      background: '#232d40',
      color: '#fff',
      font: '14px system-ui, sans-serif',
      cursor: 'pointer',
      touchAction: 'manipulation',
    });
    button.addEventListener('click', () => {
      const url = new URL(location.href);
      if (url.searchParams.get('oopa') === 'off') {
        url.searchParams.delete('oopa');
        location.replace(url.href);
      } else {
        // Oopz may have updated its route while viewing the original layout.
        location.reload();
      }
    });
    document.body.append(button);
  }

  function onAssigned(object, key, callback) {
    if (!object) return;
    if (object[key] !== undefined) {
      callback(object[key]);
      return;
    }
    if (Object.getOwnPropertyDescriptor(object, key)) return;
    Object.defineProperty(object, key, {
      configurable: true,
      set(value) {
        Object.defineProperty(object, key, { value, configurable: true, enumerable: true, writable: true });
        callback(value);
      },
    });
  }

  function createMobileView() {
    addStyles();
    const mobile = document.createElement('div');
    mobile.id = 'oopa-mobile';
    mobile.hidden = true;
    mobile.innerHTML = `
      <div id="oopa-stage"><div id="oopa-host"></div></div>
      <nav id="oopa-controls" aria-label="Oopa 手机视图">
        <div id="oopa-position" hidden>
          <label for="oopa-pan">横向位置</label>
          <input id="oopa-pan" type="range" min="0" value="0">
          <a id="oopa-original">原版</a>
        </div>
        <div id="oopa-tabs">
          <button type="button" data-view="list" aria-pressed="false">列表</button>
          <button type="button" data-view="content" aria-pressed="false">内容</button>
          <button type="button" data-view="right" aria-pressed="false">右侧</button>
          <button type="button" data-view="overview" aria-pressed="false">全览</button>
          <button type="button" id="oopa-more" aria-expanded="false" aria-controls="oopa-position">调整</button>
        </div>
      </nav>`;
    document.body.append(mobile);

    const stage = mobile.querySelector('#oopa-stage');
    const host = mobile.querySelector('#oopa-host');
    const position = mobile.querySelector('#oopa-position');
    const pan = mobile.querySelector('#oopa-pan');
    const original = mobile.querySelector('#oopa-original');
    const more = mobile.querySelector('#oopa-more');
    const tabs = [...mobile.querySelectorAll('[data-view]')];
    const visualViewport = window.visualViewport;
    const isLogin = () => location.hash.startsWith('#/login') || location.pathname === '/login';
    let login = isLogin();
    let selected = 'content';
    let offset = 0;
    let scheduled = 0;

    // Initialize with dimensions before Flutter measures the host. Keep the
    // original loading screen above it until the view has attached.
    mobile.hidden = false;
    mobile.style.visibility = 'hidden';
    const viewport = document.querySelector('meta[name="viewport"]');
    if (viewport) viewport.content = 'width=device-width, initial-scale=1, viewport-fit=cover';

    for (const tab of tabs) {
      tab.addEventListener('click', () => {
        selected = tab.dataset.view;
        layout();
      });
    }
    more.addEventListener('click', () => {
      position.hidden = !position.hidden;
      more.setAttribute('aria-expanded', String(!position.hidden));
      layout();
    });
    pan.addEventListener('input', () => {
      selected = 'custom';
      offset = pan.valueAsNumber;
      layout();
    });
    const setOriginalLink = () => {
      const url = new URL(location.href);
      url.searchParams.set('oopa', 'off');
      original.href = url.href;
    };
    const onRouteChange = () => {
      const current = isLogin();
      if (current === login) return;
      login = current;
      selected = 'content';
      layout();
    };
    original.addEventListener('focus', setOriginalLink);
    original.addEventListener('pointerdown', setOriginalLink);
    setOriginalLink();

    function layout() {
      if (visualViewport && visualViewport.scale === 1) {
        mobile.style.height = `${Math.round(visualViewport.height)}px`;
      } else {
        mobile.style.removeProperty('height');
      }
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      if (!width || !height) return;

      const wide = width <= 760;
      const appWidth = wide ? (login ? Math.max(650, width) : width + 550) : width;
      const maxOffset = appWidth - width;
      const scale = selected === 'overview' && wide ? Math.min(1, width / appWidth) : 1;
      const appHeight = Math.min(Math.ceil(height / scale), Math.max(height, 1000));
      if (selected === 'list') offset = 0;
      if (selected === 'content') {
        // The standalone login card is centered and its form is on the right.
        const start = login ? (appWidth - width) / 2 + 145 : 310;
        offset = Math.min(start, maxOffset);
      }
      if (selected === 'right') offset = maxOffset;
      offset = Math.min(offset, maxOffset);

      host.style.width = `${appWidth}px`;
      host.style.height = `${appHeight}px`;
      host.style.transform = selected === 'overview'
        ? `translateY(${Math.max(0, (height - appHeight * scale) / 2)}px) scale(${scale})`
        : `translateX(${-offset}px)`;
      pan.max = maxOffset;
      pan.value = selected === 'overview' ? 0 : offset;
      for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.view === selected));
    }

    const scheduleLayout = () => {
      if (scheduled) return;
      scheduled = requestAnimationFrame(() => {
        scheduled = 0;
        layout();
      });
    };
    const showWhenReady = new MutationObserver(() => {
      if (host.querySelector('flutter-view')) {
        mobile.style.removeProperty('visibility');
        showWhenReady.disconnect();
      }
    });
    showWhenReady.observe(host, { childList: true, subtree: true });
    window.addEventListener('resize', scheduleLayout);
    window.addEventListener('hashchange', onRouteChange);
    visualViewport?.addEventListener('resize', scheduleLayout);
    // Flutter can change the hash through pushState without a hashchange event.
    const routeCheck = setInterval(onRouteChange, 400);
    layout();

    return {
      host,
      dispose() {
        showWhenReady.disconnect();
        window.removeEventListener('resize', scheduleLayout);
        window.removeEventListener('hashchange', onRouteChange);
        visualViewport?.removeEventListener('resize', scheduleLayout);
        clearInterval(routeCheck);
        cancelAnimationFrame(scheduled);
        mobile.remove();
      },
    };
  }
})();
