// Remaining think time for the side to move. The server sends a deadline; this
// page only counts down, and turns red when a few seconds are left.
import { t } from './i18n.js';

const LOW_MS = 5000;

export function createThinkClock(el) {
    let clock = null;
    let skew = 0;
    let timer = null;

    function leftMs() {
        if (!clock) return 0;
        return Math.max(0, clock.deadline - (Date.now() + skew));
    }

    function paint() {
        if (!el) return;
        if (!clock) {
            el.hidden = true;
            el.classList.remove('is-low');
            return;
        }
        const ms = leftMs();
        const seconds = Math.ceil(ms / 1000);
        el.hidden = false;
        el.classList.toggle('is-low', ms <= LOW_MS);
        el.querySelector('b').textContent = String(seconds);
        el.querySelector('span').textContent = t('clock.left');
        el.setAttribute('aria-label', t('clock.label', { n: seconds }));
    }

    function set(next) {
        clock = next?.deadline ? next : null;
        skew = clock?.serverNow ? clock.serverNow - Date.now() : 0;
        paint();
        clearInterval(timer);
        timer = clock ? setInterval(paint, 200) : null;
    }

    return { set, paint };
}
