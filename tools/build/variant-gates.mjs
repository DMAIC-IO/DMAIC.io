import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findSinks } from '../check-csp-sinks.mjs';
import { RELEASED_MODULES, releaseDiff } from './agent-release.mjs';
import { countHelpCoverage } from './agent-report.mjs';
import { countAnchorCoverage } from './anchor-coverage.mjs';
import { conversionDiff } from './converted-modules.mjs';
import { readExampleOwners } from './example-catalog.mjs';
import { checkExamples } from './example-gates.mjs';
import { countHelpAnchorCoverage } from './help-anchor-coverage.mjs';
import { checkTree } from './json-schemas.mjs';
import { scanTemplates } from './keyboard-controls.mjs';
import { checkConvertedModule, listModuleFiles } from './module-gates.mjs';
import { typecheck, typecheckFiles } from './typecheck.mjs';

/**
 * Apply the regular build gates to modules and shell sources supplied to this build.
 * @param {string} appDir
 * @param {{ ids: readonly string[], converted: readonly string[],
 *   agentData: Awaited<ReturnType<import('./agent-data.mjs').collectAgentData>>,
 *   extensionSources: readonly string[] }} inputs
 */
export async function assertAdditionalModules(appDir, { ids, converted, agentData, extensionSources }) {
  const released = [...RELEASED_MODULES, ...ids];
  const findings = conversionDiff(appDir, converted, released);
  findings.push(...releaseDiff(agentData.modules, released));

  const exampleOwners = readExampleOwners(appDir, converted);
  for (const id of ids) {
    findings.push(...(await checkConvertedModule(appDir, id, { exampleOwners })).map(msg => `${id}: ${msg}`));
  }
  const entries = Object.fromEntries(ids.map(id => [id, agentData.modules[id]]));
  findings.push(...countHelpCoverage(appDir, entries, converted).missing);
  const helpAnchors = await countHelpAnchorCoverage(appDir, entries);
  findings.push(...helpAnchors.missing, ...countAnchorCoverage(appDir, entries).missing);
  findings.push(...checkExamples(appDir, converted), ...checkTree(appDir));

  // Public markup still uses the scope and exemptions of its own test suite.
  for (const { file, line, kind, element } of scanTemplates(join(appDir, 'js'))) {
    if (ids.some(id => file.startsWith(`modules/${id}/`))) findings.push(`${file}:${line}: ${kind} ${element}`);
  }
  const sources = new Set(extensionSources);
  for (const id of ids) {
    for (const file of listModuleFiles(appDir, id)) {
      if (file.endsWith('.js')) sources.add(`js/modules/${id}/${file}`);
    }
  }
  findings.push(...findSinks([...sources], file => readFileSync(join(appDir, file), 'utf8')));
  findings.push(...typecheck(typecheckFiles(appDir, ids)));
  if (findings.length) throw new Error(findings.join('\n'));
}
