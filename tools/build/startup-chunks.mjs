import { dirname, join, relative, resolve } from 'node:path';
import { rollup } from 'rollup';

const HASHED_NAME = /-[A-Z0-9]+\.min(?:\.js)?$/;

/**
 * Regroup esbuild's shared startup chunks while keeping its named app and
 * module entries. Rollup updates all imports and hashes in the same graph.
 * @param {string} appDir
 * @param {{ outputFiles: object[], metafile: object }} build
 * @param {{ in: string, out: string }[]} entryPoints
 * @param {Set<string>} startupOutputs paths relative to appDir
 * @returns {Promise<{ outputFiles: object[], metafile: object }>}
 */
export async function regroupStartupChunks(appDir, { outputFiles, metafile }, entryPoints, startupOutputs) {
  const jsDir = join(appDir, 'js');
  const files = new Map(outputFiles.map((file) => [file.path, file.text]));
  const names = new Set(entryPoints.map(({ out }) => out));
  const input = Object.fromEntries(Object.keys(metafile.outputs)
    .map((path) => [path.slice(3).replace(HASHED_NAME, ''), join(appDir, path)])
    .filter(([name]) => names.has(name)));
  const bundle = await rollup({
    input,
    preserveEntrySignatures: 'strict',
    plugins: [{
      name: 'esbuild-output',
      resolveId(source, importer) {
        const path = importer ? resolve(dirname(importer), source) : source;
        if (files.has(path)) return path;
      },
      load(id) {
        const code = files.get(id);
        const map = files.get(`${id}.map`);
        return { code: code.replace(/\n\/\/# sourceMappingURL=[^\n]*\n?$/, ''), map };
      },
    }],
  });
  try {
    const { output } = await bundle.generate({
      dir: jsDir,
      format: 'es',
      compact: true,
      sourcemap: true,
      hashCharacters: 'hex',
      entryFileNames: ({ name }) => name === 'app' ? 'app.min.js' : '[name]-[hash].min.js',
      chunkFileNames: ({ name }) => `chunks/${name.replace(HASHED_NAME, '')}-[hash].min.js`,
      onlyExplicitManualChunks: true,
      manualChunks: (id) => startupOutputs.has(relative(appDir, id)) ? 'startup' : undefined,
    });

    const outputs = {};
    const result = output.map((file) => {
      if (file.type === 'asset') return outputFile(join(jsDir, file.fileName), file.source);

      const inputs = Object.assign({}, ...Object.keys(file.modules)
        .map((id) => metafile.outputs[relative(appDir, id)].inputs));
      outputs[`js/${file.fileName}`] = {
        inputs,
        entryPoint: file.facadeModuleId
          ? metafile.outputs[relative(appDir, file.facadeModuleId)]?.entryPoint
          : undefined,
        imports: file.imports.map((path) => ({ path: `js/${path}`, kind: 'import-statement' })),
      };
      return outputFile(join(jsDir, file.fileName), file.code);
    });
    const notices = outputFiles.filter((file) => file.path.endsWith('.LEGAL.txt')).map((file) => file.text);
    if (notices.length) result.push(outputFile(join(jsDir, 'app.min.js.LEGAL.txt'), [...new Set(notices)].join('\n')));
    return { outputFiles: result, metafile: { ...metafile, outputs } };
  } finally {
    await bundle.close();
  }
}

function outputFile(path, text) {
  return { path, text, contents: new TextEncoder().encode(text) };
}
