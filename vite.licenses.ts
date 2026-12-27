import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Plugin } from 'vite';

type Package = { name: string; version: string; license?: string; dir: string };

const inNodeModules = (file: string) => /[\\/]node_modules[\\/]/.test(file);

/** The package a file belongs to: a package.json with no name and version only sets a module type. */
function packageOf(file: string): Package | null {
  for (let dir = dirname(file); inNodeModules(join(dir, '/')); dir = dirname(dir)) {
    const manifest = join(dir, 'package.json');
    if (!existsSync(manifest)) continue;
    const { name, version, license } = JSON.parse(readFileSync(manifest, 'utf8'));
    if (name && version) return { name, version, license, dir };
  }
  return null;
}

/** The license files of a package, or the license section of its README when it has none. */
function licenseText(dir: string): string {
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
  const read = (name: string) => readFileSync(join(dir, name), 'utf8').trim();
  const files = names.filter((name) => /^(licen[sc]e|copying|notice|third.?party)/i.test(name));
  if (files.length > 0) return files.map(read).join('\n\n');
  const readme = names.find((name) => /^readme/i.test(name));
  const section = readme && /^#+ *licen[sc]e *\n([^]*?)(?=^#|$(?![^]))/im.exec(read(readme));
  return section ? section[1].trim() : '';
}

/** The packages a stylesheet imports. Tailwind inlines them: they are no module of the bundle. */
function importedBy(stylesheet: string, root: string): string[] {
  const imports = readFileSync(stylesheet, 'utf8').matchAll(
    /^@import ['"]((?:@[^/'"]+\/)?[^./'"][^/'"]*)/gm
  );
  return [...imports].map(([, name]) => join(root, 'node_modules', name, 'package.json'));
}

/**
 * Writes licenses.txt beside the bundle: each package in it, with its license. Vite's own
 * `build.license` reads the JavaScript modules only, so it leaves out the fonts and the packages
 * the stylesheet brings, and it gives no text for a package that has it in its README.
 */
export function licenses(): Plugin {
  let root = '';
  return {
    name: 'bbui-licenses',
    apply: 'build',
    configResolved(config) {
      root = config.root;
    },
    generateBundle(_, bundle) {
      const files = Object.values(bundle)
        .flatMap((output) =>
          output.type === 'chunk'
            ? output.moduleIds.filter((id) => !id.startsWith('\0'))
            : output.originalFileNames
        )
        .map((file) => resolve(root, file.replace(/\?.*$/, '')));
      const styles = files.filter((file) => file.endsWith('.css') && !inNodeModules(file));

      const packages = new Map<string, Package>();
      for (const file of [...files, ...styles.flatMap((file) => importedBy(file, root))]) {
        const found = packageOf(file);
        if (found) packages.set(`${found.name} - ${found.version}`, found);
      }
      const sections = [...packages.keys()].sort().map((title) => {
        const { license, dir } = packages.get(title)!;
        return `## ${title}${license ? ` (${license})` : ''}\n\n${licenseText(dir)}\n`;
      });
      this.emitFile({
        type: 'asset',
        fileName: 'licenses.txt',
        source: `# Licenses\n\nThis build includes the packages below, each under its own license.\n\n${sections.join('\n')}`,
      });
    },
  };
}
