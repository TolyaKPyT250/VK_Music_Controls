(() => {
  if (window.__vkMusicControlsV27) return;
  window.__vkMusicControlsV27 = true;

  const state = {
    speed: 1,
    pitch: 0,
    preserve: true,
    panel: null,
    trigger: null,
    mediaCount: 0,
    isInstalling: false
  };

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  function sendApplyToMain() {
    window.postMessage({
      __vkmc: true,
      type: 'APPLY',
      speed: state.speed,
      pitch: state.pitch,
      preserve: state.preserve
    }, '*');
  }

  function saveState() {
    try {
      chrome.storage.local.set({
        vkmc: {
          speed: state.speed,
          pitch: state.pitch,
          preserve: state.preserve
        }
      });
    } catch {}
  }

  function updateReadouts() {
    if (!state.panel) return;
    const speedEl = state.panel.querySelector('[data-vkmc-speed-value]');
    const pitchEl = state.panel.querySelector('[data-vkmc-pitch-value]');
    const actualEl = state.panel.querySelector('[data-vkmc-actual]');
    const statusEl = state.panel.querySelector('[data-vkmc-status]');

    if (speedEl) speedEl.textContent = state.speed.toFixed(2) + '×';
    if (pitchEl) {
      const p = state.pitch;
      pitchEl.textContent = (p > 0 ? '+' : '') + p + ' полутонов';
    }

    if (actualEl) {
      const ratio = Math.pow(2, state.pitch / 12);
      let targetRate;
      let mode;

      if (state.preserve && state.pitch === 0) {
        targetRate = state.speed;
        mode = 'тон сохраняется';
      } else if (state.preserve && state.pitch !== 0) {
        targetRate = state.speed * ratio;
        mode = 'тон ' + (state.pitch > 0 ? '+' : '') + state.pitch + ' пт (темп тоже меняется)';
      } else {
        targetRate = state.speed * ratio;
        mode = 'тон и темп связаны';
      }

      const clamped = clamp(targetRate, 0.25, 4);
      actualEl.textContent = 'Итог: ' + clamped.toFixed(2) + '× · ' + mode;
    }

    if (statusEl) {
      if (state.mediaCount > 0) {
        statusEl.textContent = '✓ Аудио VK захвачено, применяется на лету';
        statusEl.style.color = '#7cd992';
      } else {
        statusEl.textContent = 'Ожидание аудиопотока VK…';
        statusEl.style.color = '#aeb8c7';
      }
    }

    if (state.trigger) {
      const isActive =
        Math.abs(state.speed - 1) > 0.001 ||
        state.pitch !== 0 ||
        !state.preserve;
      state.trigger.classList.toggle('vkmc-active', isActive);
    }
  }

  function syncPanelUI() {
    if (!state.panel) return;
    const speed = state.panel.querySelector('[data-vkmc-speed]');
    const pitch = state.panel.querySelector('[data-vkmc-pitch]');
    const preserve = state.panel.querySelector('[data-vkmc-preserve]');
    if (speed) speed.value = String(state.speed);
    if (pitch) pitch.value = String(state.pitch);
    if (preserve) preserve.checked = state.preserve;
    updateReadouts();
  }

  function makePanel() {
    const panel = document.createElement('div');
    panel.className = 'vkmc-panel';
    panel.innerHTML = `
      <div class="vkmc-head">
        <span>♫ Настройки звука</span>
        <button class="vkmc-close" type="button" aria-label="Закрыть">×</button>
      </div>
      <label class="vkmc-label"><span>Скорость</span><b data-vkmc-speed-value>1.00×</b></label>
      <input data-vkmc-speed type="range" min="0.5" max="2.5" step="0.05" value="1">
      <label class="vkmc-label"><span>Тональность</span><b data-vkmc-pitch-value>0 полутонов</b></label>
      <input data-vkmc-pitch type="range" min="-12" max="12" step="1" value="0">
      <label class="vkmc-check"><input data-vkmc-preserve type="checkbox" checked> Сохранять тон при изменении скорости</label>
      <div class="vkmc-actual" data-vkmc-actual>Итог: 1.00×</div>
      <div class="vkmc-status" data-vkmc-status>Ожидание аудиопотока VK…</div>
      <button class="vkmc-reset" type="button">Сбросить</button>
      <div class="vkmc-note">Изменения применяются сразу во время воспроизведения.</div>
    `;

    panel.querySelector('[data-vkmc-speed]').addEventListener('input', (e) => {
      state.speed = Number(e.target.value);
      updateReadouts();
      sendApplyToMain();
      saveState();
    });

    panel.querySelector('[data-vkmc-pitch]').addEventListener('input', (e) => {
      state.pitch = Number(e.target.value);
      updateReadouts();
      sendApplyToMain();
      saveState();
    });

    panel.querySelector('[data-vkmc-preserve]').addEventListener('change', (e) => {
      state.preserve = e.target.checked;
      updateReadouts();
      sendApplyToMain();
      saveState();
    });

    panel.querySelector('.vkmc-reset').addEventListener('click', () => {
      state.speed = 1;
      state.pitch = 0;
      state.preserve = true;
      syncPanelUI();
      sendApplyToMain();
      saveState();
    });

    panel.querySelector('.vkmc-close').addEventListener('click', () => {
      panel.classList.remove('vkmc-open');
    });

    panel.addEventListener('click', (e) => e.stopPropagation());
    state.panel = panel;
    return panel;
  }

  function positionPanel(trigger) {
    if (!state.panel) return;
    const rect = trigger.getBoundingClientRect();
    const panelWidth = 280;
    const panelHeight = 300;
    const left = Math.max(8, Math.min(window.innerWidth - panelWidth - 8, rect.right - panelWidth));
    const top = Math.max(8, Math.min(window.innerHeight - panelHeight, rect.bottom + 8));
    state.panel.style.left = left + 'px';
    state.panel.style.top = top + 'px';
  }

  /* ======= Поиск верхнего плеера по таймеру 0:21 и ряду иконок ======= */
  function findTimeLeavesInTop() {
    const result = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const txt = (node.nodeValue || '').trim();
      if (!/^\d{1,2}:\d{2}$/.test(txt)) continue;
      const el = node.parentElement;
      if (!el || el.closest('.vkmc-panel')) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.top >= 0 && r.top < 190 && r.bottom > 0) {
        result.push(el);
      }
    }
    return result;
  }

  function findTopPlayer() {
    const timeEls = findTimeLeavesInTop();

    let best = null;
    let bestScore = -1;

    for (const timeEl of timeEls) {
      let cur = timeEl.parentElement;
      for (let i = 0; i < 10 && cur && cur !== document.body; i++) {
        const r = cur.getBoundingClientRect();
        if (
          r.width >= 450 &&
          r.width <= 1400 &&
          r.height >= 40 &&
          r.height <= 120 &&
          r.top >= 0 &&
          r.top <= 180
        ) {
          const controlsCount = cur.querySelectorAll('svg, button, [role="button"]').length;
          if (controlsCount >= 6) {
            // Проверяем, что внутри реально есть кнопка play/pause или несколько иконок
            let score = controlsCount * 2;
            score += Math.min(20, r.width / 50);
            // Приоритет элементу, у которого position fixed/sticky или родитель fixed/sticky
            let p = cur;
            for (let j = 0; j < 4 && p && p !== document.body; j++) {
              const pos = getComputedStyle(p).position;
              if (pos === 'fixed' || pos === 'sticky') {
                score += 30;
                break;
              }
              p = p.parentElement;
            }
            if (score > bestScore) {
              bestScore = score;
              best = cur;
            }
          }
        }
        cur = cur.parentElement;
      }
    }

    return best;
  }

  function findTimeElementInPlayer(player) {
    const walker = document.createTreeWalker(player, NodeFilter.SHOW_TEXT);
    let node;
    let best = null;
    while ((node = walker.nextNode())) {
      const txt = (node.nodeValue || '').trim();
      if (/^\d{1,2}:\d{2}$/.test(txt) && node.parentElement) {
        best = node.parentElement;
        break;
      }
    }
    return best;
  }

  function findMountPoint(player) {
    const timeEl = findTimeElementInPlayer(player);
    if (!timeEl) {
      return { container: player, before: null };
    }

    // Поднимаемся от 0:21 до обёртки времени (ширина < 90px)
    let timeBlock = timeEl;
    while (
      timeBlock.parentElement &&
      timeBlock.parentElement !== player &&
      timeBlock.parentElement.getBoundingClientRect().width < 90 &&
      timeBlock.parentElement.children.length <= 2
    ) {
      timeBlock = timeBlock.parentElement;
    }

    const container = timeBlock.parentElement || player;

    // Ищем кнопку Тт / ♪ слева от таймера (предыдущие соседи в ряду)
    let prev = timeBlock.previousElementSibling;
    let ttNode = null;

    for (let i = 0; i < 4 && prev; i++) {
      if (
        prev.matches('button, [role="button"], a') ||
        prev.querySelector('svg, button, [role="button"]')
      ) {
        ttNode = prev;
        // Нам нужна именно кнопка Тт (ближайшая слева)
        break;
      }
      prev = prev.previousElementSibling;
    }

    if (ttNode && ttNode.parentElement === container) {
      // Вставляем перед кнопкой Тт (между ♪ и Тт) либо после неё?
      // Перед Тт — рядом с ♪; если хотите после Тт — замените ttNode на ttNode.nextSibling.
      return { container, before: ttNode };
    }

    // Если нашли Тт, но он вложен глубже — вставляем перед timeBlock (после Тт)
    return { container, before: timeBlock };
  }

  function removeStrayTriggers(keepTrigger) {
    document.querySelectorAll('.vkmc-trigger').forEach((el) => {
      if (el !== keepTrigger) el.remove();
    });
  }

  function install() {
    if (state.isInstalling) return;
    const player = findTopPlayer();
    if (!player) return;

    state.isInstalling = true;
    try {
      if (!state.panel) {
        makePanel();
      }
      if (!state.panel.isConnected) {
        document.body.appendChild(state.panel);
      }

      if (!state.trigger) {
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'vkmc-trigger';
        trigger.title = 'Скорость и тональность';
        trigger.setAttribute('aria-label', 'Скорость и тональность');
        trigger.innerHTML = `
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M10 17.2V6.6l8-2v8.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="7.5" cy="17.2" r="2.5" fill="currentColor"/>
           <circle cx="15.5" cy="15.8" r="2.5" fill="currentColor"/>
         </svg>
       `;

        trigger.addEventListener('click', (e) => {
          e.stopPropagation();
          const isOpen = state.panel.classList.toggle('vkmc-open');
          if (isOpen) positionPanel(trigger);
       });

        state.trigger = trigger;
      }

      removeStrayTriggers(state.trigger);

      const mount = findMountPoint(player);
      if (mount.before) {
        if (
          state.trigger.parentElement !== mount.container ||
          state.trigger.nextElementSibling !== mount.before
        ) {
          mount.container.insertBefore(state.trigger, mount.before);
        }
      } else {
        if (state.trigger.parentElement !== mount.container) {
          mount.container.appendChild(state.trigger);
        }
      }

      updateReadouts();
    } finally {
      state.isInstalling = false;
    }
  }

  /* ======= События и связь ======= */
  document.addEventListener('click', () => {
    if (state.panel) state.panel.classList.remove('vkmc-open');
  });

  window.addEventListener('message', (e) => {
    const data = e.data;
    if (!data || data.__vkmc !== true || data.type !== 'STATUS') return;
    state.mediaCount = Number(data.mediaCount) || 0;
    updateReadouts();
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return;

    if (msg.type === 'VKMC_SET') {
      state.speed = clamp(Number(msg.speed) || 1, 0.25, 4);
      state.pitch = clamp(Number(msg.pitch) || 0, -12, 12);
      if (typeof msg.preserve === 'boolean') state.preserve = msg.preserve;

      syncPanelUI();
      sendApplyToMain();
      saveState();
      sendResponse({ ok: true });
    } else if (msg.type === 'VKMC_GET') {
      sendResponse({
        speed: state.speed,
        pitch: state.pitch,
        preserve: state.preserve
      });
    }
    return true;
  });

  try {
    chrome.storage.local.get(['vkmc'], (res) => {
      const saved = res && res.vkmc;
      if (saved) {
        state.speed = clamp(Number(saved.speed) || 1, 0.25, 4);
        state.pitch = clamp(Number(saved.pitch) || 0, -12, 12);
        state.preserve = saved.preserve !== false;
        syncPanelUI();
        sendApplyToMain();
      }
    });
  } catch {}

  let installTimer = null;
  function scheduleInstall() {
    if (installTimer) return;
    installTimer = setTimeout(() => {
      installTimer = null;
      install();
    }, 200);
  }

  const observer = new MutationObserver((mutations) => {
    if (state.isInstalling) return;
    const onlyOurs = mutations.every((m) => {
      const nodes = [...m.addedNodes, ...m.removedNodes];
      return nodes.every((n) => {
        if (n.nodeType !== 1) return true;
        return n.classList && (
          n.classList.contains('vkmc-panel') ||
          n.classList.contains('vkmc-trigger')
        );
      });
    });
    if (onlyOurs) return;
    scheduleInstall();
  });

  observer.observe(document.documentElement, { childList: true, subtree: true });

  document.addEventListener(
    'play',
    () => {
      sendApplyToMain();
      scheduleInstall();
    },
    true
  );

  window.addEventListener('resize', () => {
    if (state.trigger && state.panel && state.panel.classList.contains('vkmc-open')) {
      positionPanel(state.trigger);
    }
  });

  install();
  sendApplyToMain();
  setInterval(install, 1000);
})();