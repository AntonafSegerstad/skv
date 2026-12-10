import { rmSync } from 'node:fs';
import { ACCEPTANCE_STORE } from '../../playwright.config.js';

// Börja alltid från seed: servern återskapar datakällan från Katalog.txt när filen saknas.
export default function globalSetup() {
  rmSync(ACCEPTANCE_STORE, { force: true });
}
