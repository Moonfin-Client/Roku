import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import bsc from 'brighterscript';
import brs from 'brs-node';
import sceneGraph from 'brs-node/bin/brs-sg.node.js';
import bslib from '@rokucommunity/bslib';

brs.registerExtension(() => new sceneGraph.BrightScriptExtension());

// Lays each look's preset tree out against the bar it names, with MediaBar's own nodes built from
// its XML and its own layout code pulled from its files
const pick = (text, name) => {
    const found = text.match(new RegExp(`^(?:function|sub) ${name}\\([^]*?^end (?:function|sub)`, 'm'));
    assert.ok(found, `Missing production function ${name}`);
    return found[0];
};
const brsString = (text) => '"' + text.replaceAll('"', '""') + '"';

// The nodes MediaBar.xml declares, as code, each kept on m under its id since findNode finds
// nothing here. Its own components become groups with the fields the layout code sets, and anything
// that can't run here is left out with what it holds.
const xml = await readFile('components/home/MediaBar.xml', 'utf8');
const body = xml.slice(xml.indexOf('<children>') + '<children>'.length, xml.indexOf('</children>')).replace(/<!--[^]*?-->/g, '');
const stand = {
    MediaBarNewReleaseLabel: [['labelHeight', 'float']],
    RatingsRow: [['labelFont', 'string'], ['labelColor', 'string'], ['iconHeight', 'integer'], ['ratingSpacing', 'integer']],
    ScreenMask: [['maskUri', 'string'], ['size', 'array']],
};
const drawn = new Set(['Group', 'Poster', 'Label', 'Rectangle', 'LayoutGroup', ...Object.keys(stand)]);
let nodes = 'sub makeMediaBarNodes(root as object)\n    n0 = root\n';
let depth = 0;
let skipFrom = -1;
for (const [, closing, tag, attrs, selfClosing] of body.matchAll(/<(\/?)(\w+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>/g)) {
    if (closing) {
        depth--;
        if (skipFrom === depth) skipFrom = -1;
        continue;
    }
    if (skipFrom < 0 && !drawn.has(tag) && !selfClosing) skipFrom = depth;
    if (skipFrom < 0 && drawn.has(tag)) {
        const node = `n${depth + 1}`;
        nodes += `    ${node} = n${depth}.createChild("${stand[tag] ? 'Group' : tag}")\n`;
        for (const [name, kind] of stand[tag] ?? []) nodes += `    ${node}.addField("${name}", "${kind}", false)\n`;
        for (const [, name, value] of attrs.matchAll(/([\w:]+)="([^"]*)"/g)) {
            if (name === 'id') nodes += `    m[${brsString(value)}] = ${node}\n`;
            const literal = /^(\[.*\]|true|false|-?\d+(\.\d+)?)$/.test(value) ? value : brsString(value);
            nodes += `    ${node}.${name} = ${literal}\n`;
        }
    }
    if (!selfClosing) depth++;
}
nodes += 'end sub\n';

const misc = await readFile('source/utils/misc.bs', 'utf8');
const bar = await readFile('components/home/MediaBar.bs', 'utf8');
const tree = await readFile('components/home/mediaBarTree.bs', 'utf8');
let source = 'namespace bslib\n' + bslib.source + '\nend namespace\n';
source += '\n' + pick(misc, 'isValid');
source += '\n' + (await readFile('source/utils/screenLayout.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + bar.match(/^const \w+ = .+$/gm).join('\n');
for (const name of ['layoutFeatured', 'featuredLogoAt', 'featuredEdge', 'showFeaturedLogo', 'createIndicatorDots', 'updateIndicatorDots', 'updateDotsBackgroundSize', 'updateInfoBackgroundSize', 'layoutMakd', 'makdColumnLeft', 'layoutMakdLogo', 'updateMakdDots', 'showAyaLogo', 'layoutAyaRelease', 'updateAyaIndicators', 'layoutBannerCard', 'layoutBannerContent', 'updateBannerDots']) {
    source += '\n' + pick(bar, name);
}
source += '\n' + tree.replace(/^import .*$/gm, '');
source += '\n' + nodes;
const looks = [];
for (const look of ['moonfin', 'makd', 'aya', 'banner']) {
    const theme = JSON.parse(await readFile(`test/fixtures/themes/good/looks_${look}.theme.json`, 'utf8'));
    looks.push(`        ${look}: ${brsString(JSON.stringify(theme.screens.mediaBar.global))}`);
}
source += `\nfunction lookFixtures() as object\n    return {\n${looks.join(',\n')}\n    }\nend function\n`;
source += '\n' + await readFile('test/media-bar-looks.bs', 'utf8');

const directory = await mkdtemp(path.join(tmpdir(), 'moonfin-looks-'));
const program = new bsc.Program({ rootDir: directory, sourceMap: false });
try {
    const input = path.join(directory, 'test.bs');
    const file = program.setFile({ src: input, dest: 'source/test.bs' }, source);
    assert.equal(file.getDiagnostics().length, 0, 'Test source must parse');
    program.validate();
    const { code } = await program.getTranspiledFileContents(input);
    const output = path.join(directory, 'test.brs');
    await writeFile(output, code);
    let stdout = '';
    let stderr = '';
    brs.registerCallback(message => {
        if (typeof message !== 'string') return;
        const comma = message.indexOf(',');
        const [kind, text] = [message.slice(0, comma), message.slice(comma + 1)];
        if (kind === 'print') stdout += text;
        else if (kind === 'warning' || kind === 'error') stderr += text;
    });
    const payload = await brs.createPayloadFromFiles([path.basename(output)], brs.DefaultDeviceInfo, new Map(), directory);
    const result = await brs.executeFile(payload).catch(error => { throw new Error(stderr + stdout, { cause: error }); });
    assert.equal(result.exitReason, brs.AppExitReason.UserNav, stderr + stdout);
    assert.equal(stderr, '', stderr);
    assert.doesNotMatch(stdout, /FAIL:/, stdout);
    assert.match(stdout, /PASS: media bar looks/, stdout);
    process.stdout.write(stdout);
} finally {
    program.dispose();
    await rm(directory, { recursive: true, force: true });
}
