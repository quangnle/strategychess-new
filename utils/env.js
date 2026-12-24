// Loads .env before anything else reads process.env. Import this first.
// Variables that are already set win over the file.
import path from 'path';
import { fileURLToPath } from 'url';

try {
    process.loadEnvFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env'));
} catch (error) {
    if (error.code !== 'ENOENT') console.warn('.env was not loaded:', error.message);
}
