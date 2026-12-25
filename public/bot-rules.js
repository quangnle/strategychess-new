// The game rules for bot writers, as Markdown. The guide shows this text and the
// Copy buttons put the same text on the clipboard, ready to paste into a prompt.
// Numbers come from core-logic; keep the wording in step with game-logic.js.

import { BOARD_COLS, BOARD_ROWS, UNIT_TYPES } from '../core-logic/definitions.js';

const SOLDIERS = ['Ranger', 'Tanker', 'Assassin'];
const HEROES = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
const SKILLS = {
    Ranger: ['Adjacent Penalty', 'Adjacent Penalty'],
    Tanker: ['Sacrifice, Rào chắn', 'Sacrifice, Barrier'],
    Assassin: ['Không có', 'None'],
    Trezdin: ['Berserk', 'Berserk'],
    Trarex: ['Không có (bắn xa mà không bị Adjacent Penalty)', 'None (shoots from afar without Adjacent Penalty)'],
    Taki: ['Lock, Dash', 'Lock, Dash'],
    Ara: ['Adjacent Penalty', 'Adjacent Penalty'],
    Nizza: ['Wind Walk, Suicide', 'Wind Walk, Suicide'],
    Wizzi: ['Heal (tầm phép 5)', 'Heal (magic range 5)']
};

function statTable(names, vi) {
    const head = vi
        ? ['Quân', 'Máu (HP)', 'Tốc độ', 'Đi tối đa', 'Tầm đánh', 'Kỹ năng']
        : ['Unit', 'HP', 'Speed', 'Max steps', 'Range', 'Skills'];
    const rows = names.map(name => {
        const { hp, speed, range } = UNIT_TYPES[name];
        // Walkers round a half step up; Wind Walk rounds it down
        const steps = name === 'Nizza' ? Math.floor(speed) : Math.ceil(speed);
        return [name, hp, speed, steps, range, SKILLS[name][vi ? 0 : 1]];
    });
    return [head, head.map(() => '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n');
}

export function rulesText(lang) {
    const vi = lang === 'vi';
    return vi ? `# Luật chơi Strategy Chess

## 1. Mục tiêu

Cờ chiến thuật theo lượt cho hai bên, Blue và Red. Mỗi bên có 1 Base, 1 hero và 5 quân lính. Một bên thắng khi:

- phá được Base của địch (Base về 0 máu), hoặc
- hạ hết hero và quân lính của địch (Base không tính).

Đánh hết 20 round mà chưa ai thắng thì hoà. Nếu cả hai bên cùng hết quân trong một nước đi thì Red thắng, trừ khi nước đó cũng phá được một Base: khi đó bên còn Base thắng.

## 2. Bàn cờ

- Bàn có ${BOARD_ROWS} hàng (\`row\` 0–${BOARD_ROWS - 1}) và ${BOARD_COLS} cột (\`col\` 0–${BOARD_COLS - 1}). Hàng 0 ở trên cùng.
- Mỗi ô chứa tối đa một quân. Mọi quân đều chắn đường, kể cả Base và quân cùng phe.
- Khoảng cách giữa hai ô luôn là |Δrow| + |Δcol|. Ô chéo sát nhau có khoảng cách 2.

Vị trí ban đầu:

| Quân | Blue | Red |
| --- | --- | --- |
| Base | hàng 11, cột 5 | hàng 0, cột 5 |
| 5 quân lính | hàng 10, cột 3–7 | hàng 1, cột 3–7 |
| Hero | hàng 9, cột 5 | hàng 2, cột 5 |

Quân lính xếp từ cột 3 đến cột 7 theo đúng thứ tự trong đội hình.

## 3. Các loại quân

Mỗi bên chọn 1 hero và đúng 5 quân lính, được chọn trùng.

Quân lính:

${statTable(SOLDIERS, vi)}

Hero:

${statTable(HEROES, vi)}

Base có ${UNIT_TYPES.Base.hp} máu, không di chuyển, không đánh và không có lượt. Base là mục tiêu đánh được như mọi quân khác, và cũng được hồi máu.

## 4. Round và thứ tự lượt

Một round kết thúc khi mọi quân còn sống của cả hai bên đã đi xong lượt của mình. Trong round, sau mỗi lượt, game chọn bên đi tiếp:

1. Cộng tốc độ của những quân còn sống và chưa đi trong round này, riêng cho từng bên. Dùng đúng số lẻ .5 và tính cả Dash.
2. Bên có tổng lớn hơn được đi.
3. Bằng nhau thì bên giữ quyền ưu tiên được đi. Blue giữ quyền ở round đầu, sau đó đổi bên mỗi round.

Bên được đi tự chọn một quân chưa đi. Vì vậy hai bên không nhất thiết xen kẽ: một bên có thể đi nhiều quân liên tiếp.

## 5. Một lượt của quân

Trong lượt của mình, một quân được làm theo một trong các cách:

- di chuyển, rồi làm một hành động;
- chỉ di chuyển;
- chỉ làm một hành động;
- bỏ lượt.

Hành động là một trong bốn loại: đánh, Heal, Sacrifice, Suicide.

- Mỗi lượt di chuyển tối đa một lần và hành động tối đa một lần.
- Hành động xong là hết lượt. Không thể đánh rồi mới đi.
- Sau khi di chuyển, nếu quân đó không còn ai để đánh, Heal hay Sacrifice thì lượt tự kết thúc.
- Đã đi bằng một quân thì phải xong lượt quân đó rồi mới tới quân khác.

## 6. Di chuyển

- Mỗi bước sang một ô trên, dưới, trái hoặc phải. Không đi chéo.
- Không đi xuyên qua quân nào. Ô đến phải trống.
- Tốc độ lẻ được làm tròn lên: 2.5 đi được 3 bước, 3.5 đi được 4 bước. Riêng Nizza làm tròn xuống: 5.5 đi được 5 ô.

## 7. Tấn công

- Đánh được quân địch, kể cả Base, khi khoảng cách ≤ tầm đánh.
- Không gì chắn được đòn đánh: bắn xuyên qua mọi quân và rào chắn.
- Mọi đòn đều gây đúng 1 sát thương. Không có phản đòn, né hay chí mạng.
- Quân về 0 máu bị loại khỏi bàn cờ.

## 8. Kỹ năng

**Adjacent Penalty (Ranger, Ara).** Khi có quân địch, kể cả Base địch, ở một trong 4 ô sát bên thì quân này không đánh được. Chạy ra chỗ khác trong lượt đó vẫn không đánh được. Tự đi tới cạnh địch cũng bị. Hiệu ứng được xét lại sau mỗi lượt, và mất khi không còn địch sát bên.

**Sacrifice (Tanker).** Mất 1 máu của mình để hồi 1 máu cho một quân cùng phe ở 4 ô sát bên. Cần có ít nhất 2 máu. Mục tiêu phải đang thiếu máu, có thể là Base nhà, và không thể là chính nó.

**Rào chắn (hai Tanker).** Hai Tanker cùng phe, cùng hàng hoặc cùng cột, cách nhau đúng một ô trống thì ô giữa thành rào chắn. Quân địch không đi vào hay đi qua ô đó được. Quân cùng phe thì được. Rào không chặn đòn đánh. Rào mất khi một Tanker chết hoặc rời chỗ, hoặc khi có quân đứng vào ô giữa.

**Berserk (Trezdin).** Khi Trezdin là quân duy nhất còn sống của phe mình (không tính Base), nó hồi 1 máu và tăng 1 tốc độ tới hết trận. Chỉ xảy ra một lần.

**Lock (Taki).** Mục tiêu còn sống sau đòn đánh của Taki không di chuyển được trong phần còn lại của round này và cả round sau. Quân bị Lock vẫn đánh, Heal, Sacrifice và Suicide được. Đánh lại thì Lock tính lại từ đầu.

**Dash (Taki).** Sau khi đánh, Taki tăng 1 tốc độ (từ 3.5 lên 4.5, đi được 5 bước) trong phần còn lại của round này và cả round sau. Đánh tiếp khi đang có Dash thì không kéo dài thêm.

**Wind Walk (Nizza).** Bay qua mọi quân và rào chắn, tới bất kỳ ô trống nào cách tối đa 5 ô. Không đáp được xuống ô rào của địch.

**Suicide (Nizza).** Chỉ dùng được khi Nizza còn đúng 1 máu. Nizza chết, và mọi quân ở 8 ô xung quanh mất 1 máu, kể cả quân cùng phe và Base của cả hai bên. Dùng được ngay, không cần di chuyển. Nếu di chuyển trước thì chỉ còn dùng được khi có địch ở 4 ô sát bên, vì nếu không thì lượt đã tự kết thúc.

**Heal (Wizzi).** Hồi 1 máu cho một quân cùng phe trong khoảng cách 5, kể cả chính mình và Base nhà.

Không cách hồi máu nào vượt quá máu ban đầu của quân.

## 9. Gợi ý chiến thuật

- Ranger thắng Tanker nhờ bắn từ xa rồi giữ khoảng cách. Tanker thắng Assassin nhờ nhiều máu. Assassin thắng Ranger nhờ áp sát.
- Áp sát Ranger hoặc Ara làm chúng mất đòn đánh, kể cả khi chưa hạ được.
- Quân đi trước làm tổng tốc độ của bên mình giảm, nên thứ tự dùng quân quyết định bên nào được đi tiếp.
- Base chỉ có ${UNIT_TYPES.Base.hp} máu và không đánh trả: ${UNIT_TYPES.Base.hp} đòn là thắng.` : `# Strategy Chess rules

## 1. Goal

A turn-based tactics game for two sides, Blue and Red. Each side has 1 Base, 1 hero and 5 soldiers. A side wins when it:

- destroys the enemy Base (0 HP), or
- kills the enemy hero and all enemy soldiers (the Base does not count).

If nobody has won after 20 rounds, the match is a draw. If one action leaves both sides without units, Red wins, unless that action also destroyed a Base: then the side whose Base stands wins.

## 2. Board

- The board has ${BOARD_ROWS} rows (\`row\` 0–${BOARD_ROWS - 1}) and ${BOARD_COLS} columns (\`col\` 0–${BOARD_COLS - 1}). Row 0 is at the top.
- A cell holds at most one unit. Every unit blocks the way, including Bases and allies.
- The distance between two cells is always |Δrow| + |Δcol|. Diagonal neighbours are at distance 2.

Starting positions:

| Unit | Blue | Red |
| --- | --- | --- |
| Base | row 11, col 5 | row 0, col 5 |
| 5 soldiers | row 10, cols 3–7 | row 1, cols 3–7 |
| Hero | row 9, col 5 | row 2, col 5 |

Soldiers fill columns 3 to 7 in the order they have in the army.

## 3. Units

Each side picks 1 hero and exactly 5 soldiers. Repeats are allowed.

Soldiers:

${statTable(SOLDIERS, vi)}

Heroes:

${statTable(HEROES, vi)}

A Base has ${UNIT_TYPES.Base.hp} HP, never moves, never attacks and has no turn. It can be attacked like any other unit, and it can be healed.

## 4. Rounds and turn order

A round ends when every living unit of both sides has had its turn. During a round, after each turn, the game picks the side that goes next:

1. For each side, add up the speed of its living units that have not acted this round. The .5 counts, and so does Dash.
2. The side with the higher total goes.
3. On a tie, the side with priority goes. Blue has priority in the first round, then it switches every round.

That side chooses any of its units that have not acted. Sides therefore do not strictly alternate: one side can play several units in a row.

## 5. A unit's turn

On its turn, a unit does one of these:

- moves, then takes one action;
- only moves;
- only takes one action;
- skips.

An action is one of four: attack, Heal, Sacrifice, Suicide.

- At most one move and one action per turn.
- The action ends the turn. A unit cannot attack first and then move.
- After a move, if the unit has nobody to attack, Heal or Sacrifice for, its turn ends by itself.
- Once a unit has moved, its turn must finish before another unit can act.

## 6. Movement

- Each step goes one cell up, down, left or right. No diagonal steps.
- Units cannot walk through any unit. The destination must be empty.
- Half speeds round up: 2.5 walks 3 steps, 3.5 walks 4 steps. Only Nizza rounds down: 5.5 reaches 5 cells.

## 7. Attack

- A unit can attack an enemy, including the Base, when the distance is ≤ its range.
- Nothing blocks an attack: shots pass over every unit and barrier.
- Every hit deals exactly 1 damage. There are no counterattacks, dodges or critical hits.
- A unit at 0 HP is removed from the board.

## 8. Skills

**Adjacent Penalty (Ranger, Ara).** The unit cannot attack while an enemy, including the enemy Base, is in one of the 4 cells next to it. Moving away during that turn does not restore the attack. Walking up to an enemy triggers it too. It is checked again after every turn and ends once no enemy is adjacent.

**Sacrifice (Tanker).** Loses 1 HP to heal 1 HP on an ally in one of the 4 cells next to it. Needs at least 2 HP. The target must be damaged, may be the own Base, and cannot be the Tanker itself.

**Barrier (two Tankers).** When two allied Tankers share a row or column with exactly one empty cell between them, that cell becomes a barrier. Enemies cannot enter or cross it. Allies can. It does not block attacks. It disappears when a Tanker dies or moves away, or when a unit stands in the middle cell.

**Berserk (Trezdin).** When Trezdin is the only living unit of its side (the Base does not count), it heals 1 HP and gains 1 speed for the rest of the match. This happens once.

**Lock (Taki).** A target that survives Taki's attack cannot move for the rest of this round and all of the next one. A locked unit can still attack, Heal, Sacrifice and Suicide. Hitting it again restarts the Lock.

**Dash (Taki).** After attacking, Taki gains 1 speed (3.5 to 4.5, so 5 steps) for the rest of this round and all of the next one. Attacking again while Dash is active does not extend it.

**Wind Walk (Nizza).** Flies over all units and barriers to any empty cell up to 5 away. It cannot land on an enemy barrier cell.

**Suicide (Nizza).** Only available when Nizza has exactly 1 HP. Nizza dies, and every unit in the 8 surrounding cells loses 1 HP, including allies and either Base. It can be used right away without moving. After a move it is only available when an enemy is in one of the 4 cells next to Nizza, because otherwise the turn has already ended.

**Heal (Wizzi).** Heals 1 HP on an ally within distance 5, including itself and the own Base.

No healing can raise a unit above its starting HP.

## 9. Strategy hints

- Rangers beat Tankers by shooting and keeping their distance. Tankers beat Assassins with more HP. Assassins beat Rangers by closing in.
- Standing next to a Ranger or Ara takes away its attack, even without killing it.
- Using a unit lowers your side's speed total, so the order you use units in decides who goes next.
- A Base has only ${UNIT_TYPES.Base.hp} HP and does not fight back: ${UNIT_TYPES.Base.hp} hits win the match.`;
}

// Everything an AI assistant needs to write a bot: task, rules, data format, code
export function botPrompt(lang, snapshot, starter) {
    const rules = rulesText(lang);
    return lang === 'vi' ? `Hãy viết một bot chơi game cờ chiến thuật Strategy Chess. Trong code mẫu ở cuối, viết lại hàm \`pickAction(state)\` để bot chơi mạnh nhất có thể.

Chiến thuật tôi muốn: (ghi ý của bạn vào đây, hoặc xoá dòng này)

Yêu cầu:

- \`pickAction\` phải trả về đúng một phần tử của \`state.legalActions\`. Server đã lọc sẵn mọi nước hợp lệ.
- Giữ nguyên phần kết nối. Được thêm hàm và biến phụ.
- Chạy bằng Node.js 18 trở lên, chỉ dùng thư viện \`socket.io-client\`.
- Mỗi lần gọi phải xong trong 1 giây. Server bỏ lượt sau 15 giây, và xử thua sau 4 lượt hết giờ liên tiếp.
- Bot có thể là Blue hoặc Red, với đội hình bất kỳ.
- Trả về toàn bộ file \`my-bot.mjs\`, không lược bớt.

${rules}

# Dữ liệu của state

Ví dụ đã rút gọn:

\`\`\`json
${snapshot}
\`\`\`

- \`seat\` trong code mẫu là phe của bot: \`"blue"\` hoặc \`"red"\`.
- \`round\` đếm từ 0, nên round cuối là 19.
- Quân đã chết vẫn nằm trong \`units\`, với \`hp\` bằng 0 và \`row\`, \`col\` là \`null\`. Luôn lọc \`hp > 0\`.
- Base nằm trong \`units\` với \`name\` là \`"Base"\`.
- \`ended\` là quân đã đi xong trong round này.
- \`currentTurnUnitId\` khác \`null\` nghĩa là quân đó đã di chuyển và còn hành động được. Khi đó \`pickAction\` được gọi lần nữa cho cùng quân.
- \`effects\` là danh sách hiệu ứng, mỗi phần tử có \`name\`: \`"adjacent penalty"\`, \`"lock"\`, \`"dash"\` hoặc \`"suicide"\`. \`lock\` và \`dash\` có thêm \`duration\`, là số lần hết round còn lại.
- \`speed\` chưa cộng Dash. Tốc độ thật khi có \`dash\` là \`speed\` + 1, tối đa 4.5.
- \`action\` là một trong: \`move\` (có \`row\`, \`col\`), \`attack\`, \`heal\`, \`sacrifice\` (có \`targetId\`), \`suicide\`, \`end_turn\`.

# Code mẫu: my-bot.mjs

\`\`\`js
${starter}
\`\`\`` : `Write a bot for the tactics game Strategy Chess. In the sample code at the end, rewrite \`pickAction(state)\` so the bot plays as strongly as possible.

The strategy I want: (write your idea here, or delete this line)

Requirements:

- \`pickAction\` must return exactly one entry of \`state.legalActions\`. The server has already filtered every legal action.
- Keep the connection code as it is. You may add helper functions and variables.
- It runs on Node.js 18 or newer and uses only the \`socket.io-client\` library.
- Each call must finish within 1 second. The server skips the turn after 15 seconds, and 4 timeouts in a row lose the match.
- The bot can be Blue or Red, with any army.
- Return the whole \`my-bot.mjs\` file, nothing left out.

${rules}

# The state data

A shortened example:

\`\`\`json
${snapshot}
\`\`\`

- \`seat\` in the sample code is the bot's side: \`"blue"\` or \`"red"\`.
- \`round\` counts from 0, so the last round is 19.
- Dead units stay in \`units\` with \`hp\` 0 and \`row\`, \`col\` set to \`null\`. Always filter by \`hp > 0\`.
- The Base is in \`units\` with \`name\` \`"Base"\`.
- \`ended\` marks units that are done for this round.
- When \`currentTurnUnitId\` is not \`null\`, that unit has moved and can still act. \`pickAction\` is then called again for the same unit.
- \`effects\` lists the active effects, each with a \`name\`: \`"adjacent penalty"\`, \`"lock"\`, \`"dash"\` or \`"suicide"\`. \`lock\` and \`dash\` also have a \`duration\`, the number of round ends left.
- \`speed\` does not include Dash. With \`dash\`, the real speed is \`speed\` + 1, at most 4.5.
- \`action\` is one of: \`move\` (with \`row\`, \`col\`), \`attack\`, \`heal\`, \`sacrifice\` (with \`targetId\`), \`suicide\`, \`end_turn\`.

# Sample code: my-bot.mjs

\`\`\`js
${starter}
\`\`\``;
}
