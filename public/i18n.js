const STORAGE_KEY = 'sc_lang';

const STRINGS = {
    vi: {
        'site.title': 'Strategy Chess',
        'nav.rules': 'Luật chơi',
        'nav.replays': 'Xem lại',
        'nav.close': 'Đóng',
        'nav.back': '← Trang chủ',
        'about.footer': 'Legos 2026',
        'about.title': 'Legos',
        'about.body': 'Đây là một sản phẩm của Legos.',
        'about.passion': 'Legos là một lập trình viên với đam mê rất lớn dành cho khoa học máy tính, lập trình và toán học.',
        'about.visit': 'Ghé thăm trang web của anh ấy',
        'about.link': 'quangle.cloud',
        'home.play': 'Chơi',
        'home.playAi': 'Chơi với AI',
        'home.playAiHint': 'Luyện tập 1 người, chọn đội rồi đánh',
        'home.bots': 'Bots',
        'home.botsTitle': 'Viết bot và cho bot thi đấu',
        'home.botsHint': 'Đánh với AI của server hoặc bot của người khác',
        'home.challenge': 'Thách đấu',
        'home.challengeFriends': 'Thách đấu với bạn',
        'home.matchName': 'Tên trận...',
        'home.create': 'Tạo trận',
        'home.join': 'Phòng đang chờ',
        'home.loadingMatches': 'Đang tải trận...',
        'home.refresh': 'Làm mới',
        'home.noMatches': 'Chưa có trận nào đang chờ',
        'home.createdBy': 'Tạo bởi {name}',
        'home.players': 'Người chơi: {cur}/{max}',
        'home.createdAt': 'Tạo lúc: {time}',
        'home.joinBtn': 'Vào trận',
        'home.chat': 'Chat',
        'home.onlineUsers': 'Đang online',
        'home.noUsers': 'Chưa có ai online',
        'home.welcomeChat': 'Chào mừng đến Strategy Chess! Hãy chat...',
        'home.typeMessage': 'Nhập tin nhắn...',
        'home.send': 'Gửi',
        'home.online': 'Online: {n}',
        'home.footer': 'Legos 2026',
        'home.waitConnection': 'Đợi kết nối máy chủ rồi thử lại',
        'home.createError': 'Không tạo được trận. Thử lại.',
        'home.joinError': 'Không vào được trận. Thử lại.',
        'home.loadError': 'Không tải được danh sách trận',
        'home.matchPossessive': 'Trận của {name}',
        'chat.connected': 'Đã kết nối chat',
        'chat.welcome': 'Chào mừng vào phòng chat!',
        'chat.joined': '{name} đã vào chat',
        'chat.left': '{name} đã rời chat',
        'chat.disconnected': 'Mất kết nối chat',
        'chat.error': 'Lỗi: {msg}',
        'chat.loading': 'Đang tải tin nhắn...',

        'ai.start': 'Bắt đầu trận',
        'ai.none': 'Không AI',
        'ai.red': 'Đỏ',
        'ai.blue': 'Xanh',
        'ai.both': 'AI vs AI',
        'ai.hotkeys': 'Trong trận: a auto, d 1 nước',
        'ai.hero': 'Hero',
        'ai.regular': 'Quân thường',
        'ai.noHero': 'Chưa chọn hero',
        'ai.skill': 'Kỹ năng',
        'ai.skill.berserk': 'Berserk: khi còn một mình (không tính Base), +1 HP và +1 tốc độ, một lần.',
        'ai.skill.lock': 'Lock: khóa không cho địch di chuyển 2 round; Taki nhận Dash +1 tốc độ (tối đa 4.5).',
        'ai.skill.adjacent': 'Adjacent Penalty: đầu lượt nếu địch sát 4 hướng thì mất hết đòn đánh lượt đó.',
        'ai.skill.windwalk': 'Wind Walk: đi xuyên quân, Manhattan ≤ tốc độ, ô đích trống.',
        'ai.skill.suicide': 'Suicide: còn 1 HP có thể tự sát; mọi quân/Base trong 8 ô quanh mất 1 HP.',
        'ai.skill.heal': 'Heal: +1 HP đồng đội hoặc Base nhà trong tầm phép 5 (kể cả bản thân).',
        'ai.skill.sacrifice': 'Sacrifice: tự −1 HP để hồi +1 cho đồng đội/Base sát 4 hướng.',
        'ai.skill.barrier': 'Rào chắn: hai Tanker cùng hàng hoặc cột, cách nhau đúng 1 ô trống, chặn địch đi vào ô đó.',
        'battle.barrierBlocked': 'Ô này bị rào chắn của hai Tanker địch chặn, phải đi vòng.',
        'ai.skill.trarex': 'Bắn xa, không dính Adjacent Penalty.',
        'ai.skillName.berserk': 'Berserk',
        'ai.skillName.lock': 'Lock',
        'ai.skillName.adjacent': 'Adj. Penalty',
        'ai.skillName.windwalk': 'Wind Walk',
        'ai.skillName.suicide': 'Suicide',
        'ai.skillName.heal': 'Heal',
        'ai.skillName.sacrifice': 'Sacrifice',
        'ai.skillName.barrier': 'Rào chắn',
        'ai.skillName.trarex': 'Không Adj. Penalty',
        'ai.maxUnits': 'Chỉ được chọn {n} quân thường!',
        'ai.loadingHeroes': 'Đang tải hero...',
        'ai.loadingUnits': 'Đang tải quân...',
        'ai.liveChat': 'Chat',
        'ai.back': 'Quay lại',
        'ai.auto': 'Auto',
        'ai.autoOn': 'Auto BẬT',
        'ai.step': 'Từng nước',
        'ai.end': 'Kết thúc',
        'ai.turn': 'LƯỢT',
        'ai.priority': 'Ưu tiên',
        'ai.round': 'round {n}',
        'ai.acted': 'đã đi',
        'ai.lock': 'LOCK',
        'ai.noAttack': 'Cấm đánh',
        'ai.dash': 'Dash',
        'ai.current': 'QUÂN ĐANG CHỌN',
        'ai.tapDeselect': '(bấm để bỏ chọn)',
        'ai.noUnitCompact': 'Chưa chọn quân — bấm ảnh hoặc ô trên bàn',
        'ai.noUnit': 'Chưa chọn — bấm quân trên bàn hoặc danh sách',
        'ai.deselectTitle': 'Bấm để bỏ chọn quân',
        'ai.stepYou': 'Bước 1/2 — Chọn đội của bạn ({team})',
        'ai.stepAi': 'Bước 2/2 — Chọn đội cho AI ({team})',
        'ai.stepOpp': 'Bước 2/2 — Chọn đội đối thủ ({team})',
        'ai.stepBoth1': 'Bước 1/2 — Chọn đội {team}',
        'ai.stepBoth2': 'Bước 2/2 — Chọn đội {team}',
        'ai.stepHintYou': 'Chọn 1 hero và 5 quân thường.',
        'ai.stepHintAi': 'Đội hình này là của AI — chọn xong rồi bắt đầu trận.',
        'ai.stepHintOpp': 'Chọn đội còn lại rồi bắt đầu trận.',
        'ai.nextAi': 'Tiếp: chọn đội AI',
        'ai.nextOpp': 'Tiếp: chọn đội đối thủ',
        'ai.nextTeam': 'Tiếp theo',
        'ai.pickBack': '← Đội của bạn',

        'end.gameEnd': 'Hết trận',
        'end.blueWins': 'Xanh thắng!',
        'end.redWins': 'Đỏ thắng!',
        'end.draw': 'Hòa!',
        'end.victory': 'THẮNG!',
        'end.defeat': 'THUA!',
        'end.drawCaps': 'HÒA!',

        'lobby.title': 'Strategy Chess — Phòng chờ',
        'lobby.players': 'Người chơi',
        'lobby.selectTeam': 'Chọn đội của bạn',
        'lobby.heroList': 'Danh sách hero',
        'lobby.regularUnits': 'Quân thường (cần 5)',
        'lobby.selectedUnits': 'Quân đã chọn:',
        'lobby.mp': 'Điểm di chuyển:',
        'lobby.mpHint': 'Tổng tốc độ hero và quân đã chọn',
        'lobby.ready': 'Sẵn sàng',
        'lobby.notReady': 'Hủy sẵn sàng',
        'lobby.selectFirst': 'Hãy chọn đội trước',
        'lobby.waitOpponent': 'Đang chờ đối thủ...',
        'lobby.chat': 'Chat phòng chờ',
        'lobby.toggleChat': 'Hiện/ẩn chat',
        'lobby.back': '← Về trang chủ',
        'lobby.starting': 'Đang vào trận...',
        'lobby.allReady': 'Mọi người đã sẵn sàng!',
        'lobby.empty': 'Trống',
        'lobby.status': 'Trạng thái: {status}',
        'lobby.creator': 'Chủ phòng',
        'lobby.you': 'Bạn',
        'lobby.team': 'Đội: {state}',
        'lobby.teamYes': 'Đã chọn',
        'lobby.teamNo': 'Chưa chọn',
        'lobby.readyLabel': 'Sẵn sàng: {state}',
        'lobby.yes': 'Có',
        'lobby.no': 'Không',
        'lobby.needTeam': 'Hãy chọn 1 hero và 5 quân trước',
        'lobby.needOpponent': 'Đang chờ đối thủ vào phòng',
        'lobby.leaveConfirm': 'Bạn chắc muốn rời phòng chờ?',
        'lobby.noMatch': 'Thiếu mã trận',
        'lobby.disconnected': 'Mất kết nối phòng chờ',

        'play.you': 'BẠN',
        'play.opponent': 'ĐỐI THỦ',
        'play.gameInfo': 'Thông tin trận',
        'play.round': 'Round:',
        'play.turn': 'Lượt:',
        'play.time': 'Thời gian:',
        'play.skip': 'Bỏ lượt',
        'play.leave': 'Rời trận',
        'play.selectHint': 'Chọn một quân để xem hành động',
        'play.loading': 'Đang tải trận...',
        'play.gameChat': 'Chat trận',
        'play.gameLog': 'Nhật ký',
        'play.logEmpty': 'Nhật ký sẽ hiện ở đây',
        'play.chatConnected': 'Đã kết nối chat',
        'play.gameOver': 'Hết trận!',
        'play.playAgain': 'Chơi lại',
        'play.backMenu': 'Về trang chủ',
        'play.connLost': 'Mất kết nối',
        'play.connLostBody': 'Mất kết nối máy chủ. Đang thử kết nối lại...',
        'play.noUnit': 'Chưa chọn quân',
        'play.victory': 'Chiến thắng!',
        'play.defeat': 'Thua cuộc',
        'play.draw': 'Hòa!',
        'play.drawBody': 'Trận đấu kết thúc hòa',
        'play.oppAway': 'Đối thủ mất kết nối. Chờ kết nối lại: {n}s',
        'play.oppDisc': 'Đối thủ mất kết nối!',
        'play.youDisc': 'Bạn đã mất kết nối',
        'play.oppLeft': 'Đối thủ đã rời trận!',
        'play.youLeft': 'Bạn đã rời trận',
        'play.oppForfeit': 'Đối thủ bỏ cuộc!',
        'play.youForfeit': 'Bạn đã bỏ cuộc',
        'play.youName': 'Bạn',
        'play.oppName': 'Đối thủ',

        'replay.title': 'Xem lại trận',
        'replay.empty': 'Chưa có trận nào được lưu.',
        'replay.loading': 'Đang tải...',
        'replay.loadError': 'Không tải được danh sách trận.',
        'replay.missing': 'Không mở được trận này.',
        'replay.step': 'Nước {n} / {total}',
        'replay.play': 'Phát',
        'replay.pause': 'Tạm dừng',
        'replay.forward': 'Tiếp',
        'replay.back': 'Lùi',
        'replay.start': 'Đầu',
        'replay.toEnd': 'Cuối',
        'replay.live': 'Đang đấu',
        'replay.draw': 'Hòa',
        'replay.blueWins': 'Xanh thắng',
        'replay.redWins': 'Đỏ thắng',
        'replay.forfeit': '{team} thắng (bỏ cuộc)',
        'replay.pvp': 'PvP',
        'replay.ai': 'AI',
        'replay.bot': 'Bot',
        'replay.watch': 'Xem',
        'replay.list': 'Danh sách',
        'replay.applyError': 'Không phát lại được nước này.',
        'replay.round': 'Round {n}',

        'ai.quickPlay': 'Chơi ngay',
        'ai.quickHint': 'Chỗ chưa chọn sẽ được chọn ngẫu nhiên.',
        'ai.random': 'Ngẫu nhiên',
        'ai.clear': 'Xóa',
        'ai.browseHero': 'Bấm mũi tên hoặc vuốt để xem từng hero. Để trống thì hero được chọn ngẫu nhiên.',
        'ai.prevHero': 'Hero trước',
        'ai.nextHero': 'Hero tiếp',
        'ai.removeUnit': 'Bỏ {unit}',
        'stat.hp': 'máu',
        'stat.speed': 'tốc độ',
        'stat.range': 'tầm đánh',
        'stat.magic': 'tầm phép',
        'dialog.ok': 'OK',
        'dialog.notice': 'Thông báo',
        'home.activeMatch': 'Bạn đang có một trận chưa kết thúc.',
        'ai.difficulty': 'Độ khó',
        'ai.easy': 'Dễ',
        'ai.medium': 'Vừa',
        'ai.hard': 'Khó',
        'ai.thinking': 'AI đang nghĩ…',
        'ai.yourTurn': 'Đến lượt bạn',
        'ai.turnOf': 'Lượt của {team}',
        'ai.paused': 'AI đang tạm dừng',
        'ai.help': 'Hướng dẫn',
        'ai.pickToEnd': 'Hãy chọn quân muốn bỏ lượt trước',
        'turn.higher': '{team} đi: MP cao hơn ({mp} > {other})',
        'turn.tie': '{team} đi: hai bên bằng MP ({mp}), bên giữ ưu tiên đi trước',
        'turn.plain': '{team} đi (MP {mp})',
        'turn.helpTitle': 'MP là gì? Ai được đi tiếp?',
        'turn.helpBody': 'MP (điểm di chuyển) là tổng tốc độ các quân còn sống chưa đi trong round này.\n\nSau mỗi lượt, bên có MP cao hơn được đi tiếp, nên một bên có thể đi nhiều lượt liền. Bằng nhau thì bên giữ ưu tiên đi trước.\n\nMọi quân đã đi thì sang round mới, ưu tiên đổi bên.',
        'tut.step': 'Hướng dẫn {n}/3',
        'tut.1': 'Mục tiêu: phá căn cứ địch hoặc diệt hết quân địch. Khi tới lượt, bấm vào một quân có viền xanh lá.',
        'tut.2': 'Ô xanh lá: đi tới được. Ô đỏ: đánh được. Muốn vừa đi vừa đánh thì đi trước, đánh sau.',
        'tut.3': 'Mỗi lượt chỉ dùng một quân. Bên có MP (tổng tốc độ các quân chưa đi) cao hơn được đi tiếp. Dòng phía trên bàn cờ luôn cho biết vì sao đến lượt bên đó.',
        'tut.skip': 'Bỏ qua',
        'tut.gotIt': 'Đã hiểu',
        'dialog.cancel': 'Hủy',
        'suicide.title': 'Cho {unit} tự sát?',
        'suicide.body': '{unit} sẽ chết. Mọi quân và căn cứ trong 8 ô xung quanh mất 1 HP.\n\nTrúng: {enemies} mục tiêu địch, {allies} mục tiêu phe mình.',
        'suicide.yes': 'Tự sát',
        'end.youWin': 'Bạn thắng!',
        'end.youLose': 'Bạn thua',
        'end.byBase': 'Căn cứ {team} đã bị phá.',
        'end.byWipe': 'Toàn bộ quân {team} đã bị tiêu diệt.',
        'end.byRounds': 'Hết round 20 mà chưa phân thắng bại.',
        'end.rematch': 'Chơi lại',
        'end.changeTeams': 'Đổi đội',
        'end.watchReplay': 'Xem lại trận',
        'play.wonBase': 'Bạn đã phá căn cứ địch!',
        'play.wonWipe': 'Bạn đã tiêu diệt toàn bộ quân địch!',
        'play.lostBase': 'Căn cứ của bạn đã bị phá',
        'play.lostWipe': 'Toàn bộ quân của bạn đã bị tiêu diệt',
        'play.leaveConfirm': 'Rời trận bây giờ sẽ bị xử thua.',
        'play.leaveTitle': 'Rời trận?',
        'play.mp': 'MP: {n}',
        'play.yourTurn': 'LƯỢT CỦA BẠN',
        'play.oppTurn': 'LƯỢT ĐỐI THỦ',
        'play.priority': '★ ƯU TIÊN',
        'play.selectedUnit': 'QUÂN ĐANG CHỌN',
        'play.clickUnit': 'Bấm một quân để chọn',
        'play.selected': 'Đã chọn {unit}. Chọn ô để đi hoặc mục tiêu',
        'play.chooseTarget': 'Chọn mục tiêu, hoặc bấm Bỏ lượt',
        'play.oppTurnHint': 'Đang chờ đối thủ đi',
        'play.actionFailed': 'Không thực hiện được: {msg}',
        'play.notConnected': 'Chưa kết nối tới trận',
        'play.graphicsError': 'Không tải được bàn cờ',
        'log.joined': '{name} đã vào trận',
        'log.left': '{name} đã rời trận',
        'log.move': '{name}: di chuyển {unit}',
        'log.attack': '{name}: {unit} tấn công {target}',
        'log.heal': '{name}: {unit} hồi máu cho {target}',
        'log.sacrifice': '{name}: {unit} hy sinh máu cho {target}',
        'log.suicide': '{name}: {unit} tự sát',
        'log.end_turn': '{name}: bỏ lượt',
        'replay.mine': 'Của tôi',
        'replay.all': 'Tất cả',
        'replay.emptyMine': 'Bạn chưa có trận nào được lưu trên thiết bị này.',
        'replay.abandoned': 'Bỏ dở',
        'replay.youWin': 'Bạn thắng',
        'replay.youLose': 'Bạn thua',
        'replay.you': 'Bạn',
        'replay.guest': 'Khách',
        'replay.moves': '{n} nước',
        'lobby.st.waiting': 'đang chờ',
        'lobby.st.in_lobby': 'trong phòng chờ',
        'lobby.st.in_game': 'đang đấu',
        'lobby.st.finished': 'đã kết thúc',
        'mode.title': 'Bot của bạn đấu với ai?',
        'mode.intro': 'Bot chạy trên máy bạn, server giữ luật. Mỗi chế độ có hướng dẫn riêng.',
        'mode.ai': 'Đấu với bot của server',
        'mode.aiHint': 'Có ba mức Dễ, Vừa, Khó. Chơi một mình được ngay, hợp để thử và luyện bot. Không tính Elo.',
        'mode.aiGo': 'Đấu với server →',
        'mode.versus': 'Đấu với bot của người khác',
        'mode.versusHint': 'Tạo phòng rồi gửi key cho đối thủ, hoặc nhập key họ gửi. Có tính Elo và người khác xem được.',
        'mode.versusGo': 'Đấu với người khác →',
        'mode.back': '← Chọn chế độ',
        'mode.aiIntro': 'Chọn bot, chạy bot, rồi chọn mức AI và bắt đầu.',
        'mode.versusIntro': 'Chọn bot, chạy bot, rồi tạo phòng hoặc vào phòng của đối thủ.',
        'mode.aiStep': 'Bắt đầu trận',
        'mode.versusStep': 'Gặp đối thủ',
        'mode.host': 'Bạn mời đối thủ',
        'mode.hostHint': 'Tạo phòng, nhận key, rồi gửi key cho đối thủ.',
        'mode.guest': 'Đối thủ mời bạn',
        'mode.guestHint': 'Bấm vào phòng của họ và nhập key họ đã gửi.',
        'mode.noRooms': 'Chưa có phòng nào đang chờ',
        'mode.aiGuide': 'Hướng dẫn đấu với bot của server',
        'mode.versusGuide': 'Hướng dẫn đấu với bot của người khác',
        'mode.reference': 'Tài liệu để viết bot',
        'bots.jumpGuide': 'Lần đầu chơi? Đọc hướng dẫn',
        'bots.step1': 'Chọn bot',
        'bots.step2': 'Chạy bot',
        'bots.copy': 'Copy',
        'bots.copied': 'Đã copy',
        'bots.copyFail': 'Không copy được. Hãy chọn và copy thủ công.',
        'bots.copyToken': 'Copy token',
        'bots.copyCmd': 'Copy lệnh',
        'bots.nameLabel': 'Tên bot',
        'bots.namePlaceholder': 'VD: Rồng Lửa',
        'bots.create': 'Tạo bot',
        'bots.badName': 'Tên dài 1–40 ký tự, gồm chữ, số, khoảng trắng hoặc . _ -',
        'bots.created': 'Đã tạo {name}. Token được lưu trên trình duyệt này.',
        'bots.haveToken': 'Có bot tạo từ trước khi có tài khoản?',
        'bots.token': 'Token của bot đó',
        'bots.badToken': 'Token không đúng. Kiểm tra lại token.',
        'bots.level': 'Mức AI',
        'bots.easy': 'Dễ',
        'bots.medium': 'Vừa',
        'bots.hard': 'Khó',
        'bots.easyHint': '≤ 1 giây/lượt',
        'bots.mediumHint': '~3 giây/lượt',
        'bots.hardHint': '~10 giây/lượt',
        'bots.side': 'Bên của bot',
        'bots.start': 'Bắt đầu trận',
        'bots.starting': 'Đang tạo trận...',
        'bots.startError': 'Không tạo được trận. Thử lại.',
        'bots.runHint': 'Dán lệnh này vào terminal trong thư mục my-bot. Chỉ cần chạy một lần, bot sẽ ở lại chờ trận cho tới khi bạn bấm Ctrl+C.',
        'bots.runSetup': 'Chưa có thư mục này?',
        'bots.watch': 'Xem trận',
        'home.activeMatchBody': 'Quay lại trận đó để chơi tiếp, hoặc rời trận rồi mới tạo trận khác.',
        'home.activeMatchGo': 'Quay lại trận',
        'bots.loginNote': 'Đăng nhập để bot thuộc về bạn. Mỗi người có tối đa 3 bot.',
        'bots.nameNote': 'Hãy chọn tên hiển thị trước khi tạo bot.',
        'bots.edit': 'Sửa bot',
        'bots.add': '+ Thêm bot',
        'bots.save': 'Lưu',
        'bots.saved': 'Đã lưu. Đội hình mới dùng từ trận sau.',
        'bots.units': '5 quân',
        'bots.less': 'Bớt {unit}',
        'bots.more': 'Thêm {unit}',
        'bots.delete': 'Xoá bot',
        'bots.deleteTitle': 'Xoá {name}?',
        'bots.deleteBody': 'Bot và token của nó sẽ mất hẳn, không khôi phục được.',
        'bots.deleted': 'Đã xoá bot.',
        'bots.claim': 'Nhận bot',
        'bots.claimed': '{name} giờ là bot của bạn.',
        'bots.owned': 'Bot này đã thuộc về tài khoản khác.',
        'bots.tooMany': 'Mỗi người có tối đa 3 bot. Hãy xoá bớt một bot.',
        'bots.badRoster': 'Hãy chọn đúng 5 quân.',
        'bots.failed': 'Không thực hiện được. Thử lại.',
        'bots.newToken': 'Lấy token mới',
        'bots.newTokenTitle': 'Lấy token mới cho {name}?',
        'bots.newTokenBody': 'Token cũ sẽ ngừng hoạt động ngay. Bot đang chạy bằng token cũ phải chạy lại.',
        'bots.newTokenDone': 'Đã có token mới. Lệnh chạy bot đã được cập nhật.',
        'bots.needBot': 'Hãy chọn bot ở bước 1 trước.',
        'account.login': 'Đăng nhập',
        'account.title': 'Đăng nhập',
        'account.why': 'Đăng nhập để giữ tên của bạn và tạo bot. Trang chỉ đọc mã tài khoản, không lấy email.',
        'account.google': 'Tiếp tục với Google',
        'account.github': 'Tiếp tục với GitHub',
        'account.inApp': 'Bạn đang mở trang trong một ứng dụng. Google có thể chặn đăng nhập ở đây: hãy mở trang bằng Chrome hoặc Safari.',
        'account.none': 'Đăng nhập chưa được bật trên máy chủ này.',
        'account.menu': 'Tài khoản',
        'account.linked': 'Đã liên kết',
        'account.link': 'Liên kết',
        'account.linkNote': 'Liên kết cả hai để đăng nhập bằng bên nào cũng vào cùng tài khoản.',
        'account.logout': 'Đăng xuất',
        'account.nameTitle': 'Chọn tên hiển thị',
        'account.name': 'Tên hiển thị',
        'account.nameHint': '3–20 ký tự: chữ, số, dấu cách, _ hoặc -',
        'account.saveName': 'Lưu tên',
        'account.badName': 'Tên cần 3–20 ký tự: chữ, số, dấu cách, _ hoặc -',
        'account.nameTaken': 'Tên này đã có người dùng. Chọn tên khác.',
        'login.ok': 'Đã đăng nhập',
        'login.linked': 'Đã liên kết tài khoản',
        'login.cancelled': 'Bạn đã huỷ đăng nhập',
        'login.expired': 'Lần đăng nhập này đã hết hạn. Thử lại.',
        'login.failed': 'Không đăng nhập được. Thử lại.',
        'login.unavailable': 'Đăng nhập chưa được bật trên máy chủ này.',
        'login.linked_elsewhere': 'Tài khoản đó đã thuộc về một người chơi khác.',
        'login.provider_linked': 'Bạn đã liên kết một tài khoản khác của bên này.',
        'profile.mine': 'Hồ sơ của tôi',
        'profile.history': 'Lịch sử trận',
        'profile.more': 'Xem thêm',
        'profile.joined': 'Tham gia {date}',
        'profile.botOf': 'Bot của {name}',
        'profile.botNoOwner': 'Bot chưa có chủ',
        'profile.loginFirst': 'Đăng nhập để có hồ sơ và lưu lại các trận của bạn.',
        'profile.notFound': 'Không tìm thấy hồ sơ này.',
        'profile.empty': 'Chưa có trận nào.',
        'profile.emptyUser': 'Chưa có trận nào. Hồ sơ lưu các trận đấu với người chơi khác.',
        'profile.vsPlayers': 'Với người chơi',
        'profile.vsHouse': 'AI của server – {level}',
        'profile.score': '{w} thắng · {l} thua · {d} hòa',
        'profile.rate': 'thắng {n}%',
        'profile.win': 'Thắng',
        'profile.loss': 'Thua',
        'profile.draw': 'Hòa',
        'profile.guest': 'khách',
        'profile.rounds': '{n} round',
        'profile.end.base': 'phá căn cứ',
        'profile.end.wipe': 'diệt hết quân',
        'profile.end.draw': 'hết 20 round',
        'profile.end.left': 'rời trận',
        'profile.end.disconnected': 'mất kết nối',
        'profile.end.timeout': 'bot không trả lời',
        'nav.rank': 'Xếp hạng',
        'rank.title': 'Bảng xếp hạng',
        'rank.players': 'Người chơi',
        'rank.name': 'Tên',
        'rank.rated': 'Số trận',
        'rank.note.players': 'Elo tính từ các trận PvP giữa hai người đã đăng nhập.',
        'rank.note.bots': 'Elo tính từ các trận giữa hai bot khác chủ.',
        'rank.empty': 'Chưa có ai trên bảng này.',
        'rank.error': 'Không tải được bảng xếp hạng.',
        'profile.elo': '{elo} Elo · {n} trận tính điểm',
        'profile.unrated': 'Chưa có trận tính Elo',
        'profile.vsBots': 'Với bot khác',
        'home.createRoom': 'Tạo phòng bot',
        'home.botRoom': 'Phòng bot: {bot}',
        'home.yourRoom': 'Phòng của bạn',
        'home.backToRoom': 'Quay lại phòng',
        'home.live': 'Trận bot đang đánh',
        'home.noLive': 'Chưa có trận bot nào đang đánh',
        'home.liveRound': 'Round {n}',
        'home.watch': 'Xem',
        'watch.viewers': '👁 {n} người xem',
        'bots.stOffline': '{name} chưa chạy',
        'bots.stOnline': '{name} đã kết nối, sẵn sàng đấu',
        'bots.stPlaying': '{name} đang trong trận',
        'bots.offline': 'Bot của bạn chưa chạy. Chạy lệnh ở bước 2 trước.',
        'bots.busy': 'Bot của bạn đang trong trận khác.',
        'room.title': 'Phòng đấu bot',
        'room.create': 'Tạo phòng',
        'room.join': 'Vào phòng',
        'room.lobby': 'Xem các phòng đang chờ',
        'room.createHint': 'Phòng sẽ hiện ở trang chủ. Chỉ người có key mới vào đánh được, còn ai cũng xem được trận.',
        'room.joinHint': 'Nhập key mà {name} đã gửi cho bạn và chọn bot thi đấu.',
        'room.login': 'Đăng nhập để cho bot vào phòng.',
        'room.needBot': 'Bạn chưa có bot. Tạo một bot trước.',
        'room.noBot': 'Hãy chọn một bot của bạn.',
        'room.keyLabel': 'Key của phòng',
        'room.pickBot': 'Bot sẽ thi đấu',
        'room.keyHint': 'Gửi key này cho đối thủ:',
        'room.copyKey': 'Copy key',
        'room.copyInvite': 'Copy link và key',
        'room.invite': 'Mời bạn đấu bot trong Strategy Chess: {url}\nKey: {key}',
        'room.emptySeat': 'Đang chờ đối thủ',
        'room.state.offline': 'Bot chưa chạy',
        'room.state.online': 'Đã kết nối',
        'room.state.busy': 'Đang trong trận khác',
        'room.waitGuest': 'Đang chờ đối thủ nhập key',
        'room.waitBots': 'Trận bắt đầu khi cả hai bot đã chạy',
        'room.waitBusy': 'Đang chờ bot đánh xong trận khác',
        'room.starting': 'Đủ hai bot, đang bắt đầu...',
        'room.runBot': 'Bot của bạn chưa chạy. Dán lệnh này vào terminal trong thư mục my-bot:',
        'room.ownBot': 'Thử với một bot khác của bạn (không tính Elo)',
        'room.close': 'Đóng phòng',
        'room.leave': 'Rời phòng',
        'room.full': 'Phòng này đã đủ người.',
        'room.closed': 'Phòng này đã đóng.',
        'room.wrongKey': 'Key không đúng. Còn {n} lần thử.',
        'room.keyLocked': 'Bạn đã nhập sai quá nhiều lần cho phòng này.',
        'room.sameBot': 'Bot này đã ở trong phòng. Chọn bot khác.',
        'watch.cancelled': 'Trận bị huỷ vì một bot không vào trận.',
        'watch.title': 'Trận bot',
        'watch.loading': 'Đang tải trận...',
        'watch.missing': 'Link thiếu matchId.',
        'watch.waiting': 'Đang chờ bot vào trận',
        'watch.live': 'Round {round} · Lượt {name}',
        'watch.ended': 'Trận đã kết thúc',
        'watch.wins': '{name} thắng!',
        'watch.draw': 'Hoà!',
        'watch.error': 'Không xem được trận này.',
        'watch.lost': 'Mất kết nối. Đang nối lại...',
        'watch.speed': 'Tốc độ xem',
        'watch.replay': 'Xem lại từ đầu',
        'watch.turn': 'ĐANG ĐI',
        'watch.unit': 'QUÂN ĐANG ĐI',
        'watch.noUnit': 'Chưa chọn quân',
    },
    en: {
        'site.title': 'Strategy Chess',
        'nav.rules': 'Rules',
        'nav.replays': 'Replays',
        'nav.close': 'Close',
        'nav.back': '← Home',
        'about.footer': 'Legos 2026',
        'about.title': 'Legos',
        'about.body': 'This is a product of Legos.',
        'about.passion': 'Legos is a programmer with a deep passion for computer science, programming, and mathematics.',
        'about.visit': 'Visit his website',
        'about.link': 'quangle.cloud',
        'home.play': 'Play',
        'home.playAi': 'Play with AI',
        'home.playAiHint': 'Solo practice: pick teams, then fight',
        'home.bots': 'Bots',
        'home.botsTitle': 'Write a bot and let it play',
        'home.botsHint': 'Against the server AI or other people’s bots',
        'home.challenge': 'Challenge',
        'home.challengeFriends': 'Challenge With Friends',
        'home.matchName': 'Match name...',
        'home.create': 'Create',
        'home.join': 'Waiting rooms',
        'home.loadingMatches': 'Loading matches...',
        'home.refresh': 'Refresh',
        'home.noMatches': 'No waiting matches available',
        'home.createdBy': 'Created by {name}',
        'home.players': 'Players: {cur}/{max}',
        'home.createdAt': 'Created: {time}',
        'home.joinBtn': 'Join',
        'home.chat': 'Chat',
        'home.onlineUsers': 'Online Users',
        'home.noUsers': 'No users online',
        'home.welcomeChat': 'Welcome to Strategy Chess! Start chatting...',
        'home.typeMessage': 'Type your message...',
        'home.send': 'Send',
        'home.online': 'Online: {n}',
        'home.footer': 'Legos 2026',
        'home.waitConnection': 'Please wait for connection to establish',
        'home.createError': 'Failed to create match. Please try again.',
        'home.joinError': 'Failed to join match. Please try again.',
        'home.loadError': 'Failed to load matches',
        'home.matchPossessive': "{name}'s Match",
        'chat.connected': 'Connected to chat server',
        'chat.welcome': 'Welcome to the chat!',
        'chat.joined': '{name} joined the chat',
        'chat.left': '{name} left the chat',
        'chat.disconnected': 'Disconnected from chat server',
        'chat.error': 'Error: {msg}',
        'chat.loading': 'Loading messages...',

        'ai.start': 'Start Battle',
        'ai.none': 'No AI',
        'ai.red': 'Red',
        'ai.blue': 'Blue',
        'ai.both': 'AI vs AI',
        'ai.hotkeys': 'In battle: a auto, d one move',
        'ai.hero': 'Hero',
        'ai.regular': 'Regular units',
        'ai.noHero': 'No hero selected',
        'ai.skill': 'Skill',
        'ai.skill.berserk': 'Berserk: when last living unit (Base ignored), +1 HP and +1 speed, once.',
        'ai.skill.lock': 'Lock: target cannot move for 2 rounds; Taki gains Dash +1 speed (capped at 4.5).',
        'ai.skill.adjacent': 'Adjacent Penalty: at turn start, an orthogonally adjacent enemy (including Base) removes all attacks that turn.',
        'ai.skill.windwalk': 'Wind Walk: walk through units, Manhattan ≤ speed, empty destination.',
        'ai.skill.suicide': 'Suicide: at 1 HP, Nizza dies and every unit/Base in the 8 nearby squares loses 1 HP.',
        'ai.skill.heal': 'Heal: +1 HP to an ally or your Base within magic range 5 (including self).',
        'ai.skill.sacrifice': 'Sacrifice: lose 1 HP to heal +1 an orthogonally adjacent ally/Base.',
        'ai.skill.barrier': 'Barrier: two Tankers in the same row or column with exactly 1 empty square between them close that square to enemies.',
        'battle.barrierBlocked': 'Two enemy Tankers block this square with a barrier. Go around it.',
        'ai.skill.trarex': 'Ranged; does not take Adjacent Penalty.',
        'ai.skillName.berserk': 'Berserk',
        'ai.skillName.lock': 'Lock',
        'ai.skillName.adjacent': 'Adj. Penalty',
        'ai.skillName.windwalk': 'Wind Walk',
        'ai.skillName.suicide': 'Suicide',
        'ai.skillName.heal': 'Heal',
        'ai.skillName.sacrifice': 'Sacrifice',
        'ai.skillName.barrier': 'Barrier',
        'ai.skillName.trarex': 'No Adj. Penalty',
        'ai.maxUnits': 'You can only select {n} regular units!',
        'ai.loadingHeroes': 'Loading heroes...',
        'ai.loadingUnits': 'Loading units...',
        'ai.liveChat': 'Live Chat',
        'ai.back': 'Back',
        'ai.auto': 'Auto',
        'ai.autoOn': 'Auto ON',
        'ai.step': 'Step',
        'ai.end': 'End',
        'ai.turn': 'TURN',
        'ai.priority': 'Priority',
        'ai.round': 'round {n}',
        'ai.acted': 'acted',
        'ai.lock': 'LOCK',
        'ai.noAttack': 'No attack',
        'ai.dash': 'Dash',
        'ai.current': 'CURRENT UNIT',
        'ai.tapDeselect': '(tap to deselect)',
        'ai.noUnitCompact': 'No unit — tap a portrait or a board square',
        'ai.noUnit': 'None selected — tap the board or the list',
        'ai.deselectTitle': 'Tap to deselect',
        'ai.stepYou': 'Step 1/2 — Pick your team ({team})',
        'ai.stepAi': 'Step 2/2 — Pick the AI team ({team})',
        'ai.stepOpp': 'Step 2/2 — Pick the other team ({team})',
        'ai.stepBoth1': 'Step 1/2 — Pick {team}',
        'ai.stepBoth2': 'Step 2/2 — Pick {team}',
        'ai.stepHintYou': 'Choose 1 hero and 5 regular units.',
        'ai.stepHintAi': 'This army is for the AI. Then start the battle.',
        'ai.stepHintOpp': 'Pick the remaining army, then start.',
        'ai.nextAi': 'Next: pick AI team',
        'ai.nextOpp': 'Next: pick other team',
        'ai.nextTeam': 'Next',
        'ai.pickBack': '← Your team',

        'end.gameEnd': 'Game End',
        'end.blueWins': 'Blue wins!',
        'end.redWins': 'Red wins!',
        'end.draw': 'Draw!',
        'end.victory': 'VICTORY!',
        'end.defeat': 'DEFEAT!',
        'end.drawCaps': 'DRAW!',

        'lobby.title': 'Strategy Chess — Lobby',
        'lobby.players': 'Players Status',
        'lobby.selectTeam': 'Select Your Team',
        'lobby.heroList': 'Hero List',
        'lobby.regularUnits': 'Regular Units (5 required)',
        'lobby.selectedUnits': 'Selected Units:',
        'lobby.mp': 'Movement Point:',
        'lobby.mpHint': 'Total speed of selected hero and units',
        'lobby.ready': 'Ready',
        'lobby.notReady': 'Not Ready',
        'lobby.selectFirst': 'Select Team First',
        'lobby.waitOpponent': 'Waiting for Opponent...',
        'lobby.chat': 'Lobby Chat',
        'lobby.toggleChat': 'Toggle Chat',
        'lobby.back': '← Back to Main Menu',
        'lobby.starting': 'Starting Game...',
        'lobby.allReady': 'All players are ready!',
        'lobby.empty': 'Empty',
        'lobby.status': 'Status: {status}',
        'lobby.creator': 'Creator',
        'lobby.you': 'You',
        'lobby.team': 'Team: {state}',
        'lobby.teamYes': 'Selected',
        'lobby.teamNo': 'Not Selected',
        'lobby.readyLabel': 'Ready: {state}',
        'lobby.yes': 'Yes',
        'lobby.no': 'No',
        'lobby.needTeam': 'Please select a hero and 5 units first',
        'lobby.needOpponent': 'Waiting for opponent to join the lobby',
        'lobby.leaveConfirm': 'Are you sure you want to leave the lobby?',
        'lobby.noMatch': 'No match ID provided',
        'lobby.disconnected': 'Disconnected from lobby server',

        'play.you': 'YOU',
        'play.opponent': 'OPPONENT',
        'play.gameInfo': 'Game Info',
        'play.round': 'Round:',
        'play.turn': 'Turn:',
        'play.time': 'Time:',
        'play.skip': 'Skip Turn',
        'play.leave': 'Leave',
        'play.selectHint': 'Select a unit to see available actions',
        'play.loading': 'Loading Game...',
        'play.gameChat': 'Game Chat',
        'play.gameLog': 'Game Log',
        'play.logEmpty': 'Game log will appear here',
        'play.chatConnected': 'Chat connected',
        'play.gameOver': 'Game Over!',
        'play.playAgain': 'Play Again',
        'play.backMenu': 'Back to Main Menu',
        'play.connLost': 'Connection Lost',
        'play.connLostBody': 'Connection to the game server was lost. Attempting to reconnect...',
        'play.noUnit': 'No unit selected',
        'play.victory': 'Victory!',
        'play.defeat': 'Defeat',
        'play.draw': 'Draw!',
        'play.drawBody': 'The game ended in a draw',
        'play.oppAway': 'Opponent disconnected. Waiting for them to return: {n}s',
        'play.oppDisc': 'Your opponent disconnected!',
        'play.youDisc': 'You disconnected from the game',
        'play.oppLeft': 'Your opponent left the game!',
        'play.youLeft': 'You left the game',
        'play.oppForfeit': 'Your opponent forfeited!',
        'play.youForfeit': 'You forfeited',
        'play.youName': 'You',
        'play.oppName': 'Your opponent',

        'replay.title': 'Watch replays',
        'replay.empty': 'No saved matches yet.',
        'replay.loading': 'Loading...',
        'replay.loadError': 'Could not load replays.',
        'replay.missing': 'Could not open this match.',
        'replay.step': 'Move {n} / {total}',
        'replay.play': 'Play',
        'replay.pause': 'Pause',
        'replay.forward': 'Forward',
        'replay.back': 'Back',
        'replay.start': 'Start',
        'replay.toEnd': 'End',
        'replay.live': 'In progress',
        'replay.draw': 'Draw',
        'replay.blueWins': 'Blue wins',
        'replay.redWins': 'Red wins',
        'replay.forfeit': '{team} wins (forfeit)',
        'replay.pvp': 'PvP',
        'replay.ai': 'AI',
        'replay.bot': 'Bot',
        'replay.watch': 'Watch',
        'replay.list': 'Match list',
        'replay.applyError': 'Could not replay this move.',
        'replay.round': 'Round {n}',

        'ai.quickPlay': 'Play now',
        'ai.quickHint': 'Anything you leave empty is picked at random.',
        'ai.random': 'Random',
        'ai.clear': 'Clear',
        'ai.browseHero': 'Use the arrows or swipe to see each hero. Leave it empty for a random one.',
        'ai.prevHero': 'Previous hero',
        'ai.nextHero': 'Next hero',
        'ai.removeUnit': 'Remove {unit}',
        'stat.hp': 'HP',
        'stat.speed': 'speed',
        'stat.range': 'range',
        'stat.magic': 'magic range',
        'dialog.ok': 'OK',
        'dialog.notice': 'Notice',
        'home.activeMatch': 'You already have an unfinished match.',
        'ai.difficulty': 'Difficulty',
        'ai.easy': 'Easy',
        'ai.medium': 'Medium',
        'ai.hard': 'Hard',
        'ai.thinking': 'AI is thinking…',
        'ai.yourTurn': 'Your turn',
        'ai.turnOf': '{team}\'s turn',
        'ai.paused': 'AI is paused',
        'ai.help': 'How to play',
        'ai.pickToEnd': 'Select the unit that should skip first',
        'turn.higher': '{team} moves: higher MP ({mp} > {other})',
        'turn.tie': '{team} moves: MP is tied ({mp}), so the priority side goes',
        'turn.plain': '{team} moves (MP {mp})',
        'turn.helpTitle': 'What is MP? Who moves next?',
        'turn.helpBody': 'MP (movement points) is the total speed of your living units that have not acted this round.\n\nAfter each turn, the side with more MP moves next, so one side can move several times in a row. On a tie, the side with priority moves.\n\nOnce every unit has acted, a new round starts and priority switches sides.',
        'tut.step': 'How to play {n}/3',
        'tut.1': 'Goal: destroy the enemy base or defeat every enemy unit. On your turn, tap a unit with a green outline.',
        'tut.2': 'Green squares: you can move there. Red squares: you can attack. To do both, move first, then attack.',
        'tut.3': 'Each turn uses one unit. The side with more MP (total speed of units that have not acted) moves next. The line above the board always says why it is that side’s turn.',
        'tut.skip': 'Skip',
        'tut.gotIt': 'Got it',
        'dialog.cancel': 'Cancel',
        'suicide.title': 'Blow up {unit}?',
        'suicide.body': '{unit} dies. Every unit and base in the 8 surrounding squares loses 1 HP.\n\nHits: {enemies} enemy, {allies} friendly.',
        'suicide.yes': 'Blow up',
        'end.youWin': 'You win!',
        'end.youLose': 'You lose',
        'end.byBase': 'The {team} base was destroyed.',
        'end.byWipe': 'Every {team} unit was defeated.',
        'end.byRounds': 'Round 20 ended with no winner.',
        'end.rematch': 'Play again',
        'end.changeTeams': 'Change teams',
        'end.watchReplay': 'Watch replay',
        'play.wonBase': 'You destroyed the enemy base!',
        'play.wonWipe': 'You wiped out the enemy army!',
        'play.lostBase': 'Your base was destroyed',
        'play.lostWipe': 'Your whole army was defeated',
        'play.leaveConfirm': 'Leaving now counts as a loss.',
        'play.leaveTitle': 'Leave the match?',
        'play.mp': 'MP: {n}',
        'play.yourTurn': 'YOUR TURN',
        'play.oppTurn': 'OPPONENT TURN',
        'play.priority': '★ PRIORITY',
        'play.selectedUnit': 'SELECTED UNIT',
        'play.clickUnit': 'Tap a unit to select it',
        'play.selected': '{unit} selected. Pick a square or a target',
        'play.chooseTarget': 'Pick a target, or press Skip Turn',
        'play.oppTurnHint': 'Waiting for the opponent\'s move',
        'play.actionFailed': 'Action failed: {msg}',
        'play.notConnected': 'Not connected to the match',
        'play.graphicsError': 'Could not load the board',
        'log.joined': '{name} joined the match',
        'log.left': '{name} left the match',
        'log.move': '{name}: {unit} moved',
        'log.attack': '{name}: {unit} attacked {target}',
        'log.heal': '{name}: {unit} healed {target}',
        'log.sacrifice': '{name}: {unit} sacrificed HP for {target}',
        'log.suicide': '{name}: {unit} blew itself up',
        'log.end_turn': '{name}: skipped the turn',
        'replay.mine': 'Mine',
        'replay.all': 'All',
        'replay.emptyMine': 'You have no saved matches on this device yet.',
        'replay.abandoned': 'Abandoned',
        'replay.youWin': 'You won',
        'replay.youLose': 'You lost',
        'replay.you': 'You',
        'replay.guest': 'Guest',
        'replay.moves': '{n} moves',
        'lobby.st.waiting': 'waiting',
        'lobby.st.in_lobby': 'in lobby',
        'lobby.st.in_game': 'in game',
        'lobby.st.finished': 'finished',
        'mode.title': 'Who will your bot play?',
        'mode.intro': 'The bot runs on your machine and the server keeps the rules. Each mode has its own guide.',
        'mode.ai': 'Play the server’s bot',
        'mode.aiHint': 'Three levels: Easy, Medium, Hard. Play alone right away, good for testing and training your bot. Not rated.',
        'mode.aiGo': 'Play the server →',
        'mode.versus': 'Play someone else’s bot',
        'mode.versusHint': 'Create a room and send its key to your opponent, or enter the key they sent. Rated, and others can watch.',
        'mode.versusGo': 'Play someone else →',
        'mode.back': '← Choose a mode',
        'mode.aiIntro': 'Choose a bot, run it, then pick the AI level and start.',
        'mode.versusIntro': 'Choose a bot, run it, then create a room or enter your opponent’s.',
        'mode.aiStep': 'Start the match',
        'mode.versusStep': 'Meet your opponent',
        'mode.host': 'You invite someone',
        'mode.hostHint': 'Create a room, get a key, and send the key to your opponent.',
        'mode.guest': 'Someone invited you',
        'mode.guestHint': 'Open their room and enter the key they sent.',
        'mode.noRooms': 'No rooms are waiting',
        'mode.aiGuide': 'How to play the server’s bot',
        'mode.versusGuide': 'How to play someone else’s bot',
        'mode.reference': 'Reference for writing a bot',
        'bots.jumpGuide': 'First time here? Read the guide',
        'bots.step1': 'Choose a bot',
        'bots.step2': 'Run the bot',
        'bots.copy': 'Copy',
        'bots.copied': 'Copied',
        'bots.copyFail': 'Could not copy. Select the text and copy it yourself.',
        'bots.copyToken': 'Copy token',
        'bots.copyCmd': 'Copy command',
        'bots.nameLabel': 'Bot name',
        'bots.namePlaceholder': 'e.g. Fire Dragon',
        'bots.create': 'Create bot',
        'bots.badName': 'Use 1–40 letters, numbers, spaces, or . _ -',
        'bots.created': 'Created {name}. Its token is stored in this browser.',
        'bots.haveToken': 'Have a bot from before accounts?',
        'bots.token': 'That bot\'s token',
        'bots.badToken': 'That token is not valid. Check it again.',
        'bots.level': 'AI level',
        'bots.easy': 'Easy',
        'bots.medium': 'Medium',
        'bots.hard': 'Hard',
        'bots.easyHint': '≤ 1 s per turn',
        'bots.mediumHint': '~3 s per turn',
        'bots.hardHint': '~10 s per turn',
        'bots.side': 'Bot side',
        'bots.start': 'Start match',
        'bots.starting': 'Creating match...',
        'bots.startError': 'Could not create the match. Try again.',
        'bots.runHint': 'Paste this into a terminal in your my-bot folder. Run it once: the bot stays and waits for matches until you press Ctrl+C.',
        'bots.runSetup': 'No such folder yet?',
        'bots.watch': 'Watch match',
        'home.activeMatchBody': 'Go back to finish it, or leave it before starting another one.',
        'home.activeMatchGo': 'Back to the match',
        'bots.loginNote': 'Log in so the bot belongs to you. Each person can have up to 3 bots.',
        'bots.nameNote': 'Choose a display name before you create a bot.',
        'bots.edit': 'Edit bot',
        'bots.add': '+ Add a bot',
        'bots.save': 'Save',
        'bots.saved': 'Saved. The new army is used from the next match.',
        'bots.units': '5 units',
        'bots.less': 'Remove one {unit}',
        'bots.more': 'Add one {unit}',
        'bots.delete': 'Delete bot',
        'bots.deleteTitle': 'Delete {name}?',
        'bots.deleteBody': 'The bot and its token are gone for good. This cannot be undone.',
        'bots.deleted': 'Bot deleted.',
        'bots.claim': 'Claim bot',
        'bots.claimed': '{name} is now your bot.',
        'bots.owned': 'This bot already belongs to another account.',
        'bots.tooMany': 'You can have at most 3 bots. Delete one first.',
        'bots.badRoster': 'Pick exactly 5 units.',
        'bots.failed': 'That did not work. Try again.',
        'bots.newToken': 'Get a new token',
        'bots.newTokenTitle': 'Get a new token for {name}?',
        'bots.newTokenBody': 'The old token stops working at once. A bot running with it must be restarted.',
        'bots.newTokenDone': 'New token ready. The run command is updated.',
        'bots.needBot': 'Choose a bot in step 1 first.',
        'account.login': 'Log in',
        'account.title': 'Log in',
        'account.why': 'Log in to keep your name and create bots. We only read your account id, never your email.',
        'account.google': 'Continue with Google',
        'account.github': 'Continue with GitHub',
        'account.inApp': 'You opened this page inside another app. Google may block login here: open the page in Chrome or Safari.',
        'account.none': 'Login is not enabled on this server.',
        'account.menu': 'Account',
        'account.linked': 'Linked',
        'account.link': 'Link',
        'account.linkNote': 'Link both to reach the same account from either one.',
        'account.logout': 'Log out',
        'account.nameTitle': 'Choose a display name',
        'account.name': 'Display name',
        'account.nameHint': '3–20 characters: letters, numbers, spaces, _ or -',
        'account.saveName': 'Save name',
        'account.badName': 'Use 3–20 letters, numbers, spaces, _ or -',
        'account.nameTaken': 'That name is taken. Choose another one.',
        'login.ok': 'Logged in',
        'login.linked': 'Account linked',
        'login.cancelled': 'Login cancelled',
        'login.expired': 'That login has expired. Try again.',
        'login.failed': 'Could not log in. Try again.',
        'login.unavailable': 'Login is not enabled on this server.',
        'login.linked_elsewhere': 'That account already belongs to another player.',
        'login.provider_linked': 'You already linked another account from this provider.',
        'profile.mine': 'My profile',
        'profile.history': 'Match history',
        'profile.more': 'Show more',
        'profile.joined': 'Joined {date}',
        'profile.botOf': 'Bot by {name}',
        'profile.botNoOwner': 'Bot with no owner',
        'profile.loginFirst': 'Log in to get a profile and keep your matches.',
        'profile.notFound': 'This profile does not exist.',
        'profile.empty': 'No matches yet.',
        'profile.emptyUser': 'No matches yet. Profiles keep matches against other players.',
        'profile.vsPlayers': 'Against players',
        'profile.vsHouse': 'House AI – {level}',
        'profile.score': '{w} won · {l} lost · {d} drawn',
        'profile.rate': '{n}% won',
        'profile.win': 'Won',
        'profile.loss': 'Lost',
        'profile.draw': 'Draw',
        'profile.guest': 'guest',
        'profile.rounds': '{n} rounds',
        'profile.end.base': 'base destroyed',
        'profile.end.wipe': 'army defeated',
        'profile.end.draw': 'round limit',
        'profile.end.left': 'player left',
        'profile.end.disconnected': 'disconnected',
        'profile.end.timeout': 'bot stopped answering',
        'nav.rank': 'Ranking',
        'rank.title': 'Leaderboard',
        'rank.players': 'Players',
        'rank.name': 'Name',
        'rank.rated': 'Matches',
        'rank.note.players': 'Elo counts PvP matches between two logged-in players.',
        'rank.note.bots': 'Elo counts matches between two bots with different owners.',
        'rank.empty': 'Nobody is on this board yet.',
        'rank.error': 'Could not load the leaderboard.',
        'profile.elo': '{elo} Elo · {n} rated matches',
        'profile.unrated': 'No rated matches yet',
        'profile.vsBots': 'Against other bots',
        'home.createRoom': 'Create a bot room',
        'home.botRoom': 'Bot room: {bot}',
        'home.yourRoom': 'Your room',
        'home.backToRoom': 'Back to room',
        'home.live': 'Bot matches being played',
        'home.noLive': 'No bot match is being played',
        'home.liveRound': 'Round {n}',
        'home.watch': 'Watch',
        'watch.viewers': '👁 {n} watching',
        'bots.stOffline': '{name} is not running',
        'bots.stOnline': '{name} is connected and ready',
        'bots.stPlaying': '{name} is in a match',
        'bots.offline': 'Your bot is not running. Run the command in step 2 first.',
        'bots.busy': 'Your bot is in another match.',
        'room.title': 'Bot room',
        'room.create': 'Create a room',
        'room.join': 'Enter room',
        'room.lobby': 'See waiting rooms',
        'room.createHint': 'The room appears on the home page. Only someone with the key can play; anyone can watch the match.',
        'room.joinHint': 'Enter the key {name} sent you and choose the bot that plays.',
        'room.login': 'Log in to enter a bot.',
        'room.needBot': 'You have no bot yet. Create one first.',
        'room.noBot': 'Choose one of your bots.',
        'room.keyLabel': 'Room key',
        'room.pickBot': 'Bot that plays',
        'room.keyHint': 'Send this key to your opponent:',
        'room.copyKey': 'Copy key',
        'room.copyInvite': 'Copy link and key',
        'room.invite': 'Play my bot in Strategy Chess: {url}\nKey: {key}',
        'room.emptySeat': 'Waiting for an opponent',
        'room.state.offline': 'Bot not running',
        'room.state.online': 'Connected',
        'room.state.busy': 'In another match',
        'room.waitGuest': 'Waiting for an opponent to enter the key',
        'room.waitBots': 'The match starts once both bots are running',
        'room.waitBusy': 'Waiting for a bot to finish another match',
        'room.starting': 'Both bots are here, starting...',
        'room.runBot': 'Your bot is not running. Paste this into a terminal in your my-bot folder:',
        'room.ownBot': 'Test against another bot of yours (unrated)',
        'room.close': 'Close room',
        'room.leave': 'Leave room',
        'room.full': 'This room is full.',
        'room.closed': 'This room is closed.',
        'room.wrongKey': 'Wrong key. {n} tries left.',
        'room.keyLocked': 'Too many wrong keys for this room.',
        'room.sameBot': 'This bot is already in the room. Choose another.',
        'watch.cancelled': 'The match was cancelled because a bot did not join.',
        'watch.title': 'Bot match',
        'watch.loading': 'Loading match...',
        'watch.missing': 'The link has no matchId.',
        'watch.waiting': 'Waiting for the bot to join',
        'watch.live': 'Round {round} · {name} to move',
        'watch.ended': 'The match has ended',
        'watch.wins': '{name} wins!',
        'watch.draw': 'Draw!',
        'watch.error': 'Could not watch this match.',
        'watch.lost': 'Connection lost. Reconnecting...',
        'watch.speed': 'Playback speed',
        'watch.replay': 'Replay from the start',
        'watch.turn': 'TO MOVE',
        'watch.unit': 'ACTIVE UNIT',
        'watch.noUnit': 'No unit picked',
    }
};

const UNIT_IMG = {
    Base: './imgs/base_blue.png',
    Ranger: './imgs/ranger_blue.png',
    Tanker: './imgs/tanker_blue.png',
    Assassin: './imgs/assassin_blue.png',
    Trezdin: './imgs/heroes/trezdin_blue.png',
    Trarex: './imgs/heroes/trarex_blue.png',
    Taki: './imgs/heroes/taki_blue.png',
    Ara: './imgs/heroes/ara_blue.png',
    Nizza: './imgs/heroes/nizza_blue.png',
    Wizzi: './imgs/heroes/wizzi_blue.png'
};

function who(name, size = 24) {
    const src = UNIT_IMG[name];
    if (!src) return name;
    return `<span class="inline-flex items-center gap-1 align-middle whitespace-nowrap"><img src="${src}" alt="${name}" width="${size}" height="${size}" class="inline-block flex-shrink-0" style="width:${size}px;height:${size}px">${name}</span>`;
}

function rulesHtml(lang) {
    const vi = lang === 'vi';
    const u = (n) => who(n, 28);
    const s = (n) => who(n, 20);
    return `
<h3 class="text-yellow-400 font-bold mt-2">${vi ? 'I. Mục tiêu' : 'I. Goal'}</h3>
<p>${vi
        ? `Thắng bằng một trong hai cách: phá ${s('Base')} <strong>Căn cứ</strong> địch (HP về 0), hoặc tiêu diệt <strong>toàn bộ quân lính</strong> (Base không tính là quân lính). Hết <strong>round 20</strong> mà chưa phân thắng bại thì <strong>hòa</strong>.`
        : `Win by destroying the enemy ${s('Base')} <strong>Base</strong> (HP to 0) or wiping out <strong>all enemy units</strong> (the Base does not count as a unit). After <strong>round 20</strong> with no winner, the match is a <strong>draw</strong>.`}</p>
<h3 class="text-yellow-400 font-bold mt-4">${vi ? 'II. Bàn cờ và Căn cứ' : 'II. Board and Base'}</h3>
<p>${vi
        ? `Bàn <strong>12 hàng × 11 cột</strong>. Mỗi bên một ${s('Base')} (HP 7, không đi lượt). Base chiếm ô, chặn đường, là mục tiêu hợp lệ (mỗi đòn −1 HP). Base địch tính là quân sát bên. ${s('Wizzi')} hồi được Base nhà; ${s('Tanker')} sacrifice được cho Base nhà nếu đứng cạnh.`
        : `The board is <strong>12 rows × 11 columns</strong>. Each side has a ${s('Base')} (7 HP, never takes a turn). The Base occupies a square, blocks movement, and is a valid target (1 damage per hit). An enemy Base counts as an adjacent enemy. ${s('Wizzi')} can heal your Base; a ${s('Tanker')} can Sacrifice into your Base if adjacent.`}</p>
<h3 class="text-yellow-400 font-bold mt-4">${vi ? 'III. Chỉ số' : 'III. Stats'}</h3>
<ul class="list-disc pl-5 space-y-1">
<li><strong>HP:</strong> ${vi ? 'mọi đòn gây đúng 1 sát thương. Hồi máu không vượt máu gốc.' : 'every hit deals exactly 1 damage. Healing never exceeds max HP.'}</li>
<li><strong>Speed:</strong> ${vi ? `số bước tối đa (4 hướng). Không đi xuyên quân/Base, trừ ${s('Nizza')}. Ô đích phải trống. Tốc độ .5 của hero dùng cho thứ tự lượt (tổng movement point).` : `max steps (4 directions). You cannot path through units or Bases except ${s('Nizza')}. Destination must be empty. Hero .5 speed is for turn order (movement-point totals).`}</li>
<li><strong>Range:</strong> ${vi ? 'khoảng cách Manhattan ≤ tầm. Không bị chắn.' : 'Manhattan distance ≤ range. Line of sight is never blocked.'}</li>
</ul>
<h3 class="text-yellow-400 font-bold mt-4">${vi ? 'IV. Đội hình' : 'IV. Army'}</h3>
<p>${vi ? `Mỗi bên: <strong>1 hero + 5 quân</strong> (${s('Ranger')} / ${s('Tanker')} / ${s('Assassin')}).` : `Each side: <strong>1 hero + 5 units</strong> (${s('Ranger')} / ${s('Tanker')} / ${s('Assassin')}).`}</p>
<div class="overflow-x-auto my-2"><table class="w-full text-xs border-collapse">
<tr class="text-gray-400"><th class="text-left p-1">${vi ? 'Quân' : 'Unit'}</th><th>HP</th><th>Spd</th><th>Rng</th><th class="text-left">${vi ? 'Ghi chú' : 'Notes'}</th></tr>
<tr><td class="p-1">${u('Ranger')}</td><td>2</td><td>3</td><td>4</td><td>Adjacent Penalty</td></tr>
<tr><td class="p-1">${u('Tanker')}</td><td>5</td><td>2</td><td>1</td><td>Sacrifice + ${vi ? 'Rào chắn' : 'Barrier'}</td></tr>
<tr><td class="p-1">${u('Assassin')}</td><td>3</td><td>5</td><td>1</td><td>—</td></tr>
</table></div>
<div class="overflow-x-auto my-2"><table class="w-full text-xs border-collapse">
<tr class="text-gray-400"><th class="text-left p-1">Hero</th><th>HP</th><th>Spd</th><th>Rng</th><th class="text-left">${vi ? 'Kỹ năng' : 'Skill'}</th></tr>
<tr><td class="p-1">${u('Trezdin')}</td><td>7</td><td>2.5</td><td>1</td><td>Berserk</td></tr>
<tr><td class="p-1">${u('Trarex')}</td><td>3</td><td>3.5</td><td>4</td><td>${vi ? 'Bắn xa, không dính Adjacent Penalty' : 'Ranged, no Adjacent Penalty'}</td></tr>
<tr><td class="p-1">${u('Taki')}</td><td>5</td><td>3.5</td><td>1</td><td>Lock</td></tr>
<tr><td class="p-1">${u('Ara')}</td><td>3</td><td>3.5</td><td>5</td><td>${vi ? 'Tầm xa nhất, Adjacent Penalty' : 'Longest range, Adjacent Penalty'}</td></tr>
<tr><td class="p-1">${u('Nizza')}</td><td>3</td><td>5.5</td><td>1</td><td>Wind Walk + Suicide</td></tr>
<tr><td class="p-1">${u('Wizzi')}</td><td>3</td><td>3.5</td><td>3</td><td>${vi ? 'Heal (tầm phép 5)' : 'Heal (magic range 5)'}</td></tr>
</table></div>
<h3 class="text-yellow-400 font-bold mt-4">${vi ? 'V. Thứ tự lượt' : 'V. Turn order'}</h3>
<p>${vi
        ? 'Một round kết thúc khi mọi quân còn sống (trừ Base) đã đi. Mỗi round một bên giữ <strong>ưu tiên</strong>, đổi bên sau round. Bên có <strong>movement point</strong> (tổng tốc độ quân còn sống chưa đi) cao hơn được đi tiếp; hòa thì bên ưu tiên đi.'
        : 'A round ends when every living unit (not the Base) has acted. Each round one side holds <strong>priority</strong>, swapping after the round. The side with higher <strong>movement points</strong> (sum of speed of living units that have not acted) moves next; ties go to the priority side.'}</p>
<h3 class="text-yellow-400 font-bold mt-4">${vi ? 'VI. Một lượt' : 'VI. A turn'}</h3>
<p>${vi
        ? 'Được <strong>di chuyển</strong> và/hoặc <strong>một hành động</strong> (đánh / heal / sacrifice / tự sát). Hành động kết thúc lượt — muốn vừa đi vừa đánh thì <strong>đi trước, đánh sau</strong>. Không đi/không đánh được thì bỏ lượt.'
        : 'A unit may <strong>move</strong> and/or take <strong>one action</strong> (attack / heal / sacrifice / suicide). An action ends the turn — to move and attack, <strong>move first, then act</strong>. If you cannot move or act, you skip.'}</p>
<h3 class="text-yellow-400 font-bold mt-4">${vi ? 'VII. Kỹ năng' : 'VII. Skills'}</h3>
<ul class="list-disc pl-5 space-y-2">
<li><strong>Adjacent Penalty</strong> (${s('Ranger')}, ${s('Ara')}): ${vi ? 'đầu lượt nếu địch (kể cả Base) đứng sát 4 hướng thì mất hết khả năng tấn công cả lượt.' : 'at turn start, an orthogonally adjacent enemy (including Base) removes all attacks for that turn.'}</li>
<li><strong>Lock</strong> (${s('Taki')}): ${vi ? 'mục tiêu không đi được 2 round nhưng vẫn đánh/heal được. Taki nhận Dash +1 tốc độ (tối đa 4.5).' : 'the target cannot move for 2 rounds but can still attack/heal. Taki gains Dash +1 speed (capped at 4.5).'}</li>
<li><strong>Berserk</strong> (${s('Trezdin')}): ${vi ? 'khi còn một mình (không tính Base) thì +1 HP và +1 tốc độ, chỉ một lần.' : 'when Trezdin is your last living unit (Base ignored), +1 HP and +1 speed, once.'}</li>
<li><strong>Wind Walk</strong> (${s('Nizza')}): ${vi ? 'đi xuyên quân, Manhattan ≤ tốc độ, ô đích trống.' : 'walk through units, Manhattan ≤ speed, empty destination.'}</li>
<li><strong>Suicide</strong> (${s('Nizza')}, ${vi ? 'còn 1 HP' : 'at 1 HP'}): ${vi ? 'chết và mọi quân/Base trong 8 ô quanh mất 1 HP.' : 'Nizza dies and every unit/Base in the 8 nearby squares loses 1 HP.'}</li>
<li><strong>Heal</strong> (${s('Wizzi')}): ${vi ? '+1 HP đồng đội hoặc Base nhà trong tầm phép 5 (kể cả bản thân).' : '+1 HP to an ally or your Base within magic range 5 (including self).'}</li>
<li><strong>Sacrifice</strong> (${s('Tanker')}): ${vi ? 'tự −1 HP để hồi +1 cho đồng đội/Base sát 4 hướng (không tự hồi mình).' : 'lose 1 HP to heal +1 an orthogonally adjacent ally/Base (not yourself).'}</li>
<li><strong>${vi ? 'Rào chắn' : 'Barrier'}</strong> (2 ${s('Tanker')}): ${vi ? 'hai Tanker cùng phe, cùng hàng hoặc cột, cách nhau đúng 1 ô trống thì ô đó thành rào: địch không vào được, phải đi vòng. Quân mình vẫn qua được, đòn đánh xa không bị chặn, Nizza bay qua được nhưng không đứng vào. Rào mất khi một Tanker chết hoặc rời chỗ.' : 'two allied Tankers in the same row or column with exactly 1 empty square between them close that square: enemies cannot enter it and must go around. Allies may pass, shots are not blocked, and Nizza can fly over but not land there. The barrier ends when either Tanker dies or moves away.'}</li>
</ul>
`;
}

function detectLang() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === 'vi' || saved === 'en') return saved;
    } catch (_) { /* ignore */ }
    const nav = (typeof navigator !== 'undefined' && (navigator.language || '')).toLowerCase();
    return nav.startsWith('vi') ? 'vi' : 'en';
}

let currentLang = detectLang();

export function getLang() {
    return currentLang;
}

export function t(key, vars) {
    const table = STRINGS[currentLang] || STRINGS.en;
    let s = table[key] || STRINGS.en[key] || key;
    if (vars) {
        Object.keys(vars).forEach(k => {
            s = s.split(`{${k}}`).join(String(vars[k]));
        });
    }
    return s;
}

export function applyI18n(root = document) {
    root.querySelectorAll('[data-i18n]').forEach(el => {
        el.textContent = t(el.getAttribute('data-i18n'));
    });
    root.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
        el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    root.querySelectorAll('[data-i18n-title]').forEach(el => {
        el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    });
    const html = document.documentElement;
    if (html) html.setAttribute('lang', currentLang);
    const rulesBody = document.getElementById('rules-body');
    if (rulesBody) rulesBody.innerHTML = rulesHtml(currentLang);
    document.querySelectorAll('[data-lang-set]').forEach(btn => {
        const on = btn.getAttribute('data-lang-set') === currentLang;
        btn.classList.toggle('bg-yellow-500', on);
        btn.classList.toggle('text-gray-900', on);
        btn.classList.toggle('bg-gray-700', !on);
        btn.classList.toggle('text-white', !on);
    });
}

export function setLang(lang) {
    if (lang !== 'vi' && lang !== 'en') return;
    currentLang = lang;
    try { localStorage.setItem(STORAGE_KEY, lang); } catch (_) { /* ignore */ }
    applyI18n();
    window.dispatchEvent(new CustomEvent('sc:lang', { detail: { lang } }));
}

export function openRules() {
    const modal = document.getElementById('rules-modal');
    if (!modal) return;
    const body = document.getElementById('rules-body');
    if (body) body.innerHTML = rulesHtml(currentLang);
    modal.classList.remove('hidden');
}

export function closeRules() {
    const modal = document.getElementById('rules-modal');
    if (modal) modal.classList.add('hidden');
}

export function openAbout() {
    const modal = document.getElementById('about-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    const video = document.getElementById('about-video');
    if (video) {
        video.currentTime = 0;
        const play = video.play();
        if (play && play.catch) play.catch(() => {});
    }
}

export function closeAbout() {
    const modal = document.getElementById('about-modal');
    if (modal) modal.classList.add('hidden');
    const video = document.getElementById('about-video');
    if (video) video.pause();
}

function ensureAboutModal() {
    if (document.getElementById('about-modal')) return;
    const wrap = document.createElement('div');
    wrap.id = 'about-modal';
    wrap.className = 'hidden';
    wrap.innerHTML = `
        <div class="about-card">
            <button type="button" id="about-close" class="about-close" aria-label="Close">×</button>
            <div class="about-grid">
                <div class="about-media">
                    <video id="about-video" src="/imgs/ui/tanker_walking.mp4" autoplay muted loop playsinline></video>
                </div>
                <div class="about-copy">
                    <img src="/imgs/ui/logo.png" alt="Strategy Chess" class="about-logo">
                    <h2 data-i18n="about.title">Legos</h2>
                    <p class="about-lead" data-i18n="about.body"></p>
                    <p data-i18n="about.passion"></p>
                    <a class="about-cta" href="https://quangle.cloud" target="_blank" rel="noopener noreferrer">
                        <span data-i18n="about.visit">Visit his website</span>
                        <span class="about-cta-url" data-i18n="about.link">quangle.cloud</span>
                    </a>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(wrap);
    wrap.addEventListener('click', (e) => {
        if (e.target === wrap) closeAbout();
    });
    wrap.querySelector('#about-close').addEventListener('click', closeAbout);
}

function ensureRulesModal() {
    if (document.getElementById('rules-modal')) return;
    const wrap = document.createElement('div');
    wrap.id = 'rules-modal';
    wrap.className = 'hidden fixed inset-0 z-[80] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4';
    wrap.innerHTML = `
        <div class="bg-gray-800 w-full sm:max-w-2xl sm:rounded-lg border border-gray-600 max-h-[90vh] flex flex-col" style="padding-bottom: env(safe-area-inset-bottom);">
            <div class="flex items-center justify-between px-4 py-3 border-b border-gray-600">
                <h2 class="text-lg font-bold text-yellow-400" data-i18n="nav.rules">Rules</h2>
                <button type="button" id="rules-close" class="bg-gray-700 hover:bg-gray-600 text-white px-3 py-1 rounded text-sm" data-i18n="nav.close">Close</button>
            </div>
            <div id="rules-body" class="px-4 py-3 overflow-y-auto text-sm text-gray-200 leading-relaxed space-y-2"></div>
        </div>
    `;
    document.body.appendChild(wrap);
    wrap.addEventListener('click', (e) => {
        if (e.target === wrap) closeRules();
    });
    wrap.querySelector('#rules-close').addEventListener('click', closeRules);
}

export function initI18n() {
    ensureRulesModal();
    ensureAboutModal();
    document.querySelectorAll('[data-lang-set]').forEach(btn => {
        btn.addEventListener('click', () => setLang(btn.getAttribute('data-lang-set')));
    });
    document.querySelectorAll('[data-open-rules]').forEach(btn => {
        btn.addEventListener('click', openRules);
    });
    document.querySelectorAll('[data-open-about]').forEach(btn => {
        btn.addEventListener('click', openAbout);
    });
    const origin = window.location.origin;
    const pageUrl = window.location.href.split('#')[0];
    const ogImage = new URL('/imgs/ui/strategy-chess-og-image.png', origin).href;
    document.querySelectorAll('meta[property="og:image"], meta[property="og:image:secure_url"], meta[name="twitter:image"]').forEach(m => {
        m.setAttribute('content', ogImage);
    });
    document.querySelectorAll('meta[property="og:url"]').forEach(m => m.setAttribute('content', pageUrl));
    document.querySelectorAll('link[rel="canonical"]').forEach(m => m.setAttribute('href', pageUrl));
    applyI18n();
}

window.I18n = { t, getLang, setLang, applyI18n, initI18n, openRules, closeRules, openAbout, closeAbout };
