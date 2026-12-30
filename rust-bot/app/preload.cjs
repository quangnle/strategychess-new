const { contextBridge, ipcRenderer } = require('electron');

const ask = name => async (...args) => {
    const { value, problem } = await ipcRenderer.invoke(name, ...args);
    if (problem) throw new Error(problem);
    return value;
};

contextBridge.exposeInMainWorld('lab', {
    state: ask('state'), train: ask('train'), match: ask('match'), cancel: ask('cancel'), clearQueue: ask('clearQueue'), remove: ask('remove'), openData: ask('openData'),
    onState: listener => ipcRenderer.on('state', (_, state) => listener(state))
});
