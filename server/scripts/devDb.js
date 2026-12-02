/**
 * Local development MongoDB.
 *
 * This repository has no `mongod` on PATH, but mongodb-memory-server (a dev
 * dependency used by the test and verification suites) ships one. This script
 * runs that binary as a normal, long-lived MongoDB server with a data
 * directory inside the project, so signup, login and every other write survive
 * a restart.
 *
 *   npm run db
 *
 * The app then connects with MONGO_URI=mongodb://127.0.0.1:27017/mybiz
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = Number(process.env.DEV_DB_PORT || 27017);
const dbPath = path.join(__dirname, '..', '.data', 'mongo');

function findMongod() {
  const cacheDir = path.join(os.homedir(), '.cache', 'mongodb-binaries');
  if (!fs.existsSync(cacheDir)) {
    throw new Error(
      `No cached MongoDB binary in ${cacheDir}. Run "npx mongodb-memory-server" once to download one.`
    );
  }
  const names = fs
    .readdirSync(cacheDir)
    .filter((name) => name.startsWith('mongod-') && !name.endsWith('.md5'))
    .sort();
  if (names.length === 0) {
    throw new Error(`No mongod binary found in ${cacheDir}.`);
  }
  // Highest version string last after the sort above.
  return path.join(cacheDir, names[names.length - 1]);
}

fs.mkdirSync(dbPath, { recursive: true });

const binary = findMongod();
console.log(`Starting MongoDB from ${binary}`);
console.log(`Data directory: ${dbPath}`);

const child = spawn(
  binary,
  [
    '--dbpath', dbPath,
    '--port', String(PORT),
    '--bind_ip', '127.0.0.1',
    '--quiet',
  ],
  { stdio: ['ignore', 'pipe', 'pipe'] }
);

child.stdout.on('data', (data) => process.stdout.write(data));
child.stderr.on('data', (data) => process.stderr.write(data));

child.on('exit', (code, signal) => {
  console.log(`MongoDB exited (code ${code}, signal ${signal}).`);
  process.exit(code ?? 0);
});

const stop = () => {
  if (!child.killed) child.kill('SIGTERM');
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

console.log(`MongoDB listening on mongodb://127.0.0.1:${PORT}`);
