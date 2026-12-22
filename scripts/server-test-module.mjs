import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// As in puzzle.test.mjs, run real server TypeScript with local, per-test dependencies.
export function serverModule(name, stubs, env = {}, log = console) {
  const filename = path.resolve('src/lib', name + '.ts');
  const source = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const nativeRequire = createRequire(filename);
  const exports = {};
  const require = (key) => {
    if (Object.hasOwn(stubs, key)) return stubs[key];
    if (key === 'server-only') return {};
    if (key.startsWith('./') && !path.extname(key)) return serverModule(key, stubs, env, log);
    return nativeRequire(key);
  };
  runInNewContext(source, { exports, require, console: log, Date, URL, URLSearchParams, process: { env, cwd: process.cwd } }, { filename });
  return exports;
}
