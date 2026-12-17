// @ts-check
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @returns {import('astro').AstroIntegration} */
export function preloadPageModules() {
  /** @type {Map<string, string[]>} */
  const staticImports = new Map();

  return {
    name: 'preload-page-modules',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({
          vite: {
            plugins: [{
              name: 'page-client-imports',
              apply: 'build',
              applyToEnvironment: (environment) => environment.name === 'client',
              generateBundle: {
                order: 'post',
                handler(_options, bundle) {
                  for (const chunk of Object.values(bundle)) {
                    if (chunk.type === 'chunk') staticImports.set(chunk.fileName, chunk.imports);
                  }
                },
              },
            }],
          },
        });
      },
      'astro:build:done': async ({ dir }) => {
        const root = fileURLToPath(dir);
        const files = await readdir(root, { recursive: true, withFileTypes: true });
        const pages = files.filter((file) => file.isFile() && file.name.endsWith('.html'));

        await Promise.all(pages.map(async (page) => {
          const path = join(page.parentPath, page.name);
          const html = await readFile(path, 'utf8');
          const entries = new Set(
            Array.from(html.matchAll(/<script type="module" src="\/([^"]+)"/g), ([, src]) => src),
          );
          /** @type {Set<string>} */
          const imports = new Set();

          /** @param {string} file */
          function collect(file) {
            for (const dependency of staticImports.get(file) ?? []) {
              if (imports.has(dependency) || entries.has(dependency) || !staticImports.has(dependency)) continue;
              imports.add(dependency);
              collect(dependency);
            }
          }
          entries.forEach(collect);

          if (imports.size) {
            const links = Array.from(imports, (file) =>
              `<link rel="modulepreload" href="/${file}" fetchpriority="low">`,
            ).join('');
            await writeFile(path, html.replace('</head>', `${links}</head>`));
          }
        }));
      },
    },
  };
}
