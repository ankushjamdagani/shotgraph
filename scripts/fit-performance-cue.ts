import { readFileSync } from 'node:fs';
import { fitPerformanceCue } from '../server/src/services/privateDirector/performanceCue.js';

const edit = fitPerformanceCue(JSON.parse(readFileSync(0, 'utf8')));
console.log(JSON.stringify(edit ?? null));
