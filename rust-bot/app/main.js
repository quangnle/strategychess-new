import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Lab } from './lab.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// Two windows of the app would write the same files
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(open);

// From the project everything is where it always was. The packaged app (pack.sh) brings the
// programs along and keeps its data in the user's own folder.
function places() {
    const data = process.env.TAKI_LAB_DATA || undefined;
    if (!app.isPackaged) return { data };
    const inside = path.join(process.resourcesPath, 'taki');
    const own = data || path.join(app.getPath('userData'), 'data');
    if (!fs.existsSync(path.join(own, '10k.bin'))) fs.cpSync(path.join(inside, 'first-data'), own, { recursive: true });
    return {
        root: path.join(inside, 'rust-bot'), data: own,
        python: { program: '/Library/Developer/CommandLineTools/usr/bin/python3', packages: path.join(inside, 'python') }
    };
}

function open() {
    const lab = new Lab({ ...places(), trash: file => shell.trashItem(file) });
    const window = new BrowserWindow({
        width: 1280, height: 860, minWidth: 980, minHeight: 640, title: 'Taki Lab',
        webPreferences: { preload: path.join(here, 'preload.cjs') }
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());

    let waiting = null;
    lab.on('change', () => {
        waiting ||= setTimeout(() => {
            waiting = null;
            if (!window.isDestroyed()) window.webContents.send('state', lab.state());
        }, 100);
    });
    // Errors travel as text, because Electron would wrap their messages
    const answer = (name, work) => ipcMain.handle(name, async (_, ...args) => {
        try {
            return { value: await work(...args) };
        } catch (e) {
            return { problem: e.message };
        }
    });
    answer('state', () => lab.state());
    answer('train', options => lab.train(options));
    answer('match', options => lab.match(options));
    answer('cancel', id => lab.cancel(id));
    answer('clearQueue', () => lab.clearQueue());
    answer('openData', () => shell.openPath(lab.data));
    answer('remove', async (name) => {
        const { response } = await dialog.showMessageBox(window, {
            type: 'warning', message: `Chuyển mạng ${name} vào Thùng rác?`, detail: 'Lịch sử đấu của nó vẫn được giữ.',
            buttons: ['Chuyển vào Thùng rác', 'Huỷ'], defaultId: 1, cancelId: 1
        });
        if (response === 0) await lab.remove(name);
    });

    app.on('second-instance', () => { window.show(); window.focus(); });
    app.on('window-all-closed', () => app.quit());
    app.on('will-quit', () => { lab.queue = []; lab.kill(); });
    window.loadFile(path.join(here, 'ui/index.html'));
}
