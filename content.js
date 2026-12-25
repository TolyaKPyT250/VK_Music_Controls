(() => {
  if (window.__vkMusicControlsInstalled) return;
  window.__vkMusicControlsInstalled = true;

  let settings = { speed: 1, pitch: 0, preserve: true };
  const tracked = new WeakSet();

  function applyTo(media) {
    if (!(media instanceof HTMLMediaElement)) return;
    // In pitch-preserving mode, playbackRate controls tempo without shifting pitch.
    // In pitch mode, the semitone multiplier changes pitch and also changes tempo.
    const pitchFactor = Math.pow(2, settings.pitch / 12);
    media.playbackRate = settings.speed * (settings.preserve ? 1 : pitchFactor);
    if ('preservesPitch' in media) media.preservesPitch = settings.preserve;
    if ('mozPreservesPitch' in media) media.mozPreservesPitch = settings.preserve;
    if ('webkitPreservesPitch' in media) media.webkitPreservesPitch = settings.preserve;
  }

  function scan(root = document) {
    if (root instanceof HTMLMediaElement) applyTo(root);
    if (root.querySelectorAll) root.querySelectorAll('audio,video').forEach(applyTo);
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== 'VKMC_SET') return;
    settings = {
      speed: Math.min(2, Math.max(0.5, Number(message.speed) || 1)),
      pitch: Math.min(12, Math.max(-12, Number(message.pitch) || 0)),
      preserve: Boolean(message.preserve)
    };
    scan();
  });

  scan();
  const observer = new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) scan(node);
    }
  });
  observer.observe(document.documentElement, {childList:true, subtree:true});
  // VK may replace its media element during track changes.
  setInterval(scan, 1500);
})();