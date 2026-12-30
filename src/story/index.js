// The story for the game: the rules of story.js, shown on top of `root`. `silent: true` shows nothing (for automatic runs).
import { createPlayer } from './player.js';
import { createStory as create } from './story.js';

export { picture } from './pictures.js';
export const createStory = ({ root = document.body, silent = false, ...more } = {}) => create({ player: silent ? null : createPlayer(root), ...more });
