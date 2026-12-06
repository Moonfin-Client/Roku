import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const lrelease = process.env.LRELEASE || 'lrelease';
const version = spawnSync(lrelease, ['-version'], { encoding: 'utf8' });
if (version.status !== 0 || !/^lrelease version 6\./m.test(version.stdout)) {
    console.error('Set LRELEASE to the path to the Qt 6 lrelease executable.');
    process.exit(1);
}

const locales = (await readdir('locale', { withFileTypes: true })).filter((entry) => entry.isDirectory());
if (!locales.length) throw new Error('No translation catalogs found under locale/');

// Qt 6 rejects Roku's legacy header element. Keep its line for diagnostics.
const codecHeader = /^(<TS\b[^>]*>[ \t]*\r?\n)[ \t]*<defaultcodec>UTF-8<\/defaultcodec>[ \t]*(?=\r?$)/m;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const scratch = await mkdtemp(path.join(tmpdir(), 'moonfin-translations-'));
try {
    for (const locale of locales) {
        const source = path.join('locale', locale.name, 'translations.ts');
        const copy = path.join(scratch, locale.name + '.ts');
        console.log('Checking', source);
        const xml = utf8.decode(await readFile(source));
        await writeFile(copy, xml.replace(codecHeader, '$1'));
        const result = spawnSync(lrelease, [copy], { stdio: 'inherit' });
        if (result.error) throw result.error;
        if (result.status !== 0) process.exitCode = 1;
    }
} finally {
    await rm(scratch, { recursive: true, force: true });
}
