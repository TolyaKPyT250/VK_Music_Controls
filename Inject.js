(() => {
  if (window.__vkmcInjectV23) return;
  window.__vkmcInjectV23 = true;

  const mediaSet = new Set();
  const desired = {
    speed: 1,
    pitch: 0,
    preserve: true,
    active: false,
    rate: 1,
    preservesPitch: true
  };

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const pitchFactor = () => Math.pow(2, desired.pitch / 12);

  const descRate = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
  const descPreserves = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'preservesPitch');
  const descWebkit = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'webkitPreservesPitch');
  const descMoz = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'mozPreservesPitch');

  function computeTarget() {
    const ratio = pitchFactor();
    const p = desired.preserve;
    const pitch = desired.pitch;
    const speed = desired.speed;

    let targetRate;
    let targetPreservesPitch;

    if (p && pitch === 0) {
      targetRate = speed;
      targetPreservesPitch = true;
    } else {
      // Если меняем тональность или снят "Сохранять тон":
      // меняем высоту через playbackRate + preservesPitch = false
      targetRate = speed * ratio;
      targetPreservesPitch = false;
    }

    desired.rate = clamp(targetRate, 0.25, 4);
    desired.preservesPitch = targetPreservesPitch;
  }

  function enforceMedia(media) {
    if (!desired.active) return;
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
    if (media.__vkmcLockedV23) return;
    media.__vkmcLockedV23 = true;

    try {
      if (descRate) {
        Object.defineProperty(media, 'playbackRate', {
          configurable: true,
          enumerable: true,
          get() {
            return descRate.get.call(media);
          },
          set(v) {
            if (desired.active) {
              descRate.set.call(media, desired.rate);
            } else {
              descRate.set.call(media, v);
            }
          }
        });
      }
    } catch {}

    try {
      if (descPreserves) {
        Object.defineProperty(media, 'preservesPitch', {
          configurable: true,
          enumerable: true,
          get() {
            return descPreserves.get.call(media);
          },
          set(v) {
            descPreserves.set.call(media, desired.active ? desired.preservesPitch : v);
          }
        });
      }
    } catch {}

    const reapply = () => enforceMedia(media);
    media.addEventListener('ratechange', reapply);
    media.addEventListener('play', reapply);
    media.addEventListener('playing', reapply);
    media.addEventListener('loadedmetadata', reapply);
    media.addEventListener('canplay', reapply);
    media.addEventListener('emptied', reapply);
  }

  let statusTimer = null;
  function postStatus() {
    if (statusTimer) return;
    statusTimer = setTimeout(() => {
      statusTimer = null;
      window.postMessage({
        __vkmc: true,
        type: 'STATUS',
        mediaCount: mediaSet.size,
        appliedRate: desired.rate,
        preservesPitch: desired.preservesPitch,
        active: desired.active
      }, '*');
    }, 60);
  }

  function registerMedia(media) {
    if (!media || mediaSet.has(media)) return;
    mediaSet.add(media);
    lockMedia(media);
    enforceMedia(media);
    postStatus();
  }

  function scanMedia() {
    document.querySelectorAll('audio, video').forEach(registerMedia);
  }

  function applyToAll() {
    scanMedia();

    if (!desired.active) {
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

    mediaSet.forEach((media) => {
      lockMedia(media);
      enforceMedia(media);
    });
    postStatus();
  }

  // Перехват new Audio()
  const NativeAudio = window.Audio;
  function VKMC_Audio(...args) {
    const a = new NativeAudio(...args);
    registerMedia(a);
    return a;
  }
  VKMC_Audio.prototype = NativeAudio.prototype;
  try {
    Object.setPrototypeOf(VKMC_Audio, NativeAudio);
  } catch {}
  window.Audio = VKMC_Audio;

  // Перехват document.createElement('audio')
  const nativeCreateElement = document.createElement.bind(document);
  document.createElement = function(tag, options) {
    const el = nativeCreateElement(tag, options);
    if (typeof tag === 'string' && /^(audio|video)$/i.test(tag)) {
      registerMedia(el);
    }
    return el;
  };

  // Перехват play()
  const nativePlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function() {
    registerMedia(this);
    return nativePlay.apply(this, arguments);
  };

  document.addEventListener(
    'play',
    (e) => {
      if (e.target instanceof HTMLMediaElement) {
        registerMedia(e.target);
      }
    },
    true
  );

  window.addEventListener('message', (e) => {
    const data = e.data;
    if (!data || data.__vkmc !== true) return;

    if (data.type === 'APPLY') {
      desired.speed = clamp(Number(data.speed) || 1, 0.25, 4);
      desired.pitch = clamp(Number(data.pitch) || 0, -12, 12);
      desired.preserve = data.preserve !== false;
      desired.active =
        Math.abs(desired.speed - 1) > 0.001 ||
        desired.pitch !== 0 ||
        !desired.preserve;

      computeTarget();
      applyToAll();
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scanMedia, { once: true });
  } else {
    scanMedia();
  }

  window.addEventListener('load', scanMedia, { once: true });
  setInterval(() => {
    scanMedia();
    if (desired.active) {
      mediaSet.forEach(enforceMedia);
    }
  }, 1000);
})();