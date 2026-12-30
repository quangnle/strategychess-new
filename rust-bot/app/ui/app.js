/* global lab, lineChart */
const $ = selector => document.querySelector(selector);
const BLOCKS = {
    cell: ['Loại quân và ô đứng', 5280], hp: ['Máu', 160], state: ['Hiệu ứng', 640],
    globals: ['Round, ưu tiên, điểm di chuyển', 103], pairs: ['Cặp quân theo khoảng cách', 9200]
};
const ACTIVATIONS = { crelu: 'Clipped ReLU', screlu: 'Clipped ReLU²', relu: 'ReLU' };
const LEVELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };
const number = (n, digits = 0) => (Number.isFinite(n) ? n.toLocaleString('vi', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '–');
const percent = (n, digits = 1) => (Number.isFinite(n) ? `${number(n * 100, digits)}%` : '–');
const date = text => new Date(text).toLocaleString('vi', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const time = s => (s >= 60 ? `${Math.floor(s / 60)} phút ${Math.round(s % 60)} giây` : `${Math.round(s)} giây`);
const played = m => m.wins + m.losses + m.draws;
const share = m => (m.wins + m.draws / 2) / played(m);
const error = m => Math.sqrt(share(m) * (1 - share(m)) / played(m));
const foe = m => (m.b.house ? `House AI ${LEVELS[m.b.house]}` : m.b.network);
const limitOf = m => (m.limit.ms ? `${number(m.limit.ms)} ms` : `${m.limit.depth} ply`);
const layersOf = options => options.layers.split(',').map(Number);

let state;
let shown = null; // the network whose training is looked at, when nothing is running

function h(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
        if (key in node) node[key] = value;
        else node.setAttribute(key, value);
    }
    node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
    return node;
}
const card = (title, extra, ...children) => h('div', { className: 'card' }, h('div', { className: 'top' }, h('h2', {}, title), extra), ...children);
const tiles = list => h('div', { className: 'tiles' }, list.map(([name, value, title = '']) => h('div', { title }, h('span', {}, name), h('b', {}, value))));
// Columns that start with # hold numbers
const table = (columns, rows) => h('div', { className: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, columns.map(c => h('th', { className: c[0] === '#' ? 'n' : '' }, c.replace('#', ''))))),
    h('tbody', {}, rows.map(row => h('tr', {}, row.map((cell, i) => h('td', { className: columns[i][0] === '#' ? 'n' : '' }, cell)))))));

// Cards are pairs of what they show and how to draw it. Only those that show something
// new are drawn again: a button must not be replaced while it is being pressed.
function draw(page, cards) {
    const old = [...page.children];
    page.replaceChildren(...cards.filter(Boolean).map(([facts, build], i) => {
        const key = JSON.stringify(facts);
        if (old[i]?.key === key) return old[i];
        const node = build();
        node.key = key;
        const was = old[i]?.querySelector('details'), now = node.querySelector('details');
        if (was && now) now.open = was.open;
        return node;
    }));
}
const legend = names => h('div', { className: 'legend' }, names.map((name, k) => h('span', {}, h('span', { className: `key s${k}` }), name)));

// ---------------------------------------------------------------- shape of a network

function sizes(blocks, layers) {
    const inputs = blocks.reduce((sum, b) => sum + BLOCKS[b][1], 0);
    let parameters = inputs * layers[0] + layers[0];
    layers.forEach((n, k) => { parameters += (n + 1) * (layers[k + 1] ?? 1); });
    return { inputs, parameters };
}

function shape(options) {
    const layers = layersOf(options), blocks = options.blocks.split(',');
    const { inputs, parameters } = sizes(blocks, layers);
    const box = (name, value) => h('div', {}, name, h('b', {}, value));
    return h('div', { className: 'shape' },
        box('Đầu vào', number(inputs)),
        layers.flatMap((n, k) => ['→', box(`Ẩn ${k + 1}`, number(n))]),
        '→', box('Đầu ra', '1'),
        h('span', { style: 'flex-basis:100%' }, `${ACTIVATIONS[options.activation]}, ${number(parameters)} tham số`));
}

// ---------------------------------------------------------------- training

function trainOptions() {
    const form = $('#train-form'), value = name => form.elements[name].value;
    const picked = id => [...document.querySelectorAll(`#${id} input:checked`)].map(input => input.value);
    const rest = value('rest').split(',').map(n => n.trim()).filter(Boolean);
    return {
        layers: [value('first'), ...rest].join(','), blocks: picked('blocks').join(','), files: picked('files'),
        ...Object.fromEntries(['activation', 'count', 'epochs', 'rate', 'seed', 'batch', 'decay', 'search', 'decided', 'share', 'device'].map(name => [name, value(name)]))
    };
}

function showShape() {
    const options = trainOptions();
    const ready = options.blocks && layersOf(options).every(n => n >= 1 && n <= 256);
    $('#shape').replaceChildren(ready ? shape(options) : h('p', { className: 'note' }, 'Chọn ít nhất một nhóm đầu vào, mỗi lớp từ 1 đến 256.'));
}

function lossCard(title, history, baseline, epochs) {
    const both = history.some(e => e.train !== undefined);
    const series = [
        { name: 'Tập chọn', points: history.map(e => [e.epoch, e.choose]) },
        ...(both ? [{ name: 'Tập huấn luyện', points: history.map(e => [e.epoch, e.train]) }] : [])
    ];
    return card(title, h('span', { className: 'note' }, 'Log loss khi đoán kết quả ván, thấp hơn là tốt hơn'),
        both && legend(series.map(s => s.name)),
        history.length
            ? lineChart({ series, limit: baseline && { name: 'Hàm cũ', y: baseline }, xName: 'Vòng', xMax: epochs, label: 'Log loss theo từng vòng', format: v => number(v, 3) })
            : h('p', { className: 'empty' }, 'Biểu đồ hiện sau vòng đầu tiên.'),
        history.length > 0 && h('details', {}, h('summary', {}, 'Bảng số liệu'), table(['Vòng', '#Tập chọn', '#Tập huấn luyện', '#Đoán đúng bên thắng', '#Tốc độ học'],
            history.map(e => [e.epoch, number(e.choose, 4), number(e.train, 4), percent(e.right), e.rate === undefined ? '–' : e.rate.toExponential(1)]))));
}

function showTraining() {
    const page = $('#training'), running = state.job?.kind === 'train' && state.job;
    const failed = !running && state.last.train?.failed && !shown && state.last.train;
    const network = !running && (state.networks.find(n => n.name === shown) || state.networks.at(-1));
    const cards = [];
    if (failed) cards.push([['failed', failed.id], () => card(`${failed.name} không huấn luyện được`, null, h('p', { className: 'error' }, failed.failed))]);
    if (running) {
        const { start, step, history, options } = running;
        const best = history.length ? history.reduce((a, b) => (b.choose < a.choose ? b : a)) : null;
        cards.push([['live', running.name, step, history.length, running.seconds], () => card(`Đang huấn luyện ${running.name}`, shape(options), tiles([
            ['Vòng', `${step?.epoch || 1} / ${options.epochs}`],
            ['Log loss tốt nhất', best ? number(best.choose, 4) : '–', 'Trên tập chọn'],
            ['Đoán đúng bên thắng', best ? percent(best.right) : '–', 'Trên tập chọn'],
            ['Loss của lô', step ? number(step.loss, 3) : '–', 'So với nhãn trộn, có trọng số, nên không so được với log loss'],
            ['Tốc độ học', step ? step.rate.toExponential(1) : '–'],
            ['Thế cờ mỗi giây', step ? number(step.speed) : '–'],
            ['Dữ liệu', start ? `${number(start.games)} ván` : 'Đang đọc'],
            ['Thời gian', time(running.seconds || 0)]
        ]))], [['loss', running.name, history.length, !!start], () => lossCard('Tiến triển', history, start?.baseline, Number(options.epochs))]);
    } else if (network) {
        const { best, options } = network;
        cards.push([['network', network], () => card(`Mạng ${network.name}`, shape(options), tiles([
            ['Log loss', number(best.choose, 4), 'Trên tập chọn'],
            ['Hàm cũ', network.baseline ? number(network.baseline, 4) : '–', 'Trên tập chọn'],
            ['Đoán đúng bên thắng', percent(best.right)],
            ['Vòng được giữ', `${best.epoch} / ${options.epochs}`],
            ['Dữ liệu', `${number(network.games)} ván`],
            ['Thời gian', time(network.seconds)]
        ]))], [['loss', network], () => lossCard('Quá trình huấn luyện', network.history, network.baseline, Number(options.epochs))]);
    }
    if (state.networks.length) {
        cards.push([['all', state.networks, !!running], () => card('Các lần huấn luyện', h('span', { className: 'note' }, 'Chọn tên để xem lại'), table(
            ['Mạng', 'Các lớp ẩn', 'Kích hoạt', '#Vòng', '#Tốc độ học', '#Seed', '#Log loss', '#Đoán đúng'],
            [...state.networks].reverse().map(n => [
                h('button', { onclick: () => { shown = n.name; showTraining(); }, disabled: !!running }, n.name),
                n.options.layers.replaceAll(',', ' → '), ACTIVATIONS[n.options.activation], n.options.epochs, number(n.options.rate, 4), n.options.seed,
                number(n.best.choose, 4), percent(n.best.right)
            ])))]);
    } else if (!running) cards.push([['none'], () => h('p', { className: 'empty' }, 'Chưa có mạng nào. Bấm Bắt đầu huấn luyện để tạo mạng đầu tiên.')]);
    draw(page, cards);
}

// ---------------------------------------------------------------- matches

function sideRows(m) {
    if (!m.sides) return [];
    return m.sides.map((s, k) => [k ? foe(m) : m.a, number(s.depth / s.turns, 1), number(s.nodes / s.ms * 1000), number(s.ms / s.turns), number(s.slowest), number(s.turns)]);
}

function matchCards(m, live) {
    const n = played(m);
    const verdict = !n || live ? null
        : share(m) - 2 * error(m) > 0.5 ? 'Thắng rõ'
            : share(m) + 2 * error(m) < 0.5 ? 'Thua rõ' : 'Chưa phân thắng bại, cần thêm ván';
    const armies = m.mine || m.other ? `${m.mine || 'ngẫu nhiên'} gặp ${m.other || 'ngẫu nhiên'}` : 'đội hình ngẫu nhiên';
    return [
        [['match', m.id, n, live, m.crowned], () => card(`${m.a} gặp ${foe(m)}`, h('span', { className: 'note' }, `${limitOf(m)} mỗi lượt, ${armies}`), tiles([
            ['Tỉ lệ thắng', n ? percent(share(m)) : '–', 'Hoà tính nửa ván'],
            ['Sai số', n ? `±${percent(error(m))}` : '–', 'Một độ lệch chuẩn'],
            ['Thắng', number(m.wins)], ['Thua', number(m.losses)], ['Hoà', number(m.draws)],
            ['Số ván', `${number(n)} / ${number(m.games)}`],
            ['Round mỗi ván', n ? number(m.rounds / n, 1) : '–']
        ]), verdict && h('p', {}, verdict, m.crowned ? `. ${m.a} đã thành bản tốt nhất.` : '.'))],
        m.curve?.length > 1 && [['curve', m.id, m.curve.length], () => card('Tỉ lệ thắng theo số ván', null, lineChart({
            series: [{ name: 'Tỉ lệ thắng', points: m.curve }], range: [0, 1], limit: { name: 'Ngang sức', y: 0.5 },
            xName: 'Ván', xMax: m.games, label: 'Tỉ lệ thắng theo số ván đã đấu', format: v => percent(v, 0)
        }))],
        m.sides && [['sides', m.id, m.sides], () => card('Hai bên tìm kiếm', null, table(['Bên', '#Ply trung bình', '#Thế cờ mỗi giây', '#ms mỗi lượt', '#Lượt lâu nhất (ms)', '#Số lượt'], sideRows(m)))]
    ];
}

function historyCard(matches) {
    return card('Lịch sử đấu', null, matches.length ? table(
        ['Lúc', 'Mạng', 'Đối thủ', 'Giới hạn', 'Đội hình', '#Thắng', '#Thua', '#Hoà', '#Tỉ lệ thắng', '#Ply', '#Ply đối thủ'],
        [...matches].reverse().map(m => [
            date(m.at), m.a, foe(m), limitOf(m), m.mine || m.other ? `${m.mine || 'Ngẫu nhiên'} / ${m.other || 'Ngẫu nhiên'}` : 'Ngẫu nhiên', m.wins, m.losses, m.draws,
            `${percent(share(m))} ±${number(error(m) * 100, 1)}${m.done ? '' : ' (dừng sớm)'}`,
            ...m.sides.map(s => number(s.depth / s.turns, 1))
        ])) : h('p', { className: 'empty' }, 'Chưa có trận nào.'));
}

function showMatches() {
    const running = state.job?.kind === 'match' && state.job, last = state.last.match;
    const cards = [];
    if (running) cards.push(...matchCards(running, true));
    else if (last?.failed) cards.push([['failed', last.id], () => card('Trận đấu bị lỗi', null, h('p', { className: 'error' }, last.failed))]);
    else if (last && played(last)) cards.push(...matchCards(last));
    draw($('#matching'), [...cards, [['history', state.matches.length], () => historyCard(state.matches)]]);
}

function fillSelect(select, groups) {
    const old = select.value;
    const key = JSON.stringify(groups);
    if (select.dataset.key === key) return;
    select.dataset.key = key;
    select.replaceChildren(...groups.map(([name, options]) => h('optgroup', { label: name }, options.map(([value, text]) => h('option', { value }, text)))));
    if ([...select.options].some(o => o.value === old)) select.value = old;
}

function showMatchForm() {
    const form = $('#match-form').elements;
    const names = [...state.networks].reverse().map(n => [n.name, n.name === state.best ? `${n.name} (tốt nhất)` : n.name]);
    fillSelect(form.network, [['Mạng', names]]);
    fillSelect(form.against, [
        ['House AI', Object.entries(LEVELS).map(([value, name]) => [`house:${value}`, `House AI ${name}`])],
        ['Mạng', names.map(([value, name]) => [`network:${value}`, name])]
    ]);
    const byTime = form.kind.value === 'ms', house = form.against.value.startsWith('house:');
    $('#limit-name').textContent = byTime ? 'Mili giây' : 'Số ply';
    $('#limit-note').textContent = house
        ? 'House AI luôn nghĩ theo giới hạn riêng của mức độ khó, chỉ mạng dùng giới hạn này.'
        : byTime ? 'So sức đánh thật: mạng chậm hơn thì nghĩ được ít ply hơn.' : 'So riêng chất lượng chấm điểm, không tính tốc độ.';
    $('#crown-field').hidden = form.against.value !== `network:${state.best}`;
    $('#crown-field').title = 'Cần từ 100 ván, cùng thời gian, đội hình ngẫu nhiên, và tỉ lệ thắng trên 50% quá hai lần sai số';
}

// ---------------------------------------------------------------- networks

function showNetworks() {
    // The latest match against each opponent says most
    const latest = (name, test) => {
        const m = state.matches.findLast(x => x.a === name && test(x));
        return m ? `${percent(share(m), 0)} (${played(m)} ván, ${limitOf(m)})` : '–';
    };
    const best = state.networks.find(n => n.name === state.best);
    const cards = [];
    if (best) {
        cards.push([['best', state.crowns], () => card(`Bản tốt nhất: ${best.name}`, shape(best.options), table(['Lên ngôi lúc', 'Mạng', 'Thắng bản', '#Tỉ lệ thắng', '#Số ván'],
            [...state.crowns].reverse().map(c => [date(c.at), c.name, c.beat || 'Bản đầu tiên', c.beat ? `${percent(c.share)} ±${number(c.error * 100, 1)}` : '–', c.games ? number(c.games) : '–'])))]);
    }
    cards.push([['all', state.best, state.networks, state.matches.length], () => card('Tất cả các bản', null, state.networks.length ? table(
        ['Mạng', 'Tạo lúc', 'Các lớp ẩn', 'Kích hoạt', '#Tham số', '#Log loss', '#Đoán đúng', 'Gặp mạng khác', 'Gặp House AI', ''],
        [...state.networks].reverse().map(n => [
            n.name === state.best ? h('b', {}, `★ ${n.name}`) : n.name, date(n.made), n.options.layers.replaceAll(',', ' → '), ACTIVATIONS[n.options.activation],
            number(n.parameters), number(n.best.choose, 4), percent(n.best.right),
            latest(n.name, m => m.b.network), latest(n.name, m => m.b.house),
            h('span', {},
                h('button', { onclick: () => { $('#match-form').elements.network.value = n.name; showTab('match'); } }, 'Đấu'), ' ',
                h('button', { disabled: n.name === state.best, onclick: () => lab.remove(n.name).catch(e => alert(e.message)) }, 'Xoá'))
        ])) : h('p', { className: 'empty' }, 'Chưa có mạng nào.'))]);
    draw($('#networks'), cards);
}

// ---------------------------------------------------------------- frame

function showJob() {
    const { job, queue } = state;
    $('#job').hidden = !job;
    if (!job) return;
    let done = 0, text;
    if (job.kind === 'train') {
        const { start, step, history, options } = job;
        if (start) done = Math.max(history.length, step ? step.epoch - 1 + step.step / start.stepsPerEpoch : 0) / options.epochs;
        text = `Huấn luyện ${job.name}`;
    } else {
        done = played(job) / job.games;
        text = `${job.a} gặp ${foe(job)}`;
    }
    const left = done > 0.02 && job.seconds ? `, còn khoảng ${time(job.seconds / done - job.seconds)}` : '';
    $('#job-name').textContent = text;
    $('#job progress').value = done;
    $('#job-left').textContent = percent(done, 0) + left;
    $('#job-queue').textContent = queue.length ? `${queue.length} việc đang chờ` : '';
    $('#job-clear').hidden = !queue.length;
}

function showTab(name) {
    for (const page of document.querySelectorAll('main')) page.hidden = page.dataset.page !== name;
    for (const tab of document.querySelectorAll('[role=tab]')) tab.setAttribute('aria-selected', tab.dataset.tab === name);
    if (state) showMatchForm();
}

function show(now) {
    state = now;
    $('#best').textContent = state.best ? `★ Bản tốt nhất: ${state.best}` : '';
    $('#problems').replaceChildren(...state.problems.map(text => h('p', { className: 'error' }, text)));
    const files = $('#files');
    const key = JSON.stringify(state.files);
    if (files.dataset.key !== key) {
        const known = [...files.querySelectorAll('input')], off = known.filter(i => !i.checked).map(i => i.value);
        files.dataset.key = key;
        files.replaceChildren(...state.files.map(f => h('label', {}, h('input', { type: 'checkbox', value: f.name, checked: !off.includes(f.name) }), `${f.name} (${number(f.boards)} thế cờ)`)));
    }
    showJob();
    showTraining();
    showMatchForm();
    showMatches();
    showNetworks();
}

function submit(form, work) {
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const complaint = form.querySelector('.error');
        complaint.textContent = '';
        try {
            await work(form.elements);
        } catch (e) {
            complaint.textContent = e.message;
        }
    });
}

$('#blocks').append(...Object.entries(BLOCKS).map(([value, [name]]) => h('label', {}, h('input', { type: 'checkbox', value, checked: true }), name)));
$('#train-form').addEventListener('input', showShape);
$('#match-form').addEventListener('input', showMatchForm);
$('#match-form').elements.kind.addEventListener('change', (event) => { $('#match-form').elements.limit.value = event.target.value === 'ms' ? 100 : 4; });
for (const tab of document.querySelectorAll('[role=tab]')) tab.addEventListener('click', () => showTab(tab.dataset.tab));

submit($('#train-form'), async () => {
    const options = trainOptions();
    if (!options.blocks) throw new Error('Chọn ít nhất một nhóm đầu vào');
    shown = null;
    await lab.train(options);
});
submit($('#match-form'), (form) => {
    const [kind, name] = form.against.value.split(':');
    return lab.match({
        network: form.network.value, against: { [kind]: name }, games: form.games.value, limit: { [form.kind.value]: form.limit.value },
        mine: form.mine.value.trim(), other: form.other.value.trim(), crown: !$('#crown-field').hidden && form.crown.checked
    });
});

$('#open-data').addEventListener('click', () => lab.openData());
// A file may have been put there in the meantime
window.addEventListener('focus', () => lab.state().then(show));
$('#job-stop').addEventListener('click', () => state.job && lab.cancel(state.job.id));
$('#job-clear').addEventListener('click', () => lab.clearQueue());
showTab('train');
showShape();
lab.onState(show);
lab.state().then(show);
