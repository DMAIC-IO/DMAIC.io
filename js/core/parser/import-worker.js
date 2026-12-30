import { DOMParser, onWarningStopParsing } from '@xmldom/xmldom';
import { readProjectImport } from '../project-import-data.js';
import { createImportBudget } from '../import-limits.js';
import { parseAqdef } from './aqdef.js';
import { parseJson } from './json.js';
import { parseMpx } from './mpx.js';
import { parseXlsx } from './xlsx.js';

const parsers = { aqdef: parseAqdef, json: parseJson, mpx: parseMpx, xlsx: parseXlsx };
const xml = new DOMParser({ onError: onWarningStopParsing });
const parseXml = (text) => xml.parseFromString(text, 'application/xml');

/** Read the bounded file and keep the resident bytes in this worker. */
async function readFile(file, budget, progress) {
  budget.check('fileBytes', file.size);
  const buffer = new Uint8Array(file.size);
  const reader = file.stream().getReader();
  let readBytes = 0;
  let nextProgress = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const end = readBytes + value.byteLength;
      budget.check('fileBytes', end);
      buffer.set(value, readBytes);
      readBytes = end;
      const now = performance.now();
      if (now >= nextProgress || readBytes === file.size) {
        progress({ readBytes, totalBytes: file.size });
        nextProgress = now + 50;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (readBytes !== file.size) throw new Error('Incomplete file read');
  return buffer.buffer;
}

globalThis.addEventListener('message', async ({ data }) => {
  try {
    const { file, format, opts, profile, projectProfiles } = data;
    const budget = createImportBudget(profile);
    const progress = (value) => globalThis.postMessage({ progress: value });
    if (format === 'project') {
      const result = await readProjectImport(file, budget, progress, undefined, projectProfiles);
      globalThis.postMessage({ result });
      return;
    }
    if (!Object.hasOwn(parsers, format)) throw new Error('Unknown import format');
    const buffer = await readFile(file, budget, progress);
    globalThis.postMessage({ result: await parsers[format](buffer, opts, { budget, parseXml }) });
  } catch (error) {
    const { code, params } = error ?? {};
    globalThis.postMessage({ error: { code, params } });
  }
}, { once: true });
