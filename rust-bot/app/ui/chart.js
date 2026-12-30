// A line chart: series [{ name, points: [[x, y]] }], limit { name, y }

const SVG = 'http://www.w3.org/2000/svg';
const HEIGHT = 260, LEFT = 48, RIGHT = 16, TOP = 14, BOTTOM = 26;

// eslint-disable-next-line no-unused-vars
function lineChart({ series, limit, range, xName, label, format, xMax }) {
    const box = document.createElement('div');
    box.className = 'chart';
    const all = series.flatMap(s => s.points);
    let [low, high] = range || [Math.min(...all.map(p => p[1]), limit?.y ?? Infinity), Math.max(...all.map(p => p[1]), limit?.y ?? -Infinity)];
    const step = niceStep((high - low || 0.1) / 4);
    if (!range) { low = Math.floor(low / step) * step; high = Math.ceil(high / step) * step; }
    const first = Math.min(...all.map(p => p[0])), last = Math.max(xMax || 0, first + 1, ...all.map(p => p[0]));

    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
    box.append(svg);
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;
    box.append(tip);

    function draw() {
        const width = box.clientWidth;
        if (!width) return;
        svg.replaceChildren();
        svg.setAttribute('viewBox', `0 0 ${width} ${HEIGHT}`);
        const x = v => LEFT + (v - first) / (last - first) * (width - LEFT - RIGHT);
        const y = v => TOP + (high - v) / (high - low) * (HEIGHT - TOP - BOTTOM);
        const add = (name, attributes, text) => {
            const node = document.createElementNS(SVG, name);
            for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
            if (text !== undefined) node.textContent = text;
            svg.append(node);
            return node;
        };
        for (let k = 0; low + k * step <= high + step / 1000; k++) {
            const v = low + k * step;
            add('line', { class: 'grid', x1: LEFT, x2: width - RIGHT, y1: y(v), y2: y(v) });
            add('text', { x: LEFT - 8, y: y(v) + 4, 'text-anchor': 'end' }, format(v));
        }
        const xStep = Math.max(1, niceStep((last - first) / 8));
        for (let v = Math.ceil(first / xStep) * xStep; v <= last; v += xStep) {
            add('text', { x: x(v), y: HEIGHT - 6, 'text-anchor': 'middle' }, v.toLocaleString('vi'));
        }
        if (limit) {
            add('line', { class: 'limit', x1: LEFT, x2: width - RIGHT, y1: y(limit.y), y2: y(limit.y) });
            add('text', { x: width - RIGHT, y: y(limit.y) + (series[0].points.at(-1)?.[1] > limit.y ? 16 : -6), 'text-anchor': 'end' }, `${limit.name} ${format(limit.y)}`);
        }
        series.forEach(({ points }, k) => {
            if (!points.length) return;
            add('path', { class: `data s${k}`, d: points.map(([a, b], i) => `${i ? 'L' : 'M'}${x(a)},${y(b)}`).join('') });
            const [a, b] = points.at(-1);
            add('circle', { class: `dot s${k}`, cx: x(a), cy: y(b), r: 5 });
        });
        const cross = add('line', { class: 'cross', y1: TOP, y2: HEIGHT - BOTTOM, visibility: 'hidden' });
        const xs = [...new Set(all.map(p => p[0]))].sort((a, b) => a - b);
        svg.onpointermove = (event) => {
            const at = event.clientX - svg.getBoundingClientRect().left;
            const near = xs.reduce((best, v) => (Math.abs(x(v) - at) < Math.abs(x(best) - at) ? v : best));
            cross.setAttribute('x1', x(near));
            cross.setAttribute('x2', x(near));
            cross.setAttribute('visibility', 'visible');
            tip.replaceChildren(`${xName} ${near.toLocaleString('vi')}`);
            series.forEach(({ name, points }, k) => {
                const point = points.find(p => p[0] === near);
                if (!point) return;
                const row = document.createElement('div'), key = document.createElement('span');
                key.className = `key s${k}`;
                row.append(key, `${name}: ${format(point[1])}`);
                tip.append(row);
            });
            tip.hidden = false;
            tip.style.left = `${Math.min(x(near) + 12, width - tip.offsetWidth)}px`;
            if (x(near) + 12 + tip.offsetWidth > width) tip.style.left = `${x(near) - 12 - tip.offsetWidth}px`;
        };
        svg.onpointerleave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
    }
    new ResizeObserver(draw).observe(box);
    return box;
}

function niceStep(rough) {
    const power = 10 ** Math.floor(Math.log10(rough));
    return [1, 2, 5, 10].find(n => n * power >= rough * 0.999) * power;
}
