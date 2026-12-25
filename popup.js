const speed = document.getElementById('speed');
const pitch = document.getElementById('pitch');
const crossfade = document.getElementById('crossfade');
const preserve = document.getElementById('preserve');
const speedVal = document.getElementById('speedVal');
const pitchVal = document.getElementById('pitchVal');
const crossfadeVal = document.getElementById('crossfadeVal');
const status = document.getElementById('status');

let sendTimer = null;

function updateLabels() {
  speedVal.textContent = Number(speed.value).toFixed(2) + '×';
  const n = Number(pitch.value);
  pitchVal.textContent = (n > 0 ? '+' : '') + n + ' полутонов';
  const cf = Number(crossfade.value);
  crossfadeVal.textContent = cf > 0 ? cf.toFixed(1) + ' с' : 'выкл';
}

async function send(showError = false) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = (tab && tab.url) || '';

  if (!tab || !tab.id || !/^https:\/\/([^.]+\.)?(vk\.com|vk\.ru)\//.test(url)) {
    if (showError) status.textContent = 'Откройте сайт vk.ru или vk.com';
    return;
  }

  const payload = {
    type: 'VKMC_SET',
    speed: Number(speed.value),
    pitch: Number(pitch.value),
    preserve: preserve.checked,
    crossfade: Number(crossfade.value)
  };

  chrome.tabs.sendMessage(tab.id, payload, () => {
    if (chrome.runtime.lastError) {
      if (showError) status.textContent = 'Обновите страницу VK (F5) и попробуйте снова';
    } else {
      status.textContent = 'Настройки применены (на лету)';
      chrome.storage.local.set({ vkmc: payload });
    }
  });
}

function scheduleSend(showError = false) {
  if (sendTimer) clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    sendTimer = null;
    send(showError);
  }, 45);
}

speed.addEventListener('input', () => {
  updateLabels();
  scheduleSend(false);
});

pitch.addEventListener('input', () => {
  updateLabels();
  scheduleSend(false);
});

crossfade.addEventListener('input', () => {
  updateLabels();
  scheduleSend(false);
});

preserve.addEventListener('change', () => {
  scheduleSend(false);
});

document.getElementById('apply').addEventListener('click', () => send(true));

document.getElementById('reset').addEventListener('click', () => {
  speed.value = 1;
  pitch.value = 0;
  crossfade.value = 4;
  preserve.checked = true;
  updateLabels();
  send(true);
});

chrome.storage.local.get(['vkmc'], (res) => {
  const saved = res && res.vkmc;
  if (saved) {
    speed.value = saved.speed ?? 1;
    pitch.value = saved.pitch ?? 0;
    crossfade.value = saved.crossfade ?? 4;
    preserve.checked = saved.preserve !== false;
    updateLabels();
  }
});

updateLabels();