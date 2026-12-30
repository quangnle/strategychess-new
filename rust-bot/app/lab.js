// Everything the app does, without a window: a queue of trainings and matches, one at a
// time because each uses most of the processor, and the list of networks with the best one.

import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HEROES = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
const LEVELS = ['easy', 'medium', 'hard', 'expert'];
const TRAIN_OPTIONS = ['layers', 'activation', 'blocks', 'search', 'decided', 'epochs', 'batch', 'rate', 'decay', 'share', 'device'];
const BOARD_BYTES = 80;
// A network becomes the best one only when luck is an unlikely reason for its win
const CROWN_GAMES = 100;
const CURVE_POINTS = 200;

export const share = m => (m.wins + m.draws / 2) / Math.max(1, m.wins + m.losses + m.draws);
export const error = m => Math.sqrt(share(m) * (1 - share(m)) / Math.max(1, m.wins + m.losses + m.draws));

const whole = (value, least, most, name) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < least || n > most) throw new Error(`${name} phải là số nguyên từ ${least} đến ${most}`);
    return n;
};

function army(text) {
    if (!text) return '';
    const [, hero, counts] = /^([A-Za-z]+)(\d{3})$/.exec(text) || [];
    if (!HEROES.includes(hero) || [...counts].reduce((sum, n) => sum + Number(n), 0) !== 5) {
        throw new Error(`Đội hình "${text}" không đúng. Ví dụ Taki203 là Taki, 2 Ranger, 0 Tanker, 3 Assassin`);
    }
    return text;
}

export class Lab extends EventEmitter {
    constructor({ root = ROOT, data = path.join(root, 'data'), python = { program: path.join(root, '.venv/bin/python') }, trash = async file => fs.promises.rm(file) } = {}) {
        super();
        this.root = root;
        this.data = data;
        this.folder = path.join(data, 'networks');
        this.file = path.join(data, 'lab.json');
        this.program = path.join(root, 'target/release/taki-bot');
        this.python = python; // { program, packages }: packages is a folder with PyTorch
        this.trash = trash;
        this.queue = [];
        this.job = null;
        this.last = {}; // the latest finished job of each kind, to keep showing it
        this.nextId = 1;
        fs.mkdirSync(this.folder, { recursive: true });
        this.saved = { best: null, crowns: [], matches: [], ...(fs.existsSync(this.file) && JSON.parse(fs.readFileSync(this.file, 'utf8'))) };
        this.readNetworks();
        if (!this.network(this.saved.best)) this.saved.best = null;
    }

    readNetworks() {
        this.networks = fs.readdirSync(this.folder)
            .filter(name => name.endsWith('.json') && fs.existsSync(path.join(this.folder, name.replace(/json$/, 'bin'))))
            .map(name => JSON.parse(fs.readFileSync(path.join(this.folder, name), 'utf8')))
            .sort((a, b) => a.made.localeCompare(b.made));
    }

    network(name) {
        return this.networks.find(n => n.name === name);
    }

    save() {
        fs.writeFileSync(`${this.file}.part`, JSON.stringify(this.saved, null, 1));
        fs.renameSync(`${this.file}.part`, this.file);
    }

    state() {
        const problems = [];
        if (!fs.existsSync(this.python.program)) {
            problems.push(this.python.packages
                ? 'Máy chưa có Python của Apple. Mở Terminal, chạy xcode-select --install rồi mở lại app.'
                : 'Chưa có PyTorch trong rust-bot/.venv. Xem mục Huấn luyện mạng trong rust-bot/README.md.');
        }
        if (!fs.existsSync(this.program)) problems.push('Thiếu chương trình bot. Chạy: cargo build --release --manifest-path rust-bot/Cargo.toml');
        if (!fs.existsSync(path.join(this.data, '10k.bin'))) problems.push(`Thiếu ${path.join(this.data, '10k.bin')}, file dùng để chọn mạng.`);
        const files = fs.readdirSync(this.data).filter(name => name.endsWith('.bin'))
            .map(name => ({ name, boards: Math.floor(fs.statSync(path.join(this.data, name)).size / BOARD_BYTES) }));
        const { best, crowns, matches } = this.saved;
        return { problems, files, networks: this.networks, best, crowns, matches, job: this.job, last: this.last, queue: this.queue };
    }

    changed() {
        this.emit('change');
    }

    // ------------------------------------------------------------ asking for work

    train({ count, seed, files, ...options }) {
        count = whole(count, 1, 100, 'Số lần huấn luyện');
        seed = whole(seed, 0, 1e9, 'Seed');
        const known = this.state().files.map(f => f.name);
        if (!files?.length || files.some(name => !known.includes(name))) throw new Error('Chọn ít nhất một file dữ liệu');
        options = Object.fromEntries(TRAIN_OPTIONS.filter(key => options[key] !== undefined).map(key => [key, String(options[key])]));
        for (let i = 0; i < count; i++) {
            this.queue.push({ id: this.nextId++, kind: 'train', name: this.freeName(), seed: seed + i, files, options, history: [] });
        }
        this.next();
    }

    freeName() {
        const jobs = [this.job, ...this.queue].filter(job => job?.kind === 'train');
        // Also counts deleted networks that old matches still mention
        const names = [...this.networks, ...jobs].map(n => n.name).concat(this.saved.matches.flatMap(m => [m.a, m.b.network]));
        return `v${Math.max(0, ...names.map(name => Number(/^v(\d+)$/.exec(name)?.[1] || 0))) + 1}`;
    }

    // against: { house: level } or { network: name }; limit: { ms } or { depth }
    match({ network, against, games, limit, mine, other, crown = false }) {
        if (!this.network(network)) throw new Error('Chọn mạng để đấu');
        if (against.house ? !LEVELS.includes(against.house) : !this.network(against.network)) throw new Error('Chọn đối thủ');
        if (against.network === network) throw new Error('Mạng không thể đấu với chính nó');
        // Games come in pairs with the sides swapped
        games = Math.ceil(whole(games, 2, 10000, 'Số ván') / 2) * 2;
        limit = limit.depth ? { depth: whole(limit.depth, 1, 12, 'Số ply') } : { ms: whole(limit.ms, 10, 15000, 'Thời gian nghĩ (ms)') };
        this.queue.push({
            id: this.nextId++, kind: 'match', a: network, b: against.house ? { house: against.house } : { network: against.network },
            games, limit, mine: army(mine), other: army(other), crown: !!crown,
            // New games every time, or a network could win by being good at the known ones
            seed: 1 + Math.floor(Math.random() * 1e9), wins: 0, losses: 0, draws: 0, rounds: 0, sides: null, curve: []
        });
        this.next();
    }

    cancel(id) {
        if (this.job?.id === id) this.kill();
        else {
            this.queue = this.queue.filter(job => job.id !== id);
            this.changed();
        }
    }

    clearQueue() {
        this.queue = [];
        this.changed();
    }

    async remove(name) {
        if (!this.network(name)) throw new Error('Không có mạng này');
        if (name === this.saved.best) throw new Error('Không xoá được bản tốt nhất');
        if ([this.job, ...this.queue].some(job => job?.kind === 'match' && [job.a, job.b.network].includes(name))) throw new Error('Mạng này đang đấu hoặc đang chờ đấu');
        for (const kind of ['json', 'bin', 'pt']) {
            const file = path.join(this.folder, `${name}.${kind}`);
            if (fs.existsSync(file)) await this.trash(file);
        }
        this.readNetworks();
        this.changed();
    }

    // ------------------------------------------------------------ doing it

    next() {
        if (!this.job && this.queue.length) {
            this.job = this.queue.shift();
            this.job.started = Date.now();
            if (this.job.kind === 'train') this.startTraining(this.job);
            else this.startMatch(this.job);
        }
        this.changed();
    }

    startTraining(job) {
        const files = job.files.map(name => path.join(this.data, name));
        const args = [path.join(this.root, 'train/train.py'), '--events', '--name', job.name, '--seed', String(job.seed), '--data', ...files];
        for (const [key, value] of Object.entries(job.options)) args.push(`--${key}=${value}`);
        const env = { TAKI_DATA: this.data, ...(this.python.packages && { PYTHONPATH: this.python.packages, PYTHONNOUSERSITE: '1' }) };
        this.run(job, this.python.program, args, env, (event) => {
            if (event.event === 'start') job.start = event;
            else if (event.event === 'step') job.step = event;
            else if (event.event === 'epoch') job.history.push(event);
            else if (event.event === 'done') job.done = true;
            job.seconds = event.seconds;
        }, () => {
            this.readNetworks();
            // The very first network has nobody to beat
            if (job.done && !this.saved.best) this.crown(job.name, null);
        });
    }

    startMatch(job) {
        const file = name => path.join(this.folder, `${name}.bin`);
        const a = { ...job.limit, network: file(job.a) };
        const b = job.b.house ? { house: job.b.house } : { ...job.limit, network: file(job.b.network) };
        const args = [path.join(this.root, '../tools/taki-bench.js'), '--json', '--a', JSON.stringify(a), '--b', JSON.stringify(b), '--games', String(job.games), '--seed', String(job.seed)];
        if (job.mine) args.push('--mine', job.mine);
        if (job.other) args.push('--other', job.other);
        // In the app this program is Electron, which can also be plain Node
        this.run(job, process.execPath, args, { ELECTRON_RUN_AS_NODE: '1' }, ({ wins, losses, draws, rounds, sides }) => {
            Object.assign(job, { wins, losses, draws, rounds, sides, seconds: (Date.now() - job.started) / 1000 });
            const played = wins + losses + draws;
            if (played === job.games || played % Math.ceil(job.games / CURVE_POINTS) === 0) job.curve.push([played, share(job)]);
            job.done = played === job.games;
        }, () => {
            if (!job.wins && !job.losses && !job.draws) return;
            const { id, kind, started, failed, ...facts } = job;
            this.saved.matches.push({ ...facts, at: new Date(started).toISOString() });
            // Only equal time and equal armies are a fair fight for the title
            const fair = job.limit.ms && !job.mine && !job.other && job.games >= CROWN_GAMES;
            if (job.done && job.crown && fair && job.b.network === this.saved.best && share(job) - 2 * error(job) > 0.5) this.crown(job.a, job);
            this.save();
        });
    }

    crown(name, match) {
        this.saved.crowns.push({ name, at: new Date().toISOString(), ...(match && { beat: match.b.network, share: share(match), error: error(match), games: match.games }) });
        this.saved.best = name;
        if (match) match.crowned = true;
        this.save();
    }

    run(job, program, args, env, hear, finish) {
        // Its own process group, so that stopping it also stops the programs it started
        const child = spawn(program, args, { cwd: this.root, env: { ...process.env, PYTHONWARNINGS: 'ignore', PYTHONDONTWRITEBYTECODE: '1', ...env }, detached: true });
        this.child = child;
        let rest = '', complaint = '', over = false;
        child.stdout.setEncoding('utf8').on('data', (text) => {
            const lines = (rest + text).split('\n');
            rest = lines.pop();
            for (const line of lines) if (line.startsWith('{')) hear(JSON.parse(line));
            this.changed();
        });
        child.stderr.setEncoding('utf8').on('data', (text) => { complaint = (complaint + text).slice(-2000); });
        const end = (problem) => {
            if (over) return;
            over = true;
            this.child = null;
            if (job.stopped) job.failed = null;
            else if (problem) job.failed = problem;
            finish();
            this.last[job.kind] = job;
            this.job = null;
            this.next();
        };
        child.on('error', e => end(e.message));
        child.on('close', code => end(code === 0 && job.done ? null : complaint.trim() || `Dừng bất thường (mã ${code})`));
    }

    kill() {
        if (!this.child) return;
        this.job.stopped = true;
        try {
            process.kill(-this.child.pid, 'SIGTERM');
        } catch { /* it has just ended by itself */ }
    }
}
