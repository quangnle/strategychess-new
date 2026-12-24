import lobbyHandlers from '../handlers/lobbyHandlers.js';

function registerLobbyNS(lobbyNamespace) {
    console.log('=== REGISTERING LOBBY NAMESPACE HANDLERS ===');
    console.log('Lobby namespace:', lobbyNamespace.name);
    
    lobbyNamespace.on('connection', (socket) => {
        console.log(`=== LOBBY NAMESPACE: User connected ===`);
        console.log(`Socket ID: ${socket.id}`);
        console.log(`Socket remote address: ${socket.handshake.address}`);
        
        // The identity comes from the session cookie (attachSocketIdentity), never from the message
        socket.on('lobby:authenticate', () => {
            const { userId, username } = socket;
            if (!userId) {
                socket.emit('error', { message: 'No session. Reload the page.' });
                return;
            }
            socket.emit('lobby:authenticated', { userId, username });
        });
        
        // Register all lobby handlers
        lobbyHandlers.registerHandlers(socket, lobbyNamespace);
        
        // Handle disconnection
        socket.on('disconnect', () => {
            lobbyHandlers.handleDisconnect(socket, lobbyNamespace);
        });
    });
    
    return lobbyNamespace;
}

export { registerLobbyNS };
