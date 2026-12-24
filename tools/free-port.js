import net from 'net';

// A port the system says is free, so tests can run side by side
export function freePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer().on('error', reject).listen(0, () => {
            const { port } = probe.address();
            probe.close(() => resolve(port));
        });
    });
}
