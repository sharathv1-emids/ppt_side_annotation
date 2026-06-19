#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const distCli = path.join(__dirname, 'dist', 'cli', 'generate-ama.js');
const srcCli = path.join(__dirname, 'src', 'cli', 'generate-ama.ts');

if (fs.existsSync(distCli)) {
  require(distCli);
} else {
  try {
    require('ts-node/register');
    require(srcCli);
  } catch (error) {
    console.error('Unable to launch AMA generator CLI. Run "npm install" and try again.');
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}