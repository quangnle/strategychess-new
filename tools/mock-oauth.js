// Stands in for Google and GitHub, so login can be tried without real client ids.
//
//   node tools/mock-oauth.js            # on port 4998
//   OAUTH_MOCK_ORIGIN=http://localhost:4998 GOOGLE_CLIENT_ID=x GOOGLE_CLIENT_SECRET=x \
//     GITHUB_CLIENT_ID=x GITHUB_CLIENT_SECRET=x npm start
//
// Never set OAUTH_MOCK_ORIGIN on a public server: anyone could log in as anyone.

import crypto from 'crypto';
import express from 'express';
import { fileURLToPath } from 'url';

const escapeHtml = text => String(text).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

export function startMockOAuth(port) {
    const app = express();
    app.use(express.urlencoded({ extended: false }));
    const codes = new Map(); // code -> { account, challenge, redirectUri }

    app.get('/:provider/authorize', (req, res) => {
        const { as, redirect_uri: redirectUri, state, code_challenge: challenge } = req.query;
        if (!as) {
            const link = name => `<li><a href="${escapeHtml(`${req.originalUrl}&as=${name}`)}">${name}</a></li>`;
            res.send(`<h1>Mock ${escapeHtml(req.params.provider)}</h1><ul>${['an', 'binh', 'chi'].map(link).join('')}</ul>`);
            return;
        }
        const code = crypto.randomBytes(8).toString('hex');
        codes.set(code, { account: as, challenge, redirectUri });
        const back = new URL(redirectUri);
        back.searchParams.set('code', code);
        back.searchParams.set('state', state);
        res.redirect(back.href);
    });

    app.post('/:provider/token', (req, res) => {
        const grant = codes.get(req.body.code);
        codes.delete(req.body.code);
        const challenge = crypto.createHash('sha256').update(req.body.code_verifier || '').digest('base64url');
        if (!grant || grant.challenge !== challenge || grant.redirectUri !== req.body.redirect_uri) {
            res.json({ error: 'invalid_grant' }); // GitHub also answers 200 here
            return;
        }
        res.json({ access_token: `mock-${grant.account}`, token_type: 'bearer' });
    });

    app.get('/:provider/user', (req, res) => {
        const account = (req.get('authorization') || '').replace('Bearer mock-', '');
        res.json(req.params.provider === 'google' ? { sub: `g-${account}` } : { id: `h-${account}` });
    });

    return new Promise(resolve => {
        const server = app.listen(port, () => resolve(server));
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const port = Number(process.argv[2]) || 4998;
    await startMockOAuth(port);
    console.log(`Mock Google/GitHub on http://localhost:${port}`);
}
