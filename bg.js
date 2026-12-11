// Auto-apply updates for the unpacked install: the scheduled updater (scripts/update.*)
// rewrites the extension folder, and this worker reloads the extension once the
// manifest on disk carries a different version from the one that is loaded.
const LOADED = chrome.runtime.getManifest().version;
const ALARM = 'calmx-disk-version';

async function checkDisk() {
  try {
    const res = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
    if (!res.ok) return;
    const disk = String((await res.json()).version || '');
    if (disk && disk !== LOADED) chrome.runtime.reload();
  } catch {
    // Mid-write manifest (invalid JSON) or folder briefly missing: try again next tick.
  }
}

chrome.alarms.create(ALARM, { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) checkDisk(); });
chrome.runtime.onStartup.addListener(checkDisk);
checkDisk();
