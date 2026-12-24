// Google and GitHub login: authorization code flow with PKCE, for both.
// Only the account id is read. No email, no profile.

import crypto from 'crypto';

const PROVIDERS = {
    google: {
        authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
        user: 'https://openidconnect.googleapis.com/v1/userinfo',
        scope: 'openid',
        subject: profile => profile.sub
    },
    github: {
        authorize: 'https://github.com/login/oauth/authorize',
        token: 'https://github.com/login/oauth/access_token',
        user: 'https://api.github.com/user',
        scope: '',
        subject: profile => profile.id
    }
};

const TIMEOUT_MS = 10000;

function configOf(name) {
    if (!Object.hasOwn(PROVIDERS, name)) return null;
    const clientId = process.env[`${name.toUpperCase()}_CLIENT_ID`]?.trim();
    const clientSecret = process.env[`${name.toUpperCase()}_CLIENT_SECRET`]?.trim();
    if (!clientId || !clientSecret) return null;
    const config = { ...PROVIDERS[name], clientId, clientSecret };
    // Development and tests: tools/mock-oauth.js stands in for both providers
    const mock = process.env.OAUTH_MOCK_ORIGIN;
    if (mock) for (const step of ['authorize', 'token', 'user']) config[step] = `${mock}/${name}/${step}`;
    return config;
}

export function availableProviders() {
    return Object.keys(PROVIDERS).filter(configOf);
}

export function createVerifier() {
    return crypto.randomBytes(32).toString('base64url');
}

export function authorizeUrl(name, { redirectUri, state, verifier }) {
    const config = configOf(name);
    const url = new URL(config.authorize);
    url.search = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        state,
        code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
        ...(config.scope ? { scope: config.scope } : {})
    });
    return url.href;
}

async function fetchJson(url, options) {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(`OAuth request failed: ${data.error || res.status}`);
    return data;
}

// The account's permanent id at the provider
export async function fetchSubject(name, { code, redirectUri, verifier }) {
    const config = configOf(name);
    const token = await fetchJson(config.token, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: config.clientId,
            client_secret: config.clientSecret,
            redirect_uri: redirectUri,
            code,
            code_verifier: verifier
        })
    });
    const profile = await fetchJson(config.user, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${token.access_token}`, 'User-Agent': 'strategy-chess' }
    });
    const subject = config.subject(profile);
    if (!subject) throw new Error('OAuth profile has no id');
    return String(subject);
}
