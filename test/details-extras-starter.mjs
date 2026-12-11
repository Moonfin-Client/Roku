import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import bsc from 'brighterscript';
import brs from 'brs-node';
import bslib from '@rokucommunity/bslib';

// Runs the details extras starter and card image rules on their own, with the production
// functions pulled from their files and only the server image URL stubbed.
const pick = (text, name) => {
    const found = text.match(new RegExp(`^(?:function|sub) ${name}\\([^]*?^end (?:function|sub)`, 'mi'));
    assert.ok(found, `Missing production function ${name}`);
    return found[0];
};
const misc = await readFile('source/utils/misc.bs', 'utf8');
const host = await readFile('components/details/detailExtrasTaskHost.bs', 'utf8');
let source = 'namespace bslib\n' + bslib.source + '\nend namespace\n';
for (const name of ['isValid', 'isValidAndNotEmpty', 'chainLookup', 'chainLookupReturn', 'toString', 'isAllValid', 'isStringEqual', 'inArray']) source += '\n' + pick(misc, name);
source += '\n' + pick(host, 'extrasTaskFields');
source += '\n' + pick(await readFile('components/details/detailSeasonExtrasHost.bs', 'utf8'), 'upNextSeasonNumber');
const picker = (await readFile('source/utils/screenPicker.bs', 'utf8')).match(/^    function SeerrItemType\([^]*?^    end function/m);
assert.ok(picker, 'Missing production function screenPicker.SeerrItemType');
source += '\nnamespace screenPicker\n' + picker[0] + '\nend namespace\n';
source += '\n' + (await readFile('source/utils/detailImages.bs', 'utf8')).replace(/^import .*$/gm, '');
source += '\n' + await readFile('test/details-extras-starter.bs', 'utf8');

const directory = await mkdtemp(path.join(tmpdir(), 'moonfin-extras-'));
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
    assert.match(stdout, /PASS: details extras starter/, stdout);
    process.stdout.write(stdout);
} finally {
    program.dispose();
    await rm(directory, { recursive: true, force: true });
}
