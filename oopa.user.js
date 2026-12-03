// ==UserScript==
// @name         Oopa · Oopz 网页精简版
// @namespace    https://github.com/Evilnanan/Oopa
// @version      0.2.2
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

  const mode = new URLSearchParams(location.search).get('oopa');
  if (mode === 'off') {
    if (document.body) addResumeButton();
    else document.addEventListener('DOMContentLoaded', addResumeButton, { once: true });
    return;
  }

  const reader = mode === 'mobile' ? createReaderModel() : null;
  const readerEvents = new EventTarget();
  let readerRequestOrder = 0;
  let captureHooks;
  const readerRequests = new Map([
    ['/area/v2/info', ['GET', '域信息']],
    ['/area/v3/info', ['GET', '域信息']],
    ['/client/v1/area/v1/detail/v1/channels', ['GET', '频道列表']],
    ['/im/session/v2/messageBefore', ['GET', '消息记录']],
    ['/client/v1/person/v1/personInfos', ['POST', '成员显示名']],
    ['/trs/subscribe/v1/list', ['GET', '已加入的域']],
  ]);
  const readerStats = new Map(['已加入的域', '域信息', '频道列表', '消息记录', '成员显示名']
    .map((name) => [name, { seen: 0, matched: 0, applied: 0, invalid: 0, failed: 0 }]));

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
    #oopa-mobile[hidden], #oopa-position[hidden], #oopa-position [hidden] { display: none; }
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
    #oopa-reader {
      --opa-bg: #141820; --opa-panel: #1e2530; --opa-line: #343e50;
      --opa-ink: #f2f5fb; --opa-muted: #bbc7d9; --opa-accent: #a4c5ff;
      position: absolute; inset: env(safe-area-inset-top) 0 0;
      display: flex; flex-direction: column; z-index: 1; color: var(--opa-ink);
      background: var(--opa-bg); font: 16px/1.5 system-ui, sans-serif;
    }
    #oopa-reader [hidden], #oopa-reader[hidden], #oopa-tabs [hidden] { display: none; }
    #oopa-reader * { box-sizing: border-box; }
    #oopa-reader button, #oopa-reader select {
      font: inherit; color: inherit; cursor: pointer; touch-action: manipulation;
      min-height: 44px; border: 1px solid var(--opa-line); border-radius: 12px;
      background: var(--opa-panel);
    }
    #oopa-reader button { padding: 8px 12px; }
    #oopa-reader :focus-visible { outline: 2px solid var(--opa-accent); outline-offset: -2px; }
    #oopa-reader header, #oopa-reader nav {
      display: flex; align-items: center; gap: 12px; flex: none;
      padding: 12px max(16px, env(safe-area-inset-right)) 12px max(16px, env(safe-area-inset-left));
      border-bottom: 1px solid var(--opa-line);
    }
    #oopa-reader header > div { flex: 1; min-width: 0; }
    #oopa-reader header button { flex: none; font-size: 14px; }
    #oopa-reader h1 { margin: 0; font-size: 24px; line-height: 1.25; overflow-wrap: anywhere; }
    #oopa-reader p { margin: 0; overflow-wrap: anywhere; }
    #oopa-reader-caption { color: var(--opa-muted); font-size: 13px; }
    #oopa-reader main {
      flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; touch-action: pan-y;
      padding: 16px; scrollbar-color: var(--opa-line) var(--opa-bg);
    }
    #oopa-reader main > section { max-width: 680px; margin: auto; }
    #oopa-reader nav {
      border-top: 1px solid var(--opa-line); border-bottom: 0;
      padding-bottom: calc(8px + env(safe-area-inset-bottom));
    }
    #oopa-reader nav button { flex: 1; }
    #oopa-reader nav button[aria-pressed="true"] { color: var(--opa-accent); background: #263953; }
    #oopa-reader-area { max-width: 100%; padding: 6px 10px; margin-bottom: 12px; }
    #oopa-reader h2 { margin: 16px 0 6px; color: var(--opa-muted); font-size: 14px; font-weight: 600; }
    #oopa-reader .oopa-channel {
      display: flex; align-items: center; gap: 12px; width: 100%; min-height: 52px;
      text-align: left; overflow-wrap: anywhere; margin-bottom: 6px;
    }
    #oopa-reader .oopa-channel span:first-child { color: var(--opa-accent); flex: none; }
    #oopa-reader .oopa-reader-status { display: grid; gap: 12px; margin-top: 8px; color: var(--opa-muted); }
    #oopa-reader .oopa-reader-status button { justify-self: start; color: var(--opa-ink); }
    #oopa-reader-diagnostics { max-width: 680px; margin: 16px auto 0; color: var(--opa-muted); }
    #oopa-reader-diagnostics summary { cursor: pointer; padding: 10px 2px; }
    #oopa-reader-diagnostics textarea {
      display: block; width: 100%; min-height: 8em; margin: 0 0 8px; padding: 8px;
      font: 13px/1.4 system-ui, sans-serif; color: var(--opa-ink); background: var(--opa-panel);
      border: 1px solid var(--opa-line); border-radius: 8px;
    }
    #oopa-reader-messages article {
      border: 1px solid var(--opa-line); border-radius: 14px;
      background: var(--opa-panel); margin: 0 0 8px; padding: 10px 12px;
    }
    #oopa-reader-messages article > div { display: flex; align-items: baseline; gap: 8px; margin-bottom: 3px; }
    #oopa-reader-messages strong { min-width: 0; overflow-wrap: anywhere; font-size: 14px; color: var(--opa-accent); }
    #oopa-reader-messages article p { white-space: pre-wrap; }
    #oopa-reader-messages time { flex: none; font-size: 12px; color: var(--opa-muted); }
    #oopa-reader-messages article p { white-space: pre-wrap; }
  `;

  installFilters();
  if (reader) observeReaderTiming();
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
        if ((!narrow && !reader) || !options?.config ||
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
    const getResponse = Object.getOwnPropertyDescriptor(xhr, 'response').get;
    const responses = new WeakMap();
    const listening = new WeakSet();

    function captureXhrResponse() {
      const entry = responses.get(this);
      const operation = entry?.operation;
      if (!operation?.stats || entry.observed || this.readyState !== XMLHttpRequest.DONE) return;
      entry.observed = true;
      if (this.status < 200 || this.status >= 300) {
        operation.stats.failed += 1;
        return;
      }
      try {
        if (!matchesReaderScope(operation, this.responseURL)) {
          operation.stats.failed += 1;
          return;
        }
        const body = Reflect.apply(getResponse, this, []);
        if (body instanceof Blob) {
          body.text().then((value) => processPayload(JSON.parse(value), operation))
            .catch(() => { operation.stats.failed += 1; });
        } else if (body instanceof ArrayBuffer) {
          processPayload(JSON.parse(new TextDecoder().decode(body)), operation);
        } else {
          processPayload(typeof body === 'string' ? JSON.parse(body) : body, operation);
        }
      } catch {
        operation.stats.failed += 1;
      }
    }

    const wrappedOpen = function (method, url, ...args) {
      const operation = operationFor(url, method);
      const previous = responses.get(this);
      if (operation) responses.set(this, { operation });
      else responses.delete(this);
      try {
        if (operation?.stats && !listening.has(this)) {
          this.addEventListener('readystatechange', captureXhrResponse, true);
          this.addEventListener('load', captureXhrResponse);
          listening.add(this);
        }
        return Reflect.apply(open, this, [method, url, ...args]);
      } catch (error) {
        if (previous) responses.set(this, previous);
        else responses.delete(this);
        if (operation?.stats) operation.stats.failed += 1;
        throw error;
      }
    };
    xhr.open = wrappedOpen;

    for (const property of ['response', 'responseText']) {
      const descriptor = Object.getOwnPropertyDescriptor(xhr, property);
      Object.defineProperty(xhr, property, {
        ...descriptor,
        get() {
          const original = Reflect.apply(descriptor.get, this, []);
          const entry = responses.get(this);
          if (!entry?.operation.filter || this.readyState !== XMLHttpRequest.DONE ||
              this.status < 200 || this.status >= 300) {
            return original;
          }
          if (Object.hasOwn(entry, 'result')) return entry.result;

          try {
            if (typeof original === 'string') {
              const filtered = processPayload(JSON.parse(original), entry.operation);
              entry.result = filtered ? JSON.stringify(filtered) : original;
            } else if (original instanceof ArrayBuffer) {
              const filtered = processPayload(JSON.parse(new TextDecoder().decode(original)), entry.operation);
              entry.result = filtered ? new TextEncoder().encode(JSON.stringify(filtered)).buffer : original;
            } else if (this.responseType === 'json') {
              entry.result = processPayload(original, entry.operation) ?? original;
            }
          } catch {
            entry.result = original;
          }
          return entry.result ?? original;
        },
      });
    }

    const fetch = window.fetch;
    const wrappedFetch = async function (input, options) {
      const operation = operationFor(typeof input?.url === 'string' ? input.url : input,
        options?.method ?? input?.method ?? 'GET');
      let response;
      try {
        response = await Reflect.apply(fetch, this, arguments);
      } catch (error) {
        if (operation?.stats) operation.stats.failed += 1;
        throw error;
      }
      if (!operation) return response;

      if (operation.stats) {
        try {
          if (response.ok && matchesReaderScope(operation, response.url)) {
            // The client can abort the Fetch once it finishes reading its body.
            // Finish our copy before letting the client consume the original.
            processPayload(await response.clone().json(), operation);
          } else {
            operation.stats.failed += 1;
          }
        } catch {
          operation.stats.failed += 1;
        }
        return response;
      }

      if (!response.ok) return response;
      try {
        const filtered = processPayload(await response.clone().json(), operation);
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
    window.fetch = wrappedFetch;
    captureHooks = { fetch: wrappedFetch, open: wrappedOpen };
  }

  function operationFor(input, method) {
    try {
      const url = new URL(input, location.href);
      if (isGateway(url)) {
        const verb = String(method).toUpperCase();
        const filter = verb === 'GET' ? filters.get(url.pathname) : undefined;
        const [readerVerb, kind] = readerRequests.get(url.pathname) ?? [];
        if (reader && readerVerb === verb) {
          const stats = readerStats.get(kind);
          stats.matched += 1;
          return { url, stats, order: ++readerRequestOrder };
        }
        if (filter) return { filter };
      }
    } catch {
      // The browser handles invalid URLs for the original request.
    }
    return undefined;
  }

  function isGateway(url) {
    return url.protocol === 'https:' && /^gateway(?:1|2|-n|-web1)?\.oopz\.cn$/.test(url.host);
  }

  function matchesReaderScope({ url }, responseURL) {
    if (!responseURL || responseURL === url.href) return true;
    const resolved = new URL(responseURL);
    return isGateway(resolved) && resolved.pathname === url.pathname &&
      ['area', 'channel', 'messageId'].every((key) => resolved.searchParams.get(key) === url.searchParams.get(key));
  }

  function observeReaderTiming() {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const url = new URL(entry.name, location.href);
          if (url.protocol !== 'https:' || !url.hostname.endsWith('.oopz.cn')) continue;
          const route = readerRequests.get(url.pathname);
          if (route) readerStats.get(route[1]).seen += 1;
        }
      }).observe({ type: 'resource', buffered: true });
    } catch { /* Resource timing is supplementary. */ }
  }

  function processPayload(payload, { url, filter, order, stats }) {
    const valid = payload?.status === true && payload.data != null;
    if (stats) {
      if (valid && reader.consume(url, payload, order)) {
        stats.applied += 1;
        readerEvents.dispatchEvent(new Event('change'));
      } else stats.invalid += 1;
    }
    if (valid && filter?.(payload.data)) return payload;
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

  function createReaderModel() {
    const areas = new Map();
    const subscriptions = new Map();
    const histories = new Map();
    const people = new Map();
    let activeAreaId;
    let activeChannelId;
    let activeOrder = 0;
    let clearedAt = 0;
    let subscriptionOrder = 0;

    const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 128;
    const display = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';

    function remember(map, key, value, limit) {
      map.delete(key);
      map.set(key, value);
      if (map.size > limit) map.delete(map.keys().next().value);
    }

    function activate(areaId, channelId, order) {
      if (order < activeOrder) return;
      activeChannelId = channelId || (activeAreaId === areaId ? activeChannelId : undefined);
      activeAreaId = areaId;
      activeOrder = order;
    }

    function timestamp(value) {
      if (typeof value !== 'string' || !/^\d{10,16}$/.test(value)) return null;
      const time = Number(value);
      if (time >= 100_000_000_000_000) return Math.floor(time / 1_000);
      return time >= 1_000_000_000_000 ? time : time * 1_000;
    }

    function consume(url, { data }, order) {
      if (order <= clearedAt) return false;
      const areaId = url.searchParams.get('area');
      switch (url.pathname) {
        case '/trs/subscribe/v1/list': {
          if (!Array.isArray(data) || order < subscriptionOrder) return false;
          subscriptions.clear();
          subscriptionOrder = order;
          for (const item of data) {
            if (!validId(item?.id) || (item.itemType && String(item.itemType).toUpperCase() !== 'AREA')) continue;
            const name = display(item.name, 256);
            if (name) subscriptions.set(item.id, name);
          }
          return true;
        }
        case '/area/v2/info':
        case '/area/v3/info': {
          if (!validId(data.id) || areaId !== data.id) return false;
          const existing = areas.get(areaId);
          if (existing?.nameOrder > order) return false;
          const name = display(data.name, 256) || existing?.name;
          remember(areas, areaId, { ...existing, name, nameOrder: order }, 24);
          if (!activeAreaId) activeAreaId = areaId;
          return true;
        }
        case '/client/v1/area/v1/detail/v1/channels': {
          if (!validId(areaId) || !Array.isArray(data)) return false;
          const existing = areas.get(areaId);
          if (existing?.groupsOrder > order) return false;
          const groups = [];
          const seen = new Set();
          let valid = data.length === 0;
          for (const group of data) {
            if (!Array.isArray(group?.channels) || (group.area && group.area !== areaId)) continue;
            const channels = [];
            for (const channel of group.channels) {
              if (!validId(channel?.id) || seen.has(channel.id)) continue;
              const channelArea = channel.areaId || channel.area;
              const channelGroup = channel.groupId || channel.parentId;
              if (channelArea && channelArea !== areaId) continue;
              if (channelGroup && group.id && channelGroup !== group.id) continue;
              const name = display(channel.name, 256);
              if (!name) continue;
              seen.add(channel.id);
              channels.push({ id: channel.id, name, type: channel.type });
            }
            if (!group.channels.length || channels.length) valid = true;
            if (channels.length) groups.push({ name: display(group.name, 256), channels });
          }
          if (!valid || (!groups.length && data.some((group) => group?.channels?.length))) return false;
          remember(areas, areaId, { ...existing, groups, groupsOrder: order }, 24);
          activate(areaId, undefined, order);
          return true;
        }
        case '/im/session/v2/messageBefore': {
          const channelId = url.searchParams.get('channel');
          if (!validId(areaId) || !validId(channelId) || !Array.isArray(data.messages)) return false;
          const previous = histories.get(channelId);
          if (previous && previous.areaId !== areaId) return false;
          const messages = new Map(previous?.messages.map((message) => [message.id, message]));
          for (const item of data.messages) {
            // Oopz scopes history by the request; the records can omit it.
            if (!validId(item?.messageId) || item.messageId === '0') continue;
            if (item.recall === true) {
              messages.delete(item.messageId);
              continue;
            }
            messages.set(item.messageId, {
              id: item.messageId,
              personId: item.person,
              text: item.type === 'TEXT' ? display(item.text, 12_000) : '',
              timestamp: timestamp(item.timestamp),
            });
          }
          const latest = [...messages.values()]
            .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0)).slice(-150);
          remember(histories, channelId, { areaId, messages: latest }, 24);
          if (!areas.has(areaId)) remember(areas, areaId, {}, 24);
          const firstObservedPage = !activeChannelId && (!activeAreaId || !activeOrder || activeAreaId === areaId);
          if (!url.searchParams.get('messageId') || firstObservedPage) activate(areaId, channelId, order);
          return true;
        }
        case '/client/v1/person/v1/personInfos': {
          if (!Array.isArray(data)) return false;
          for (const person of data) {
            if (validId(person?.uid) && typeof person.name === 'string' && person.name) {
              remember(people, person.uid, display(person.name, 256), 1024);
            }
          }
          return true;
        }
        default:
          return false;
      }
    }

    return {
      areas,
      subscriptions,
      histories,
      people,
      consume,
      get activeAreaId() { return activeAreaId; },
      get activeChannelId() { return activeChannelId; },
      clear(order) {
        areas.clear();
        subscriptions.clear();
        histories.clear();
        people.clear();
        activeAreaId = undefined;
        activeChannelId = undefined;
        activeOrder = 0;
        clearedAt = order;
      },
    };
  }

  function createReaderView(openNative) {
    const element = document.createElement('div');
    element.id = 'oopa-reader';
    element.hidden = true;
    element.innerHTML = `
      <header>
        <div><p id="oopa-reader-caption" hidden></p><h1 id="oopa-reader-title">频道</h1></div>
        <button type="button" id="oopa-reader-native">打开 Oopz</button>
      </header>
      <main aria-labelledby="oopa-reader-title">
        <section id="oopa-reader-channels">
          <select id="oopa-reader-area" aria-label="选择域" hidden></select>
          <div id="oopa-reader-channel-list"></div>
        </section>
        <section id="oopa-reader-messages" hidden></section>
        <details id="oopa-reader-diagnostics" hidden>
          <summary>查看诊断</summary>
          <textarea readonly aria-label="Oopa 诊断摘要"></textarea>
          <button type="button">复制诊断</button>
          <p role="status"></p>
        </details>
      </main>
      <nav aria-label="Oopa 移动导航">
        <button type="button" data-reader-tab="channels" aria-pressed="true">频道</button>
        <button type="button" data-reader-tab="messages" aria-pressed="false">消息</button>
      </nav>`;

    const title = element.querySelector('#oopa-reader-title');
    const caption = element.querySelector('#oopa-reader-caption');
    const nativeButton = element.querySelector('#oopa-reader-native');
    const scroll = element.querySelector('main');
    const channels = element.querySelector('#oopa-reader-channels');
    const channelList = element.querySelector('#oopa-reader-channel-list');
    const areaSelect = element.querySelector('#oopa-reader-area');
    const messages = element.querySelector('#oopa-reader-messages');
    const diagnostics = element.querySelector('#oopa-reader-diagnostics');
    const diagnosticText = diagnostics.querySelector('textarea');
    const diagnosticStatus = diagnostics.querySelector('[role="status"]');
    const tabs = [...element.querySelectorAll('[data-reader-tab]')];
    const timeFormat = new Intl.DateTimeFormat('zh-CN', {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
    let areaId;
    let channelId;
    let panel = 'channels';
    let followNative = true;
    let renderedHistory;
    let scheduled = 0;

    function renderDiagnostics() {
      const fetchActive = window.fetch === captureHooks?.fetch ? '在位' : '已变更';
      const xhrActive = XMLHttpRequest.prototype.open === captureHooks?.open ? '在位' : '已变更';
      diagnosticText.value = [
        'Oopa 0.2.2 · 新版',
        `捕获入口 Fetch ${fetchActive}，XHR ${xhrActive}`,
        `已读取 ${reader.areas.size} 个域的数据，${reader.histories.size} 个频道的记录`,
        '浏览器请求 / 捕获 / 已读 / 结构不符 / 失败',
        ...Array.from(readerStats, ([name, stats]) =>
          `${name} ${stats.seen} / ${stats.matched} / ${stats.applied} / ${stats.invalid} / ${stats.failed}`),
      ].join('\n');
    }

    diagnostics.addEventListener('toggle', () => {
      if (diagnostics.open) renderDiagnostics();
    });
    diagnostics.querySelector('button').addEventListener('click', async () => {
      renderDiagnostics();
      try {
        await navigator.clipboard.writeText(diagnosticText.value);
        diagnosticStatus.textContent = '已复制';
      } catch {
        diagnosticText.focus();
        diagnosticText.select();
        diagnosticStatus.textContent = '可长按上方摘要复制';
      }
    });

    nativeButton.addEventListener('click', () => {
      const currentChat = panel === 'messages' && areaId === reader.activeAreaId &&
        channelId && channelId === reader.activeChannelId;
      openNative(!reader.activeAreaId || currentChat ? 'content' : 'list');
    });
    areaSelect.addEventListener('change', () => {
      followNative = false;
      areaId = areaSelect.value;
      channelId = undefined;
      render();
    });
    for (const tab of tabs) {
      tab.addEventListener('click', () => {
        panel = tab.dataset.readerTab;
        if (panel === 'messages' && !channelId) {
          const recent = recentHistoryChannel();
          if (recent) {
            selectChannel(recent);
            return;
          }
        }
        render();
      });
    }

    function recentHistoryChannel() {
      let recent;
      for (const [id, history] of reader.histories) {
        if (history.areaId === areaId) recent = id;
      }
      return recent;
    }

    function selectChannel(id) {
      followNative = false;
      channelId = id;
      panel = 'messages';
      render();
    }

    function status(target, label, action, onClick) {
      const block = document.createElement('div');
      block.className = 'oopa-reader-status';
      const message = document.createElement('p');
      message.textContent = label;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = action;
      button.addEventListener('click', onClick);
      block.append(message, button);
      target.append(block);
    }

    function renderChannels(area, choices) {
      areaSelect.hidden = choices.size < 2;
      areaSelect.replaceChildren();
      for (const [id, name] of choices) {
        areaSelect.add(new Option(name, id, false, id === areaId));
      }
      channelList.replaceChildren();

      if (!area?.groups?.length) {
        const availableHistory = recentHistoryChannel();
        if (availableHistory) {
          status(channelList, '暂未收到频道列表，可以先查看已加载的消息。',
            '查看消息', () => selectChannel(availableHistory));
        } else {
          const label = area?.groups ? 'Oopz 返回的频道列表为空。' :
            '暂未收到频道列表。可以回到 Oopz，切换到一个文字频道后再试。';
          status(channelList, label, '打开 Oopz 域列表', () => openNative('list'));
        }
        return;
      }
      for (const group of area.groups) {
        if (group.name) {
          const title = document.createElement('h2');
          title.textContent = group.name;
          channelList.append(title);
        }
        for (const channel of group.channels) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'oopa-channel';
          const symbol = document.createElement('span');
          symbol.setAttribute('aria-hidden', 'true');
          symbol.textContent = channel.type === 'VOICE' ? '♪' : '#';
          const label = document.createElement('span');
          label.textContent = channel.name;
          button.append(symbol, label);
          button.addEventListener('click', () => selectChannel(channel.id));
          channelList.append(button);
        }
      }
    }

    function renderMessages(channel, history) {
      const nearBottom = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 48;
      const jumpToLatest = renderedHistory !== channelId || nearBottom;
      renderedHistory = channelId;
      messages.replaceChildren();

      if (channel?.type === 'VOICE') {
        status(messages, '打开 Oopz 的频道列表，即可进入这个语音频道。',
          '去 Oopz 加入语音', () => openNative('list'));
        return;
      }
      if (!history) {
        status(messages, '暂未收到消息记录。可以回到 Oopz，切换到一个文字频道后再试。',
          '去 Oopz 选择频道', () => openNative('list'));
        return;
      }
      if (!history.messages.length) {
        status(messages, 'Oopz 这次加载的记录里没有消息。', '查看 Oopz 频道', () => openNative('content'));
        return;
      }

      for (const message of history.messages) {
        const article = document.createElement('article');
        const meta = document.createElement('div');
        const sender = document.createElement('strong');
        sender.textContent = reader.people.get(message.personId) || '频道成员';
        meta.append(sender);
        if (message.timestamp !== null) {
          const time = document.createElement('time');
          time.dateTime = new Date(message.timestamp).toISOString();
          time.textContent = timeFormat.format(message.timestamp);
          meta.append(time);
        }
        const text = document.createElement('p');
        text.textContent = message.text || '请在 Oopz 查看这条消息。';
        article.append(meta, text);
        messages.append(article);
      }
      if (jumpToLatest) scroll.scrollTop = scroll.scrollHeight;
    }

    function render() {
      if (element.hidden) return;
      const choices = new Map(reader.subscriptions);
      for (const [id, area] of reader.areas) {
        if (area.name || !choices.has(id)) choices.set(id, area.name || '域');
      }
      if (followNative && reader.activeAreaId &&
          (areaId !== reader.activeAreaId || channelId !== reader.activeChannelId)) {
        areaId = reader.activeAreaId;
        channelId = reader.activeChannelId;
        panel = channelId ? 'messages' : 'channels';
      }
      if (!choices.has(areaId) && (!areaId || areaId !== reader.activeAreaId)) {
        areaId = choices.keys().next().value;
        channelId = undefined;
      }
      const area = reader.areas.get(areaId);
      const channel = area?.groups?.flatMap((group) => group.channels).find((item) => item.id === channelId);
      const cachedHistory = reader.histories.get(channelId);
      const history = cachedHistory?.areaId === areaId ? cachedHistory : undefined;
      const reading = panel === 'messages';
      title.textContent = reading ? (channel?.name || (history ? '文字频道' : '消息')) : '频道';
      const context = [area?.name || reader.subscriptions.get(areaId), reading && history ? '已加载的消息' : '']
        .filter(Boolean).join(' · ');
      caption.textContent = context;
      caption.hidden = !context;
      channels.hidden = reading;
      messages.hidden = !reading;
      diagnostics.hidden = reading ? Boolean(history) || channel?.type === 'VOICE' : Boolean(area?.groups?.length);
      if (diagnostics.open && !diagnostics.hidden) renderDiagnostics();
      for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.readerTab === panel));
      if (reading) renderMessages(channel, history);
      else {
        renderedHistory = undefined;
        renderChannels(area, choices);
      }
    }

    function scheduleRender() {
      if (element.hidden || scheduled) return;
      scheduled = requestAnimationFrame(() => {
        scheduled = 0;
        render();
      });
    }
    readerEvents.addEventListener('change', scheduleRender);

    return {
      element,
      show() {
        followNative = true;
        areaId = undefined;
        channelId = undefined;
        panel = 'channels';
        element.hidden = false;
        render();
      },
      clear() {
        element.hidden = true;
        areaSelect.replaceChildren();
        channelList.replaceChildren();
        messages.replaceChildren();
        caption.textContent = '';
        title.textContent = '频道';
      },
      dispose() {
        readerEvents.removeEventListener('change', scheduleRender);
        cancelAnimationFrame(scheduled);
      },
    };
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
          <a id="oopa-preview" ${reader ? 'hidden' : ''}>新版</a>
          <a id="oopa-original">原版</a>
        </div>
        <div id="oopa-tabs">
          <button type="button" data-view="list" aria-pressed="false">列表</button>
          <button type="button" data-view="content" aria-pressed="false">内容</button>
          <button type="button" data-view="right" aria-pressed="false">右侧</button>
          <button type="button" data-view="overview" aria-pressed="false">全览</button>
          <button type="button" id="oopa-more" aria-expanded="false" aria-controls="oopa-position">调整</button>
          <button type="button" id="oopa-reader-return" hidden>新版</button>
        </div>
      </nav>`;
    document.body.append(mobile);

    const stage = mobile.querySelector('#oopa-stage');
    const host = mobile.querySelector('#oopa-host');
    const controls = mobile.querySelector('#oopa-controls');
    const position = mobile.querySelector('#oopa-position');
    const pan = mobile.querySelector('#oopa-pan');
    const preview = mobile.querySelector('#oopa-preview');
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

    const readingView = reader ? createReaderView((nativeView) => {
      readingView.element.hidden = true;
      stage.inert = false;
      controls.inert = false;
      selected = login ? 'content' : nativeView;
      layout();
    }) : null;
    if (readingView) {
      mobile.append(readingView.element);
      const returnButton = mobile.querySelector('#oopa-reader-return');
      returnButton.hidden = false;
      const showReader = () => {
        stage.inert = true;
        controls.inert = true;
        readingView.show();
      };
      returnButton.addEventListener('click', showReader);
      if (!login) showReader();
    }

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
    const updateModeLinks = () => {
      const url = new URL(location.href);
      url.searchParams.set('oopa', 'off');
      original.href = url.href;
      url.searchParams.set('oopa', 'mobile');
      preview.href = url.href;
    };
    const onRouteChange = () => {
      const current = isLogin();
      if (current === login) return;
      login = current;
      if (login && readingView) {
        reader.clear(readerRequestOrder);
        readingView.clear();
        stage.inert = false;
        controls.inert = false;
      }
      selected = 'content';
      layout();
    };
    for (const link of [original, preview]) {
      link.addEventListener('focus', updateModeLinks);
      link.addEventListener('pointerdown', updateModeLinks);
    }
    updateModeLinks();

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
        readingView?.dispose();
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
