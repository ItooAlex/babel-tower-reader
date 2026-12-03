const { app, safeStorage } = require('electron');
const os = require('node:os');
const path = require('node:path');

app.setPath('userData', path.join(os.tmpdir(), `babel-safe-probe-${Date.now()}`));
app.whenReady().then(() => {
  const available = safeStorage.isEncryptionAvailable();
  let round = '';
  try {
    round = safeStorage.decryptString(safeStorage.encryptString('babel-probe'));
  } catch (e) {
    round = `ERR:${e.message}`;
  }
  console.log(JSON.stringify({ available, round }));
  app.quit();
});
