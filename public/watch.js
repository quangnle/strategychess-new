import { t, initI18n } from './i18n.js';
import BattleGraphicsMultiplayer from './battle-sketch-multiplayer.js';

let battleGraphics = null;

function setStatus(text) {
    const el = document.getElementById('watch-status');
    if (el) el.textContent = text || '';
}

function hideLoading() {
    document.getElementById('loading-overlay')?.classList.add('hidden');
}

document.addEventListener('DOMContentLoaded', () => {
    initI18n();
    const matchId = new URLSearchParams(window.location.search).get('matchId');
    if (!matchId) {
        setStatus(t('watch.missing'));
        return;
    }

    const socket = io('/game');
    socket.on('connect', () => {
        socket.emit('game:spectate', { matchId });
    });

    socket.on('game:spectating', (data) => {
        battleGraphics = new BattleGraphicsMultiplayer(
            data.matchInfo,
            socket,
            'spectator',
            'blue',
            { spectator: true }
        );
        battleGraphics.updateGameState(data.gameState);
        hideLoading();
        const turn = data.publicState?.currentTurnTeamId || data.gameState?.currentPlayer || '';
        setStatus(t('watch.live', { turn }));
    });

    socket.on('game:action_result', (data) => {
        if (!battleGraphics || !data.gameState) return;
        if (data.actionDetails && data.result) {
            battleGraphics.clearActionArrows();
            battleGraphics.addActionVisualization(data.actionDetails);
        }
        battleGraphics.updateGameState(data.gameState);
        setStatus(t('watch.live', { turn: data.gameState.currentPlayer || '' }));
    });

    socket.on('game:ended', (data) => {
        if (battleGraphics && data.gameState) battleGraphics.updateGameState(data.gameState);
        setStatus(t('watch.ended'));
    });

    socket.on('error', (data) => {
        setStatus(data?.message || t('watch.error'));
    });
});
