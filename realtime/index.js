import { registerChatNS } from './namespaces/chat.js';
import { registerLobbyNS } from './namespaces/lobby.js';
import { registerGameNS } from './namespaces/game.js';
import { registerBotNS } from './namespaces/bot.js';
import { attachSocketIdentity } from '../services/sessions.js';
import { setGameNamespaces } from '../services/gameBroadcast.js';

function initSocket(io) {
    console.log('Initializing Socket.IO...');
    
    // Register chat namespace
    const chatNamespace = io.of('/chat');
    chatNamespace.use(attachSocketIdentity);
    console.log('Registering chat namespace...');
    registerChatNS(chatNamespace);
    
    // Register lobby namespace
    const lobbyNamespace = io.of('/lobby');
    lobbyNamespace.use(attachSocketIdentity);
    console.log('Registering lobby namespace...');
    registerLobbyNS(lobbyNamespace);
    
    // Register game namespace
    const gameNamespace = io.of('/game');
    gameNamespace.use(attachSocketIdentity);
    console.log('Registering game namespace...');
    registerGameNS(gameNamespace);

    const botNamespace = io.of('/bot');
    console.log('Registering bot namespace...');
    registerBotNS(botNamespace);

    setGameNamespaces({ io, game: gameNamespace, bot: botNamespace });
    
    // Register default namespace for general events
    io.on('connection', (socket) => {
        console.log(`User connected to default namespace: ${socket.id}`);
        
        // Handle general connection events
        socket.on('disconnect', () => {
            console.log(`User disconnected from default namespace: ${socket.id}`);
        });
        
        // Handle ping/pong for connection health
        socket.on('ping', () => {
            socket.emit('pong');
        });
    });
    
    console.log('Socket.IO initialized successfully');
}

export default initSocket;
