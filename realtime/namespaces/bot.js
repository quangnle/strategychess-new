import BotHandlers from '../handlers/botHandlers.js';

const botHandlers = new BotHandlers();

function registerBotNS(botNamespace) {
    botNamespace.on('connection', (socket) => {
        botHandlers.register(socket, botNamespace);
        socket.on('disconnect', () => {
            botHandlers.handleDisconnect(socket, botNamespace);
        });
    });
    return botNamespace;
}

export { registerBotNS, botHandlers };
