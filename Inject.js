(() => {
  if (window.__vkmcInjectV210) return;
  window.__vkmcInjectV210 = true;

  const mediaSet = new Set();
  const desired = {
    speed: 1,
    pitch: 0,
    preserve: true,
    crossfade: 4,
    active: false,
    rate: 1,
    preservesPitch: true
  };

  let lastCrossfadeInfo = { count: 0, lastAt: 0, duration: 0, mode: 'idle' };

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const pitchFactor = () => Math.pow(2, desired.pitch / 12);

  const descRate = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
  const descPreserves = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'preservesPitch');
  const descWebkit = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'webkitPreservesPitch');
  const descMoz = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'mozPreservesPitch');
  const descVol = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
  const descSrc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');

  const origVolGet = descVol && descVol.get;
  const origVolSet = descVol && descVol.set;
  const NativeAudio = window.Audio;

  /* ================= Volume interception ================= */
  try {
    if (descVol && origVolGet && origVolSet) {
      Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
        configurable: true,
        enumerable: descVol.enumerable,
        get() {
          if (this.__vkmcBaseVolume !== undefined) return this.__vkmcBaseVolume;
          return origVolGet.call(this);
        },
        set(v) {
          const n = clamp(Number(v) || 0, 0, 1);
          this.__vkmcBaseVolume = n;
          const gain = this.__vkmcFadeGain !== undefined ? this.__vkmcFadeGain : 1;
          origVolSet.call(this, clamp(n * gain, 0, 1));
        }
      });
    }
  } catch {}

  function initVolumeState(media) {
    if (!media) return;
    if (media.__vkmcIsGhost) {
      if (media.__vkmcFadeGain === undefined) media.__vkmcFadeGain = 1;
      return;
    }
    if (media.__vkmcBaseVolume === undefined) {
      try {
        let v = origVolGet ? origVolGet.call(media) : 1;
        if (!isFinite(v)) v = 1;
        if (v <= 0.001 && media.__vkmcFadeGain !== undefined && media.__vkmcFadeGain <= 0.001) v = 1;
        media.__vkmcBaseVolume = clamp(v, 0, 1);
      } catch {
        media.__vkmcBaseVolume = 1;
      }
    }
    if (media.__vkmcFadeGain === undefined) media.__vkmcFadeGain = 1;
  }

  function getBaseVolume(media) {
    initVolumeState(media);
    return media.__vkmcBaseVolume !== undefined ? media.__vkmcBaseVolume : 1;
  }

  function setRawVolume(media, v) {
    try { origVolSet.call(media, clamp(v, 0, 1)); } catch {}
  }

  function applyGainNow(media, gain) {
    if (!media) return;
    media.__vkmcFadeGain = clamp(gain, 0, 1);
    const base = getBaseVolume(media);
    setRawVolume(media, clamp(base * media.__vkmcFadeGain, 0, 1));
  }

  function clearFadeTimer(media) {
    if (!media) return;
    if (media.__vkmcFadeTimer) {
      clearInterval(media.__vkmcFadeTimer);
      media.__vkmcFadeTimer = null;
    }
  }

  function fadeElementGain(media, fromGain, toGain, durationMs, curve = 'linear', onDone) {
    if (!media) return;
    clearFadeTimer(media);
    if (durationMs <= 25) {
      applyGainNow(media, toGain);
      if (onDone) onDone();
      return;
    }
    const start = performance.now();
    applyGainNow(media, fromGain);
    media.__vkmcFadeTimer = setInterval(() => {
      const t = clamp((performance.now() - start) / durationMs, 0, 1);
      let factor;
      if (curve === 'out') factor = Math.cos(t * Math.PI / 2);
      else if (curve === 'in') factor = Math.sin(t * Math.PI / 2);
      else factor = 0.5 - 0.5 * Math.cos(Math.PI * t);

      applyGainNow(media, fromGain + (toGain - fromGain) * factor);
      if (t >= 1) {
        clearFadeTimer(media);
        applyGainNow(media, toGain);
        if (onDone) onDone();
      }
    }, 25);
  }

  /* ================= Helpers ================= */
  function getMediaSrc(media) {
    if (!media) return '';
    try { return media.currentSrc || media.src || media.getAttribute('src') || ''; }
    catch { return ''; }
  }

  function isBlobOrMSE(src) {
    return !src || src.startsWith('blob:') || src.startsWith('mediastream:');
  }

  /* ================= Snapshot ================= */
  let activeSnapshot = null;
  let activeGhost = null;

  function captureSnapshot(media) {
    if (!media || media.__vkmcIsGhost) return;
    const src = getMediaSrc(media);
    if (!src) return;

    initVolumeState(media);
    activeSnapshot = {
      media,
      src,
      time: Math.max(0, media.currentTime || 0),
      duration: media.duration,
      ended: !!media.ended,
      endFading: !!media.__vkmcEndFading,
      baseVolume: getBaseVolume(media),
      rate: media.playbackRate || 1,
      preservesPitch: media.preservesPitch !== false,
      timestamp: Date.now()
    };
  }

  /* ================= Ghost ================= */
  function stopGhost(ghost) {
    if (!ghost) return;
    clearFadeTimer(ghost);
    try { ghost.pause(); ghost.removeAttribute('src'); ghost.load(); } catch {}
    if (activeGhost === ghost) activeGhost = null;
  }

  function spawnGhost(snapshot, fadeMs, onStarted, onFailed) {
    if (!snapshot || isBlobOrMSE(snapshot.src)) {
      if (onFailed) onFailed('unsupported-src');
      return null;
    }
    if (activeGhost) stopGhost(activeGhost);

    const ghost = new NativeAudio();
    ghost.__vkmcIsGhost = true;
    ghost.preload = 'auto';

    try {
      if ('preservesPitch' in ghost) ghost.preservesPitch = snapshot.preservesPitch !== false;
      if ('webkitPreservesPitch' in ghost) ghost.webkitPreservesPitch = snapshot.preservesPitch !== false;
      if ('mozPreservesPitch' in ghost) ghost.mozPreservesPitch = snapshot.preservesPitch !== false;
      ghost.playbackRate = clamp(desired.active ? desired.rate : snapshot.rate, 0.25, 4);
    } catch {}

    ghost.__vkmcBaseVolume = clamp(snapshot.baseVolume ?? 1, 0, 1);
    ghost.__vkmcFadeGain = 0.95;
    setRawVolume(ghost, clamp(ghost.__vkmcBaseVolume * 0.95, 0, 1));

    let settled = false;
    const timeoutMs = Math.max(1500, fadeMs * 0.8);
    const failTimeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        stopGhost(ghost);
        if (onFailed) onFailed('timeout');
      }
    }, timeoutMs);

    const succeed = () => {
      if (settled) return;
      settled = true;
      clearTimeout(failTimeout);
      try { if (ghost.readyState >= 1) ghost.currentTime = snapshot.time; } catch {}
      if (onStarted) onStarted(ghost);
    };

    ghost.addEventListener('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(failTimeout);
      stopGhost(ghost);
      if (onFailed) onFailed('error');
    }, { once: true });

    ghost.addEventListener('loadedmetadata', () => {
      try { ghost.currentTime = snapshot.time; } catch {}
    }, { once: true });

    ghost.addEventListener('canplay', () => {
      try { ghost.currentTime = snapshot.time; } catch {}
      const p = ghost.play();
      if (p && typeof p.then === 'function') {
        p.then(() => succeed()).catch(() => {
          if (settled) return;
          settled = true;
          clearTimeout(failTimeout);
          stopGhost(ghost);
          if (onFailed) onFailed('autoplay-blocked');
        });
      } else succeed();
    }, { once: true });

    activeGhost = ghost;
    ghost.src = snapshot.src;
    try { ghost.load(); } catch {}
    return ghost;
  }

  /* ================= Switch logic ================= */
  function doSwitchFade(newMedia, prev) {
    initVolumeState(newMedia);
    const cf = clamp(desired.crossfade, 0, 12);
    if (cf <= 0 || !prev) {
      applyGainNow(newMedia, 1);
      return;
    }

    const prevSrc = prev.src;
    const newSrc = getMediaSrc(newMedia);
    if (!prevSrc || prevSrc === newSrc) {
      applyGainNow(newMedia, 1);
      return;
    }

    // 1. Автоконец / трек уже доигран: делаем fade-in нового, старый уже был погашен в конце
    if (prev.ended || prev.endFading || (prev.duration && prev.time >= prev.duration - 0.4)) {
      applyGainNow(newMedia, 0);
      fadeElementGain(newMedia, 0, 1, cf * 1000, 'in');
      lastCrossfadeInfo = { count: lastCrossfadeInfo.count + 1, lastAt: Date.now(), duration: cf, mode: 'end-fade' };
      postStatus();
      return;
    }

    // 2. Другой элемент ещё играет в DOM — гасим напрямую
    if (
      prev.media &&
      prev.media !== newMedia &&
      prev.media.isConnected &&
      !prev.media.__vkmcIsGhost &&
      !prev.media.paused &&
      !prev.media.ended
    ) {
      const oldMedia = prev.media;
      const oldGain = oldMedia.__vkmcFadeGain ?? 1;
      applyGainNow(newMedia, 0);
      fadeElementGain(oldMedia, oldGain, 0, cf * 1000, 'out', () => {
        try { oldMedia.pause(); } catch {}
      });
      fadeElementGain(newMedia, 0, 1, cf * 1000, 'in');
      lastCrossfadeInfo = { count: lastCrossfadeInfo.count + 1, lastAt: Date.now(), duration: cf, mode: 'direct-two-elements' };
      postStatus();
      return;
    }

    // 3. Ручное переключение в середине трека: запускаем хвост через ghost,
    // но новый трек сразу плавно наращиваем, чтобы не было тишины.
    applyGainNow(newMedia, 0);
    fadeElementGain(newMedia, 0, 1, cf * 1000, 'in');

    spawnGhost(
      prev,
      cf * 1000,
      (ghost) => {
        fadeElementGain(ghost, 0.95, 0, cf * 1000, 'out', () => stopGhost(ghost));
        lastCrossfadeInfo = { count: lastCrossfadeInfo.count + 1, lastAt: Date.now(), duration: cf, mode: 'ghost' };
        postStatus();
      },
      (reason) => {
        lastCrossfadeInfo = { count: lastCrossfadeInfo.count + 1, lastAt: Date.now(), duration: 0, mode: 'fallback-' + reason };
        postStatus();
      }
    );
  }

  let switchingLock = false;

  function handleTrackPlay(media) {
    if (!media || media.__vkmcIsGhost) return;
    initVolumeState(media);
    const src = getMediaSrc(media);
    if (!src) return;

    const now = Date.now();
    const prev = activeSnapshot;
    const isNewTrack = !prev || prev.src !== src || prev.media !== media;

    if (isNewTrack) {
      const recent = prev && (now - prev.timestamp < 8000);
      const hadPrev = prev && prev.src && prev.src !== src;

      if (recent && hadPrev && desired.crossfade > 0 && !switchingLock) {
        switchingLock = true;
        try { doSwitchFade(media, prev); }
        finally { setTimeout(() => { switchingLock = false; }, 150); }
      } else {
        clearFadeTimer(media);
        applyGainNow(media, 1);
      }

      media.__vkmcEndFading = false;
      activeSnapshot = {
        media,
        src,
        time: Math.max(0, media.currentTime || 0),
        duration: media.duration,
        ended: !!media.ended,
        endFading: false,
        baseVolume: getBaseVolume(media),
        rate: media.playbackRate || 1,
        preservesPitch: media.preservesPitch !== false,
        timestamp: now
      };
    } else {
      if (!media.__vkmcEndFading) {
        clearFadeTimer(media);
        applyGainNow(media, 1);
      }
      captureSnapshot(media);
    }
  }

  /* ================= Speed / Pitch ================= */
  function computeTarget() {
    const ratio = pitchFactor();
    const p = desired.preserve;
    const pitch = desired.pitch;
    const speed = desired.speed;

    let targetRate, targetPreservesPitch;
    if (p && pitch === 0) {
      targetRate = speed;
      targetPreservesPitch = true;
    } else {
      targetRate = speed * ratio;
      targetPreservesPitch = false;
    }
    desired.rate = clamp(targetRate, 0.25, 4);
    desired.preservesPitch = targetPreservesPitch;
  }

  function enforceMedia(media) {
    if (!desired.active || !media || media.__vkmcIsGhost) return;
    try {
      if (descRate) descRate.set.call(media, desired.rate);
      if (descPreserves) descPreserves.set.call(media, desired.preservesPitch);
      if (descWebkit) descWebkit.set.call(media, desired.preservesPitch);
      if (descMoz) descMoz.set.call(media, desired.preservesPitch);
      media.preservesPitch = desired.preservesPitch;
      if ('webkitPreservesPitch' in media) media.webkitPreservesPitch = desired.preservesPitch;
      if ('mozPreservesPitch' in media) media.mozPreservesPitch = desired.preservesPitch;
    } catch {}
  }

  function lockMedia(media) {
    if (!media || media.__vkmcIsGhost || media.__vkmcLockedV210) return;
    media.__vkmcLockedV210 = true;
    initVolumeState(media);

    try {
      if (descRate) {
        Object.defineProperty(media, 'playbackRate', {
          configurable: true, enumerable: true,
          get() { return descRate.get.call(media); },
          set(v) { descRate.set.call(media, desired.active ? desired.rate : v); }
        });
      }
    } catch {}

    try {
      if (descPreserves) {
        Object.defineProperty(media, 'preservesPitch', {
          configurable: true, enumerable: true,
          get() { return descPreserves.get.call(media); },
          set(v) { descPreserves.set.call(media, desired.active ? desired.preservesPitch : v); }
        });
      }
    } catch {}

    const reapply = () => { enforceMedia(media); if (!media.paused && !media.ended) captureSnapshot(media); };
    media.addEventListener('ratechange', reapply);
    media.addEventListener('play', () => { reapply(); handleTrackPlay(media); });
    media.addEventListener('playing', () => { reapply(); handleTrackPlay(media); });
    media.addEventListener('loadedmetadata', reapply);
    media.addEventListener('canplay', reapply);
    media.addEventListener('emptied', reapply);

    media.addEventListener('timeupdate', () => {
      if (media.__vkmcIsGhost) return;
      captureSnapshot(media);

      // Плавное затухание в конце трека (работает без ghost)
      const cf = clamp(desired.crossfade, 0, 12);
      const dur = media.duration;
      const ct = media.currentTime;
      const rate = media.playbackRate || 1;

      if (cf > 0 && isFinite(dur) && dur > cf * rate + 0.5) {
        const remWall = (dur - ct) / Math.max(0.25, rate);
        if (remWall <= cf && remWall >= 0) {
          const gain = clamp(remWall / cf, 0, 1);
          applyGainNow(media, gain);
          media.__vkmcEndFading = true;
        } else if (media.__vkmcEndFading && remWall > cf + 0.5) {
          applyGainNow(media, 1);
          media.__vkmcEndFading = false;
        }
      } else {
        media.__vkmcEndFading = false;
        applyGainNow(media, 1);
      }
    });

    media.addEventListener('ended', () => {
      if (media.__vkmcIsGhost) return;
      media.__vkmcEndFading = true;
      applyGainNow(media, 0);
      captureSnapshot(media);
      lastCrossfadeInfo = { count: lastCrossfadeInfo.count, lastAt: Date.now(), duration: 0, mode: 'ended-ready' };
      postStatus();
    });

    media.addEventListener('pause', () => {
      if (media.__vkmcIsGhost) return;
      captureSnapshot(media);
    });
  }

  /* ================= Status & hooks ================= */
  let statusTimer = null;
  function postStatus() {
    if (statusTimer) return;
    statusTimer = setTimeout(() => {
      statusTimer = null;
      window.postMessage({
        __vkmc: true, type: 'STATUS',
        mediaCount: mediaSet.size,
        appliedRate: desired.rate,
        preservesPitch: desired.preservesPitch,
        active: desired.active,
        crossfade: desired.crossfade,
        lastCrossfade: lastCrossfadeInfo
      }, '*');
    }, 50);
  }

  function registerMedia(media) {
    if (!media || media.__vkmcIsGhost || mediaSet.has(media)) return;
    mediaSet.add(media);
    lockMedia(media);
    enforceMedia(media);
    postStatus();
  }

  function scanMedia() { document.querySelectorAll('audio, video').forEach(registerMedia); }

  function resetCrossfade() {
    if (activeGhost) stopGhost(activeGhost);
    mediaSet.forEach((media) => {
      clearFadeTimer(media);
      initVolumeState(media);
      media.__vkmcEndFading = false;
      applyGainNow(media, 1);
    });
  }

  function applyToAll() {
    scanMedia();
    if (!desired.active) {
      resetCrossfade();
      mediaSet.forEach((media) => {
        try {
          if (descRate) descRate.set.call(media, 1);
          if (descPreserves) descPreserves.set.call(media, true);
          if (descWebkit) descWebkit.set.call(media, true);
          if (descMoz) descMoz.set.call(media, true);
        } catch {}
      });
      postStatus();
      return;
    }
    mediaSet.forEach((media) => { lockMedia(media); enforceMedia(media); });
    postStatus();
  }

  function VKMC_Audio(...args) {
    const a = new NativeAudio(...args);
    registerMedia(a);
    return a;
  }
  VKMC_Audio.prototype = NativeAudio.prototype;
  try { Object.setPrototypeOf(VKMC_Audio, NativeAudio); } catch {}
  window.Audio = VKMC_Audio;

  const nativeCreateElement = document.createElement.bind(document);
  document.createElement = function(tag, options) {
    const el = nativeCreateElement(tag, options);
    if (typeof tag === 'string' && /^(audio|video)$/i.test(tag)) registerMedia(el);
    return el;
  };

  try {
    if (descSrc && descSrc.get && descSrc.set) {
      Object.defineProperty(HTMLMediaElement.prototype, 'src', {
        configurable: true, enumerable: descSrc.enumerable,
        get() { return descSrc.get.call(this); },
        set(v) {
          if (!this.__vkmcIsGhost && this.__vkmcLockedV210) {
            const old = getMediaSrc(this);
            if (old && old !== v) captureSnapshot(this);
          }
          return descSrc.set.call(this, v);
        }
      });
    }
  } catch {}

  const nativeSetAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function(name, value) {
    if (this instanceof HTMLMediaElement && !this.__vkmcIsGhost && this.__vkmcLockedV210 &&
        typeof name === 'string' && name.toLowerCase() === 'src' && value) {
      const old = getMediaSrc(this);
      if (old && old !== value) captureSnapshot(this);
    }
    return nativeSetAttribute.call(this, name, value);
  };

  const nativeLoad = HTMLMediaElement.prototype.load;
  HTMLMediaElement.prototype.load = function() {
    if (!this.__vkmcIsGhost && this.__vkmcLockedV210 && !this.paused && this.currentTime > 0.2) {
      captureSnapshot(this);
    }
    return nativeLoad.apply(this, arguments);
  };

  const nativePause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.pause = function() {
    if (!this.__vkmcIsGhost && this.__vkmcLockedV210 && this.currentTime > 0.2) {
      captureSnapshot(this);
    }
    return nativePause.apply(this, arguments);
  };

  const nativePlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function() {
    if (!this.__vkmcIsGhost) {
      registerMedia(this);
      handleTrackPlay(this);
    }
    return nativePlay.apply(this, arguments);
  };

  document.addEventListener('play', (e) => {
    if (e.target instanceof HTMLMediaElement) registerMedia(e.target);
  }, true);

  window.addEventListener('message', (e) => {
    const data = e.data;
    if (!data || data.__vkmc !== true) return;
    if (data.type === 'APPLY') {
      desired.speed = clamp(Number(data.speed) || 1, 0.25, 4);
      desired.pitch = clamp(Number(data.pitch) || 0, -12, 12);
      desired.preserve = data.preserve !== false;
      if (data.crossfade !== undefined) desired.crossfade = clamp(Number(data.crossfade) || 0, 0, 12);
      desired.active = Math.abs(desired.speed - 1) > 0.001 || desired.pitch !== 0 || !desired.preserve || desired.crossfade > 0;
      if (desired.crossfade === 0) resetCrossfade();
      computeTarget();
      applyToAll();
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scanMedia, { once: true });
  else scanMedia();
  window.addEventListener('load', scanMedia, { once: true });
  setInterval(() => { scanMedia(); if (desired.active) mediaSet.forEach(enforceMedia); }, 1000);
})();