const speed = document.getElementById('speed');
const pitch = document.getElementById('pitch');
const preserve = document.getElementById('preserve');
const speedVal = document.getElementById('speedVal');
const pitchVal = document.getElementById('pitchVal');
const status = document.getElementById('status');

function updateLabels() {
  speedVal.textContent = Number(speed.value).toFixed(2) + '×';
  const n = Number(pitch.value);
  pitchVal.textContent = (n > 0 ? '+' : '') + n + ' полутонов';
}
speed.addEventListener('input', updateLabels);
pitch.addEventListener('input', updateLabels);

async function send() {
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  if (!tab || !tab.id || !/^https:\/\/([^.]+\.)?vk\.com\//.test(tab.url || '')) {
    status.textContent = 'Откройте сайт vk.com';
    return;
  }
  chrome.tabs.sendMessage(tab.id, {
    type:'VKMC_SET',
    speed:Number(speed.value),
    pitch:Number(pitch.value),
    preserve:preserve.checked
  }, () => {
    if (chrome.runtime.lastError) status.textContent = 'Обновите страницу VK и попробуйте снова';
    else status.textContent = 'Настройки применены';
  });
}
document.getElementById('apply').addEventListener('click', send);
document.getElementById('reset').addEventListener('click', () => {
  speed.value = 1; pitch.value = 0; preserve.checked = true;
  updateLabels(); send();
});
updateLabels();