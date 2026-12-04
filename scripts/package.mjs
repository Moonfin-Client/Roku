// Zips the transpiled channel. bsc would leave this to roku-deploy, which stores images as they are
// and only lightly deflates the rest, and that puts the store package over its 4 MB cap.
import { readdir, readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import JSZip from 'jszip';
import { ninePatchHd, smallestPng } from './ninePatchHd.mjs';

const stagingDir = 'build/staging';
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const outFile = `out/Moonfin_Roku_v${version}.zip`;

// Comment lines go blank rather than away, so line numbers in a crash log still match the staged code
function trimScript(text) {
    return text.split('\n').map((line) => {
        const code = line.trimStart();
        return /^('|rem\b)/i.test(code) ? '' : code;
    }).join('\n');
}

// Translator notes are only read on Weblate. A message left untranslated, or translated to its own
// source, can go too, since tr hands back the source when nothing matches.
function trimTranslations(text) {
    return text
        .replace(/^[ \t]*<extracomment>.*<\/extracomment>\n/gm, '')
        .split('\n').map((line) => line.trimStart()).join('\n')
        .replace(/<message>\n<source>(.*)<\/source>\n<translation(?: type="unfinished")?>(?:\1)?<\/translation>\n<\/message>\n/g, '');
}

// Inline script keeps its lines, since a crash log counts them
function trimMarkup(text) {
    if (text.includes('<![CDATA[')) return text;
    return text.replace(/<!--[^]*?-->/g, '').replace(scriptTag, (tag, uri) => (emptyScripts.has(uri) ? '' : tag))
        .split('\n').map((line) => line.trim()).filter((line) => line !== '').join('\n');
}

// GetCurrentLocale only ever returns these, so any other locale folder can never load on a Roku
const deviceLocales = new Set(['en_US', 'en_GB', 'en_CA', 'en_AU', 'fr_CA', 'es_ES', 'es_MX', 'de_DE', 'it_IT', 'pt_BR']);

const zip = new JSZip();
const entries = await readdir(stagingDir, { recursive: true, withFileTypes: true });
const files = entries.filter((entry) => entry.isFile())
    .map((entry) => path.relative(stagingDir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .filter((file) => !file.startsWith('locale/') || deviceLocales.has(file.split('/')[1]))
    .sort();

// bsc leaves a script empty when its file only holds enums or consts. It's left out, and so are the
// tags that load it, unless markup with inline script names it, since that markup keeps its lines.
const scriptTag = /<script [^>]*uri="([^"]+)"[^>]*\/>/g;
const emptyScripts = new Set();
for (const file of files) {
    if (file.endsWith('.brs') && (await stat(path.join(stagingDir, file))).size === 0) emptyScripts.add(`pkg:/${file}`);
}
for (const file of files.filter((name) => name.endsWith('.xml'))) {
    const text = await readFile(path.join(stagingDir, file), 'utf8');
    if (text.includes('<![CDATA[')) for (const [, uri] of text.matchAll(scriptTag)) emptyScripts.delete(uri);
}

// Every 9-patch ships as name.fhd.9.png and a 720p name.hd.9.png, and its references gain the
// placeholder the manifest's uri_resolution_autosub swaps for the device's UI resolution
const resolutionAware = (text) => text.replaceAll('.9.png', () => '.$$RES$$.9.png');

// Art that deflate can't shrink is stored as it is, which saves the few bytes deflate adds to it
function addFile(name, data) {
    const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    const compression = deflateRawSync(bytes, { level: 9 }).length < bytes.length ? 'DEFLATE' : 'STORE';
    zip.file(name, bytes, { createFolders: false, compression });
}

for (const file of files) {
    if (emptyScripts.has(`pkg:/${file}`)) continue;
    let data = await readFile(path.join(stagingDir, file));
    if (file.endsWith('.brs')) data = resolutionAware(trimScript(data.toString('utf8')));
    else if (file.endsWith('.ts')) data = trimTranslations(data.toString('utf8'));
    else if (file.endsWith('.xml')) data = resolutionAware(trimMarkup(data.toString('utf8')));
    else if (file.endsWith('.json')) data = JSON.stringify(JSON.parse(data.toString('utf8')));
    else if (file === 'manifest') data = `${data.toString('utf8').trimEnd()}\nuri_resolution_autosub=$$RES$$,hd,hd,fhd\n`;
    else if (file.endsWith('.9.png')) {
        addFile(file.replace(/\.9\.png$/, '.hd.9.png'), ninePatchHd(data));
        addFile(file.replace(/\.9\.png$/, '.fhd.9.png'), smallestPng(data));
        continue;
    }
    addFile(file, data);
}

await mkdir(path.dirname(outFile), { recursive: true });
await writeFile(outFile, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } }));
process.stdout.write(`${outFile} (${files.length} files)\n`);
