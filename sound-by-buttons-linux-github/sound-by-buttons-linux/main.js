const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();

let mainWindow = null;
let rendererReady = false;
let pendingProject = null;
let openTimer = null;
let currentSavePath = null;
let allowWindowClose = false;
let closeDialogOpen = false;
let closeRequestTimer = null;

const samePath = (a, b) => {
  if (!a || !b) return false;
  const x = path.resolve(a), y = path.resolve(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

// Nombre "amigable" de una carpeta, como lo muestra el Explorador en español.
function folderLabel(dir) {
  const known = [['downloads', 'Descargas'], ['documents', 'Documentos'], ['desktop', 'Escritorio'], ['music', 'Música']];
  for (const [key, label] of known) {
    try { if (samePath(app.getPath(key), dir)) return label; } catch { /* clave no disponible */ }
  }
  return path.basename(dir) || dir;
}

// ---------------------------------------------------------------
// Cierre de la aplicación
// ---------------------------------------------------------------
// Al cerrar la ventana, Electron le pide al HTML que muestre su diálogo
// "¿Guardar los cambios en este proyecto?" (estilo PowerPoint). El HTML
// responde con app-close-response (true = cerrar, false = seguir trabajando).
// Si el HTML no contesta a tiempo (versión vieja, error de carga), se usa
// el cuadro nativo de siempre para no dejar la ventana bloqueada.
function fallbackNativeClose() {
  if (!mainWindow || mainWindow.isDestroyed()) { closeDialogOpen = false; return; }
  const choice = dialog.showMessageBoxSync(mainWindow, {
    type: 'warning',
    title: 'Cerrar Sound By Buttons',
    message: '¿Querés cerrar Sound By Buttons?',
    detail: 'Si tenés audios cargados o cambios sin guardar, se perderán al cerrar la aplicación.',
    buttons: ['Cerrar aplicación', 'Seguir trabajando'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  closeDialogOpen = false;
  if (choice === 0 && mainWindow && !mainWindow.isDestroyed()) {
    allowWindowClose = true;
    mainWindow.close();
  }
}

ipcMain.on('request-app-close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

ipcMain.on('app-close-ack', () => { clearTimeout(closeRequestTimer); });

ipcMain.on('app-close-response', (_event, allowClose) => {
  clearTimeout(closeRequestTimer);
  if (!mainWindow || mainWindow.isDestroyed()) return;
  closeDialogOpen = false;
  if (allowClose === true) {
    allowWindowClose = true;
    mainWindow.close();
  }
});

// ---------------------------------------------------------------
// Guardado de proyectos .sbb
// ---------------------------------------------------------------
ipcMain.on('set-sbb-save-target', (_event, filePath) => {
  currentSavePath = typeof filePath === 'string' && /\.sbb$/i.test(filePath) ? path.resolve(filePath) : null;
});

// Carpeta y nombre que muestra el diálogo de salida.
ipcMain.handle('get-save-info', () => {
  const dir = currentSavePath ? path.dirname(currentSavePath) : app.getPath('downloads');
  return {
    dir,
    label: folderLabel(dir),
    name: currentSavePath ? path.basename(currentSavePath, path.extname(currentSavePath)) : null,
    hasPath: !!currentSavePath,
  };
});

// Selector de carpeta (la caja "Elegir una ubicación" del diálogo).
ipcMain.handle('choose-save-folder', async (_event, startDir) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Elegir carpeta para guardar',
    defaultPath: typeof startDir === 'string' && startDir ? startDir : app.getPath('downloads'),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };
  const dir = result.filePaths[0];
  return { canceled: false, dir, label: folderLabel(dir) };
});

// opts (opcional):
//   silent         guarda directo en opts.dir con el nombre indicado, sin abrir el selector nativo
//   chooseLocation fuerza el selector nativo "Guardar como"
//   dir            carpeta de destino
// Sin opts se comporta como siempre: usa el archivo actual o abre "Guardar como".
ipcMain.handle('save-sbb-project', async (_event, projectName, bytes, opts) => {
  if (!(bytes instanceof Uint8Array) && !ArrayBuffer.isView(bytes)) throw new Error('Datos de proyecto inválidos.');
  opts = opts && typeof opts === 'object' ? opts : {};
  const safeName = String(projectName || 'Mi botonera').replace(/[<>:"/\\|?*]/g, '_').trim() || 'Mi botonera';
  const baseDir = typeof opts.dir === 'string' && opts.dir
    ? path.resolve(opts.dir)
    : (currentSavePath ? path.dirname(currentSavePath) : app.getPath('downloads'));

  let targetPath = null;
  if (opts.silent && !opts.chooseLocation) {
    targetPath = path.join(baseDir, safeName + '.sbb');
    if (!samePath(targetPath, currentSavePath) && fs.existsSync(targetPath)) {
      const answer = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Reemplazar archivo',
        message: 'Ya existe "' + path.basename(targetPath) + '" en esa carpeta.',
        detail: '¿Querés reemplazarlo con este proyecto?',
        buttons: ['Reemplazar', 'Cancelar'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      });
      if (answer.response !== 0) return { canceled: true };
    }
  } else {
    targetPath = opts.chooseLocation ? null : currentSavePath;
    if (!targetPath) {
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Guardar proyecto Sound By Buttons',
        defaultPath: path.join(baseDir, safeName + '.sbb'),
        filters: [{ name: 'Proyecto Sound By Buttons', extensions: ['sbb'] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      targetPath = /\.sbb$/i.test(result.filePath) ? result.filePath : result.filePath + '.sbb';
    }
  }

  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.promises.writeFile(targetPath, data);
  currentSavePath = path.resolve(targetPath);
  return { canceled: false, name: path.basename(targetPath), filePath: currentSavePath };
});


function queueProject(filePath) {
  if (typeof filePath !== 'string' || !/\.sbb$/i.test(filePath)) return;
  pendingProject = path.resolve(filePath);
  if (rendererReady) {
    clearTimeout(openTimer);
    openTimer = setTimeout(deliverProject, 1200);
  }
}

async function deliverProject() {
  if (!pendingProject || !mainWindow || mainWindow.isDestroyed()) return;
  const filePath = pendingProject;
  pendingProject = null;
  try {
    const bytes = await fs.promises.readFile(filePath);
    if (mainWindow && !mainWindow.isDestroyed()) {
      currentSavePath = filePath;
      mainWindow.webContents.send('open-sbb-project', path.basename(filePath), new Uint8Array(bytes), filePath);
      mainWindow.show();
      mainWindow.focus();
    }
  } catch {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('open-sbb-error', path.basename(filePath));
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    resizable: true,
    show: false,
    backgroundColor: '#0b1120',
    title: 'Sound By Buttons',
    icon: path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  Menu.setApplicationMenu(null);

  // El cierre lo decide la propia app (diálogo propio); el aviso genérico de
  // "beforeunload" del navegador no debe bloquear el cierre ya confirmado.
  mainWindow.webContents.on('will-prevent-unload', event => event.preventDefault());

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    setTimeout(() => { rendererReady = true; deliverProject(); }, 900);
  });
  mainWindow.on('close', event => {
    if (allowWindowClose) {
      allowWindowClose = false;
      return;
    }

    // Durante el arranque no bloqueamos el cierre.
    if (!rendererReady) return;

    event.preventDefault();

    // Si el diálogo ya está abierto, solo se vuelve a poner en primer plano.
    mainWindow.webContents.send('app-close-requested');
    if (closeDialogOpen) return;
    closeDialogOpen = true;

    // Si el HTML no responde, se usa el cuadro nativo.
    clearTimeout(closeRequestTimer);
    closeRequestTimer = setTimeout(() => { if (closeDialogOpen) fallbackNativeClose(); }, 2000);
  });
  mainWindow.on('closed', () => {
    clearTimeout(closeRequestTimer);
    mainWindow = null; rendererReady = false; closeDialogOpen = false; allowWindowClose = false;
  });
}

app.on('second-instance', (_event, argv) => {
  const filePath = argv.find(arg => /\.sbb$/i.test(arg));
  if (filePath) queueProject(filePath);
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  const filePath = process.argv.find(arg => /\.sbb$/i.test(arg));
  if (filePath) queueProject(filePath);
  createWindow();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
