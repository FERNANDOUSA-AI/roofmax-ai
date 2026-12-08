import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { dirname, resolve as pathResolve } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const cfShimURL = new URL('./cf-shim.mjs', import.meta.url).href;

const repoRoot = pathResolve(__dirname, '..', '..');
const nextServerURL = pathToFileURL(
  pathResolve(repoRoot, 'node_modules', 'vinext', 'dist', 'shims', 'server.js')
).href;

const SUFFIXES = ['.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.tsx', '/index.js'];

export async function resolve(specifier, context, next) {
  if (specifier === 'cloudflare:workers') {
    return { url: cfShimURL, shortCircuit: true };
  }

  if (specifier === 'next/server') {
    return { url: nextServerURL, shortCircuit: true };
  }

  try {
    return await next(specifier, context);
  } catch (err) {
    const isRelative = specifier.startsWith('./') || specifier.startsWith('../');
    const parentURL = context && context.parentURL;

    if (isRelative && parentURL) {
      const parentDir = dirname(fileURLToPath(parentURL));
      const base = pathResolve(parentDir, specifier);

      for (const suffix of SUFFIXES) {
        const candidate = base + suffix;
        if (existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }

    throw err;
  }
}