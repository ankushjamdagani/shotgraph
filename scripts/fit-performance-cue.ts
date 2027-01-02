import { readFileSync } from 'node:fs';
import { fitPerformanceCue, settledTargetFrame } from '../server/src/services/privateDirector/performanceCue.js';

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== '--verify')) throw Error('Expected --verify or no arguments.');
const input: unknown = JSON.parse(readFileSync(0, 'utf8'));
const result = args.length ? settledTargetFrame(input) : fitPerformanceCue(input);
console.log(JSON.stringify(result ?? null));
