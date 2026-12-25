// The rules dialog: one tab per topic.
import { UNIT_TYPES } from '../core-logic/definitions.js';
import { statsHtml, unitImage } from './ui.js';

const s = name => `<span class="who"><img src="${unitImage(name)}" alt="">${name}</span>`;

const NOTES = {
    vi: {
        Ranger: ['Adjacent Penalty', 'Đầu lượt nếu địch đứng sát thì mất hết đòn đánh cả lượt.'],
        Tanker: ['Sacrifice, Rào chắn', '−1 HP để hồi +1 cho đồng đội sát bên. Hai Tanker dựng được rào chắn.'],
        Assassin: ['Không kỹ năng', 'Nhanh nhất trong ba quân thường.'],
        Trezdin: ['Berserk', 'Khi còn một mình (không tính Base): +1 HP và +1 tốc độ, một lần.'],
        Trarex: ['Không Adjacent Penalty', 'Bắn xa mà không sợ bị áp sát.'],
        Taki: ['Lock', 'Khóa không cho địch di chuyển 2 round, Taki nhận Dash +1 tốc độ.'],
        Ara: ['Adjacent Penalty', 'Tầm xa nhất, nhưng bị áp sát thì mất hết đòn đánh lượt đó.'],
        Nizza: ['Wind Walk, Suicide', 'Đi xuyên quân. Còn 1 HP có thể tự sát, 8 ô quanh mất 1 HP.'],
        Wizzi: ['Heal', '+1 HP cho đồng đội hoặc Base nhà trong tầm phép 5.']
    },
    en: {
        Ranger: ['Adjacent Penalty', 'With an enemy right beside it at turn start, it cannot attack that turn.'],
        Tanker: ['Sacrifice, Barrier', 'Lose 1 HP to give +1 to an ally beside it. Two Tankers can close a square.'],
        Assassin: ['No skill', 'The fastest of the three regular units.'],
        Trezdin: ['Berserk', 'When it is the last unit (Base ignored): +1 HP and +1 speed, once.'],
        Trarex: ['No Adjacent Penalty', 'Shoots from afar even with enemies beside it.'],
        Taki: ['Lock', 'The target cannot move for 2 rounds, and Taki gains Dash +1 speed.'],
        Ara: ['Adjacent Penalty', 'The longest range, but no attacks on a turn that starts next to an enemy.'],
        Nizza: ['Wind Walk, Suicide', 'Walks through units. At 1 HP it can blow up: the 8 squares around lose 1 HP.'],
        Wizzi: ['Heal', '+1 HP to an ally or your Base within magic range 5.']
    }
};

function unitNotes(names, lang) {
    return `<div class="unit-notes">${names.map(name => {
        const [skill, text] = NOTES[lang][name];
        return `<div class="unit-note"><img src="${unitImage(name)}" alt=""><div><h4>${name}</h4>${statsHtml(UNIT_TYPES[name])}<p><em>${skill}.</em> ${text}</p></div></div>`;
    }).join('')}</div>`;
}

function counterPicture() {
    const unit = (name, x, y) => `<rect x="${x - 31}" y="${y - 31}" width="62" height="62" rx="13" fill="#8fc0f2" stroke="#0b0a10" stroke-width="4"/>
        <image href="${unitImage(name)}" x="${x - 34}" y="${y - 30}" width="68" height="68" clip-path="inset(1px 6px 9px 6px round 10px)"/>
        <text x="${x}" y="${y + 50}" text-anchor="middle" font-family="Grenze" font-weight="800" font-size="18" fill="#3a1d0d">${name}</text>`;
    const arrow = d => `<path d="${d}" fill="none" stroke="#a81f1a" stroke-width="5" marker-end="url(#counter-tip)"/>`;
    return `<svg viewBox="0 0 280 226" aria-hidden="true"><defs><marker id="counter-tip" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto"><path d="M0 0L4 2L0 4z" fill="#a81f1a"/></marker></defs>
        ${arrow('M182 52L213 107')}${arrow('M192 162H90')}${arrow('M66 118L98 60')}
        ${unit('Ranger', 140, 34)}${unit('Tanker', 235, 160)}${unit('Assassin', 45, 160)}</svg>`;
}

// In the order of the tabs: [id, tab name, HTML]
export function rulesSections(lang) {
    const L = (vi, en) => (lang === 'vi' ? vi : en);
    return [
        ['goal', L('Mục tiêu', 'Goal'), `
<p>${L(
        `Thắng bằng một trong hai cách: phá ${s('Base')} địch (HP về 0), hoặc tiêu diệt <strong>toàn bộ quân lính</strong> (Base không tính là quân lính). Hết <strong>round 20</strong> mà chưa phân thắng bại thì <strong>hòa</strong>.`,
        `Win by destroying the enemy ${s('Base')} (HP to 0) or wiping out <strong>all enemy units</strong> (the Base does not count as a unit). After <strong>round 20</strong> with no winner, the match is a <strong>draw</strong>.`)}</p>
<h4>${L('Bàn cờ và Căn cứ', 'Board and Base')}</h4>
<p>${L(
        `Bàn <strong>12 hàng × 11 cột</strong>. Mỗi bên một ${s('Base')} (HP ${UNIT_TYPES.Base.hp}, không đi lượt). Base chiếm ô, chặn đường, là mục tiêu hợp lệ (mỗi đòn −1 HP). Base địch tính là quân sát bên.`,
        `The board is <strong>12 rows × 11 columns</strong>. Each side has a ${s('Base')} (${UNIT_TYPES.Base.hp} HP, never takes a turn). The Base occupies a square, blocks movement, and is a valid target (1 damage per hit). An enemy Base counts as an adjacent enemy.`)}</p>
<p>${L(
        `${s('Wizzi')} hồi được Base nhà; ${s('Tanker')} sacrifice được cho Base nhà nếu đứng cạnh.`,
        `${s('Wizzi')} can heal your Base; a ${s('Tanker')} can Sacrifice into your Base if adjacent.`)}</p>`],

        ['turns', L('Thứ tự lượt đi', 'Turn order'), `
<p>${L(
        'Một round kết thúc khi mọi quân còn sống (trừ Base) đã đi. Mỗi round một bên giữ <strong>ưu tiên</strong>, đổi bên sau round. Bên có <strong>movement point</strong> (MP: tổng tốc độ quân còn sống chưa đi) cao hơn được đi tiếp; hòa thì bên ưu tiên đi.',
        'A round ends when every living unit (not the Base) has acted. Each round one side holds <strong>priority</strong>, swapping after the round. The side with higher <strong>movement points</strong> (MP: sum of speed of living units that have not acted) moves next; ties go to the priority side.')}</p>
<h4>${L('Một lượt', 'A turn')}</h4>
<p>${L(
        'Được <strong>di chuyển</strong> và/hoặc <strong>một hành động</strong> (đánh / heal / sacrifice / tự sát). Hành động kết thúc lượt: muốn vừa đi vừa đánh thì <strong>đi trước, đánh sau</strong>. Không đi/không đánh được thì bỏ lượt.',
        'A unit may <strong>move</strong> and/or take <strong>one action</strong> (attack / heal / sacrifice / suicide). An action ends the turn: to move and attack, <strong>move first, then act</strong>. If you cannot move or act, you skip.')}</p>`],

        ['units', L('Quân lính và hero', 'Units and heroes'), `
<p>${L('Mỗi bên: <strong>1 hero + 5 quân</strong>', 'Each side: <strong>1 hero + 5 units</strong>')} (${s('Ranger')} / ${s('Tanker')} / ${s('Assassin')}).</p>
${unitNotes(['Ranger', 'Tanker', 'Assassin', 'Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'], lang)}
<h4>${L('Chỉ số', 'Stats')}</h4>
<ul>
<li><strong>HP:</strong> ${L('mọi đòn gây đúng 1 sát thương. Hồi máu không vượt máu gốc.', 'every hit deals exactly 1 damage. Healing never exceeds max HP.')}</li>
<li><strong>${L('Tốc độ', 'Speed')}:</strong> ${L(`số bước tối đa (4 hướng). Không đi xuyên quân/Base, trừ ${s('Nizza')}. Ô đích phải trống. Tốc độ .5 của hero dùng cho thứ tự lượt (tổng movement point).`, `max steps (4 directions). You cannot path through units or Bases except ${s('Nizza')}. Destination must be empty. Hero .5 speed is for turn order (movement-point totals).`)}</li>
<li><strong>${L('Tầm đánh', 'Range')}:</strong> ${L('khoảng cách Manhattan ≤ tầm. Không bị chắn.', 'Manhattan distance ≤ range. Line of sight is never blocked.')}</li>
</ul>`],

        ['skills', L('Hiệu ứng, kỹ năng', 'Skills and effects'), `
<ul>
<li><strong>Adjacent Penalty</strong> (${s('Ranger')}, ${s('Ara')}): ${L('đầu lượt nếu địch (kể cả Base) đứng sát 4 hướng thì mất hết khả năng tấn công cả lượt.', 'at turn start, an orthogonally adjacent enemy (including Base) removes all attacks for that turn.')}</li>
<li><strong>Lock</strong> (${s('Taki')}): ${L('mục tiêu không đi được 2 round nhưng vẫn đánh/heal được. Taki nhận Dash +1 tốc độ (tối đa 4.5).', 'the target cannot move for 2 rounds but can still attack/heal. Taki gains Dash +1 speed (capped at 4.5).')}</li>
<li><strong>Berserk</strong> (${s('Trezdin')}): ${L('khi còn một mình (không tính Base) thì +1 HP và +1 tốc độ, chỉ một lần.', 'when Trezdin is your last living unit (Base ignored), +1 HP and +1 speed, once.')}</li>
<li><strong>Wind Walk</strong> (${s('Nizza')}): ${L('đi xuyên quân, Manhattan ≤ tốc độ, ô đích trống.', 'walk through units, Manhattan ≤ speed, empty destination.')}</li>
<li><strong>Suicide</strong> (${s('Nizza')}, ${L('còn 1 HP', 'at 1 HP')}): ${L('chết và mọi quân/Base trong 8 ô quanh mất 1 HP.', 'Nizza dies and every unit/Base in the 8 nearby squares loses 1 HP.')}</li>
<li><strong>Heal</strong> (${s('Wizzi')}): ${L('+1 HP đồng đội hoặc Base nhà trong tầm phép 5 (kể cả bản thân).', '+1 HP to an ally or your Base within magic range 5 (including self).')}</li>
<li><strong>Sacrifice</strong> (${s('Tanker')}): ${L('tự −1 HP để hồi +1 cho đồng đội/Base sát 4 hướng (không tự hồi mình).', 'lose 1 HP to heal +1 an orthogonally adjacent ally/Base (not yourself).')}</li>
</ul>`],

        ['barrier', L('Rào chắn', 'Barrier'), `
<p>${L(
        `Hai ${s('Tanker')} cùng phe, cùng hàng hoặc cột, cách nhau đúng 1 ô trống thì ô đó thành rào: địch không vào được, phải đi vòng.`,
        `Two allied ${s('Tanker')} in the same row or column with exactly 1 empty square between them close that square: enemies cannot enter it and must go around.`)}</p>
<ul>
<li>${L('Quân mình vẫn qua được, đòn đánh xa không bị chặn.', 'Allies may pass, and shots are not blocked.')}</li>
<li>${L(`${s('Nizza')} bay qua được nhưng không đứng vào.`, `${s('Nizza')} can fly over but not land there.`)}</li>
<li>${L('Rào mất khi một Tanker chết hoặc rời chỗ.', 'The barrier ends when either Tanker dies or moves away.')}</li>
</ul>`],

        ['counters', L('Tam giác khắc chế', 'Counters'), `
<div class="counter">${counterPicture()}<ul>
<li><strong>${L('Ranger khắc Tanker', 'Ranger beats Tanker')}:</strong> ${L('bắn rồi lùi, Tanker không đuổi kịp.', 'it shoots and steps back, and the Tanker cannot catch it.')}</li>
<li><strong>${L('Tanker khắc Assassin', 'Tanker beats Assassin')}:</strong> ${L('5 máu chịu đòn lâu hơn 3 máu.', '5 HP outlasts 3 HP.')}</li>
<li><strong>${L('Assassin khắc Ranger', 'Assassin beats Ranger')}:</strong> ${L('áp sát trong một lượt, Ranger mất đòn đánh.', 'it closes in within one turn, and the Ranger loses its attacks.')}</li>
<li>${L('<strong>Hero</strong> là những quân bẻ gãy vòng tròn này.', '<strong>Heroes</strong> are the units that break this circle.')}</li>
</ul></div>`]
    ];
}
