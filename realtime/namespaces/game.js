import GameHandlers from '../handlers/gameHandlers.js';

// Create instance of GameHandlers
const gameHandlers = new GameHandlers();

function registerGameNS(gameNamespace) {
    console.log('=== REGISTERING GAME NAMESPACE HANDLERS ===');
    console.log('Game namespace:', gameNamespace.name);
    
    gameNamespace.on('connection', (socket) => {
        console.log(`=== GAME NAMESPACE: User connected ===`);
        console.log(`Socket ID: ${socket.id}`);
        console.log(`Socket remote address: ${socket.handshake.address}`);
        
        // The identity comes from the session cookie (attachSocketIdentity), never from the message
        socket.on('game:authenticate', () => {
            const { userId, username } = socket;
            if (!userId) {
                socket.emit('error', { message: 'No session. Reload the page.' });
                return;
            }
            socket.emit('game:authenticated', { userId, username });
        });
        
        // Register all game handlers
        gameHandlers.registerHandlers(socket, gameNamespace);
        
        // Handle disconnection
        socket.on('disconnect', () => {
            gameHandlers.handleDisconnect(socket, gameNamespace);
        });
    });
    
    return gameNamespace;
}

export { registerGameNS };
