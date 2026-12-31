import express from 'express';
import matchService from '../services/matchService.js';
import gameManager from '../services/gameRuntime.js';
import { isPractice, listLiveMatches, practiceOwner } from '../services/botMatchService.js';
import { listViewers } from '../services/gameBroadcast.js';
import { readMatchClock } from '../services/matchClock.js';
import { requireIdentity } from '../services/sessions.js';

const router = express.Router();

// One unfinished match at a time. The page offers to go back to it.
function requireNoActiveMatch(req, res, next) {
    const active = matchService.getUserActiveMatch(req.identity.userId);
    if (!active) return next();
    res.status(409).json({
        success: false,
        error: 'User already has an active match',
        code: 'active_match',
        activeMatch: { id: active.id, status: active.status }
    });
}

// Get waiting matches
router.get('/waiting', (req, res) => {
    try {
        const waitingMatches = matchService.getWaitingMatches();
        res.json({
            success: true,
            matches: waitingMatches
        });
    } catch (error) {
        console.error('Error getting waiting matches:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Bot matches anyone can watch
router.get('/live', (req, res) => {
    res.json({ success: true, matches: listLiveMatches() });
});

// Create a new match
router.post('/create', requireIdentity, requireNoActiveMatch, (req, res) => {
    try {
        const { userId, username } = req.identity;
        const match = matchService.createMatch(userId, username, req.body?.matchName);
        
        res.json({
            success: true,
            match: {
                id: match.id,
                name: match.name,
                creatorUsername: match.creatorUsername,
                playerCount: match.players.size,
                maxPlayers: match.maxPlayers,
                createdAt: match.createdAt
            }
        });
    } catch (error) {
        console.error('Error creating match:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Join a match
router.post('/join', requireIdentity, requireNoActiveMatch, (req, res) => {
    try {
        const { userId, username } = req.identity;
        const matchId = req.body?.matchId;
        
        if (!matchId) {
            return res.status(400).json({
                success: false,
                error: 'Match ID is required'
            });
        }
        
        const match = matchService.joinMatch(matchId, userId, username);
        
        res.json({
            success: true,
            match: {
                id: match.id,
                name: match.name,
                status: match.status,
                players: matchService.store.getMatchPlayers(matchId)
            }
        });
    } catch (error) {
        console.error('Error joining match:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Who is on the watch page of a live match. Names only: no guest ids.
router.get('/:matchId/viewers', (req, res) => {
    const { matchId } = req.params;
    const game = gameManager.getGame(matchId);
    if (!game) return res.status(404).json({ success: false, error: 'Match not found' });
    if (isPractice(game) && practiceOwner(game) !== req.identity?.userId) {
        return res.status(404).json({ success: false, error: 'Match not found' });
    }
    const viewers = listViewers(matchId);
    res.json({ success: true, count: viewers.length, viewers });
});

// Public snapshot for bots, spectators, and tools. Does not include GameLogic methods.
router.get('/:matchId/public-state', (req, res) => {
    try {
        const { matchId } = req.params;
        const match = matchService.getMatch(matchId);
        const publicState = gameManager.getPublicState(matchId);

        if (!match && !publicState) {
            return res.status(404).json({
                success: false,
                error: 'Match not found'
            });
        }

        if (!publicState) {
            return res.status(404).json({
                success: false,
                error: 'Game state not found'
            });
        }

        const game = gameManager.getGame(matchId);
        if (isPractice(game) && practiceOwner(game) !== req.identity?.userId) {
            return res.status(404).json({ success: false, error: 'Match not found' });
        }

        res.json({
            success: true,
            match: match ? {
                id: match.id,
                name: match.name,
                status: match.status,
                kind: match.kind || 'pvp',
                botJoined: !!gameManager.getGame(matchId)?.botJoined
            } : null,
            state: publicState,
            clock: readMatchClock(matchId)
        });
    } catch (error) {
        console.error('Error getting public state:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get match details
router.get('/:matchId', (req, res) => {
    try {
        const { matchId } = req.params;
        const match = matchService.getMatch(matchId);
        
        if (!match) {
            return res.status(404).json({
                success: false,
                error: 'Match not found'
            });
        }
        
        res.json({
            success: true,
            match: {
                id: match.id,
                name: match.name,
                status: match.status,
                creatorUsername: match.creatorUsername,
                playerCount: match.players.size,
                maxPlayers: match.maxPlayers,
                players: matchService.store.getMatchPlayers(matchId),
                createdAt: match.createdAt
            }
        });
    } catch (error) {
        console.error('Error getting match:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

export default router;
