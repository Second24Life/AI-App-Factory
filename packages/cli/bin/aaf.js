#!/usr/bin/env node
// Thin launcher: the CLI is written in TypeScript and executed via tsx (no build step yet).
import process from 'node:process';
import { register } from 'tsx/esm/api';

register();

const { main } = await import('../src/main.ts');
process.exitCode = await main(process.argv.slice(2));
