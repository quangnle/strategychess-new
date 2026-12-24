const TLS_ONLY_HOSTS = new Set(['strategychess.online', 'www.strategychess.online']);

// The address the browser used, as seen from behind the proxy
export function publicOrigin(req) {
    if (process.env.PUBLIC_ORIGIN) {
        return process.env.PUBLIC_ORIGIN
            .replace(/\/$/, '')
            .replace(/^http:\/\/([^/?#]+):443(?=\/|$)/i, 'https://$1');
    }

    let proto = String(req.get('x-forwarded-proto') || req.protocol || 'http')
        .split(',')[0]
        .trim()
        .toLowerCase()
        .replace(/:$/, '');
    if (proto !== 'http' && proto !== 'https') proto = 'http';

    let host = String(req.get('x-forwarded-host') || req.get('host') || `localhost:${process.env.PORT || 3999}`)
        .split(',')[0]
        .trim();

    const hostname = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
    const port = (host.match(/:(\d+)$/) || [])[1]
        || String(req.get('x-forwarded-port') || '').split(',')[0].trim();

    // Live nginx forwards Host: strategychess.online:443 and does not send
    // X-Forwarded-Proto. Express then sees plain HTTP and would emit
    // http://strategychess.online:443/ . Facebook refetches og:url, sends
    // cleartext to port 443, and nginx returns
    // "400 The plain HTTP request was sent to HTTPS port".
    if (port === '443' || TLS_ONLY_HOSTS.has(hostname)) proto = 'https';

    if (proto === 'https') host = host.replace(/:443$/, '');
    else host = host.replace(/:80$/, '');

    return `${proto}://${host}`;
}
