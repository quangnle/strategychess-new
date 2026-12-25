import crypto from 'crypto';
import express from 'express';
import { authorizeUrl, availableProviders, createVerifier, fetchSubject } from '../services/oauth.js';
import {
    endUserSession, isSigned, readCookie, requireIdentity, setCookie, sign, startGuest, startUserSession
} from '../services/sessions.js';
import { getUser, isBanned, linkIdentity, loginWithIdentity, setUserName } from '../services/users.js';
import { publicOrigin } from '../utils/public-origin.js';

const router = express.Router();
const OAUTH_COOKIE = 'sc_oauth';
const OAUTH_MS = 10 * 60 * 1000;

const callbackUrl = (req, provider) => `${publicOrigin(req)}/api/auth/${provider}/callback`;

// Only our own pages, so a login link cannot send people elsewhere
function safePage(page) {
    return /^\/[\w-]*(\.html)?$/.test(page || '') ? page : '/';
}

function readAttempt(req) {
    const [payload, signature] = String(readCookie(req.headers.cookie, OAUTH_COOKIE) || '').split('.');
    if (!payload || !isSigned(payload, signature)) return null;
    const attempt = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return attempt.expires > Date.now() ? attempt : null;
}

router.get('/me', requireIdentity, (req, res) => {
    const { userId, username, guest, needsName = false } = req.identity;
    res.json({
        success: true,
        user: { id: userId, name: username, guest, needsName, linked: guest ? [] : getUser(userId).providers },
        providers: availableProviders()
    });
});

router.post('/name', requireIdentity, (req, res) => {
    if (req.identity.guest) return res.status(401).json({ success: false, code: 'login_required' });
    const code = setUserName(req.identity.userId, req.body?.name);
    if (code) return res.status(400).json({ success: false, code });
    res.json({ success: true, name: getUser(req.identity.userId).name });
});

router.post('/logout', (req, res) => {
    endUserSession(req);
    startGuest(req, res);
    res.json({ success: true });
});

router.get('/:provider/start', (req, res) => {
    const { provider } = req.params;
    const page = safePage(req.query.next);
    if (!availableProviders().includes(provider)) return res.redirect(`${page}?login=unavailable`);

    const linkTo = req.query.link && req.identity && !req.identity.guest ? req.identity.userId : null;
    const attempt = {
        provider, page, linkTo,
        state: crypto.randomBytes(16).toString('base64url'),
        verifier: createVerifier(),
        expires: Date.now() + OAUTH_MS
    };
    const payload = Buffer.from(JSON.stringify(attempt)).toString('base64url');
    setCookie(req, res, OAUTH_COOKIE, `${payload}.${sign(payload)}`, OAUTH_MS);
    res.redirect(authorizeUrl(provider, { ...attempt, redirectUri: callbackUrl(req, provider) }));
});

router.get('/:provider/callback', async (req, res) => {
    const { provider } = req.params;
    const attempt = readAttempt(req);
    setCookie(req, res, OAUTH_COOKIE, '', 0);
    // The state ties this callback to a login started in this same browser
    if (!attempt || attempt.provider !== provider || req.query.state !== attempt.state) {
        return res.redirect('/?login=expired');
    }
    const finish = result => res.redirect(`${attempt.page}?login=${result}`);
    if (req.query.error || !req.query.code) return finish('cancelled');

    try {
        const subject = await fetchSubject(provider, {
            code: String(req.query.code),
            redirectUri: callbackUrl(req, provider),
            verifier: attempt.verifier
        });
        if (attempt.linkTo) {
            if (attempt.linkTo !== req.identity?.userId) return finish('expired');
            return finish(linkIdentity(attempt.linkTo, provider, subject) || 'linked');
        }
        const userId = loginWithIdentity(provider, subject);
        if (isBanned(userId)) return finish('banned');
        startUserSession(req, res, userId);
        finish('ok');
    } catch (error) {
        console.error(`${provider} login failed:`, error.message);
        finish('failed');
    }
});

export default router;
