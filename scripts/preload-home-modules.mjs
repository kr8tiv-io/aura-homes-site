// @ts-check
import { readFile, writeFile } from 'node:fs/promises';

/** @returns {import('astro').AstroIntegration} */
export function preloadHomeModules() {
  /** @type {Map<string, string[]>} */
  const staticImports = new Map();

  return {
    name: 'preload-home-modules',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({
          vite: {
            plugins: [{
              name: 'home-client-imports',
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
        const homepage = new URL('index.html', dir);
        const html = await readFile(homepage, 'utf8');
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
          await writeFile(homepage, html.replace('</head>', `${links}</head>`));
        }
      },
    },
  };
}
