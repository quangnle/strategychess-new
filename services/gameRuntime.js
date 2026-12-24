import matchService from './matchService.js';
import ServerGameManager from './gameManager.js';

const gameManager = new ServerGameManager(matchService);

export default gameManager;
