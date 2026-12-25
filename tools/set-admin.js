// Makes an admin account for /admin.html, or changes its password.
//
//   node tools/set-admin.js <name>              asks for the password, without showing it
//   pbpaste | node tools/set-admin.js <name>    takes it from the clipboard (macOS)
//
// Run it on the machine that has data/game.db. The server need not be stopped.

import readline from 'readline';
import { Writable } from 'stream';
import { setAdmin } from '../services/admins.js';
import { closeDb } from '../services/db.js';

function askHidden(question) {
    process.stdout.write(question);
    const silent = new Writable({ write: (chunk, encoding, done) => done() });
    const input = readline.createInterface({ input: process.stdin, output: silent, terminal: true });
    return new Promise((resolve, reject) => {
        input.on('SIGINT', () => { input.close(); reject(new Error('Đã huỷ')); });
        input.question('', (answer) => {
            input.close();
            process.stdout.write('\n');
            resolve(answer);
        });
    });
}

async function readPassword() {
    if (process.stdin.isTTY) {
        const password = await askHidden('Mật khẩu (không hiện khi gõ): ');
        if (await askHidden('Nhập lại: ') !== password) throw new Error('Hai lần nhập không giống nhau');
        return password;
    }
    let text = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) text += chunk;
    text = text.replace(/\r?\n$/, '');
    if (/[\r\n]/.test(text)) throw new Error('Nội dung nhận được có nhiều dòng, có vẻ không phải mật khẩu');
    return text;
}

const name = process.argv[2];
try {
    if (!name) throw new Error('Cách dùng: node tools/set-admin.js <tên>');
    const password = await readPassword();
    await setAdmin(name, password);
    console.log(`Đã đặt mật khẩu ${[...password].length} ký tự cho admin "${name}". Đăng nhập ở /admin.html`);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
} finally {
    closeDb();
}
