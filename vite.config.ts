import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.resolve(ROOT_DIR, 'package.json'), 'utf-8')) as {
  version?: string;
};

/**
 * Rewrites `import { Icon } from 'lucide-react'` directly to `lucide-react/dist/esm/icons/<file>.js`
 * so Rollup/Vite skips parsing the 1,600+ icon barrel on every dev/production build.
 */
function lucideDirectImportsPlugin(): Plugin {
  const mjsBarrel = path.resolve(
    ROOT_DIR,
    'node_modules/lucide-react/dist/esm/lucide-react.mjs'
  );
  const jsBarrel = path.resolve(
    ROOT_DIR,
    'node_modules/lucide-react/dist/esm/lucide-react.js'
  );
  const barrelPath = fs.existsSync(mjsBarrel) ? mjsBarrel : jsBarrel;
  const iconMap = new Map<string, string>();
  if (fs.existsSync(barrelPath)) {
    const barrel = fs.readFileSync(barrelPath, 'utf-8');
    for (const m of barrel.matchAll(/export\s*\{([^}]+)\}\s*from\s*'(\.\/icons\/[^']+)';/g)) {
      const target = `lucide-react/dist/esm/${m[2].slice(2)}`;
      for (const part of m[1].split(',')) {
        const aliasMatch = /default\s+as\s+([A-Za-z0-9_]+)/.exec(part);
        if (aliasMatch) {
          iconMap.set(aliasMatch[1], target);
        }
      }
    }
  }

  return {
    name: 'kapsul-lucide-direct-imports',
    enforce: 'pre',
    transform(code, id) {
      if (iconMap.size === 0) return null;
      if (id.includes('node_modules') || !/\.[cm]?[jt]sx?$/.test(id)) return null;
      if (!code.includes('lucide-react')) return null;

      let changed = false;
      const rewritten = code.replace(
        /import\s+(type\s+)?\{([^}]+)\}\s*from\s*['"]lucide-react['"];?/g,
        (fullMatch, isTypeOnly: string | undefined, specifiers: string) => {
          if (isTypeOnly) return fullMatch;

          const directLines: string[] = [];
          const typeSpecs: string[] = [];
          const fallbackSpecs: string[] = [];

          for (const rawPart of specifiers.split(',')) {
            const part = rawPart.trim();
            if (!part) continue;
            if (part.startsWith('type ')) {
              typeSpecs.push(part.slice(5).trim());
              continue;
            }
            const asMatch = /^([A-Za-z0-9_]+)(?:\s+as\s+([A-Za-z0-9_]+))?$/.exec(part);
            if (asMatch && iconMap.has(asMatch[1])) {
              const localName = asMatch[2] || asMatch[1];
              directLines.push(`import ${localName} from '${iconMap.get(asMatch[1])}';`);
            } else {
              fallbackSpecs.push(part);
            }
          }

          if (directLines.length === 0) return fullMatch;
          changed = true;
          if (typeSpecs.length > 0) {
            directLines.push(`import type { ${typeSpecs.join(', ')} } from 'lucide-react';`);
          }
          if (fallbackSpecs.length > 0) {
            directLines.push(`import { ${fallbackSpecs.join(', ')} } from 'lucide-react';`);
          }
          return directLines.join('\n');
        }
      );

      return changed ? { code: rewritten, map: null } : null;
    },
  };
}

export default defineConfig({
  plugins: [lucideDirectImportsPlugin(), react()],
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version || '1.0.0'),
  },
  resolve: {
    alias: {
      '@': path.resolve(ROOT_DIR, 'src'),
      '@shared': path.resolve(ROOT_DIR, 'shared'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    reportCompressedSize: false,
  },
});
