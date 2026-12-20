import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { compare, digest, parseCsv, readSource, toCsv } from '../lib/zengin.mjs';

const fixture = fileURLToPath(new URL('./fixture/data', import.meta.url));
const root = fileURLToPath(new URL('..', import.meta.url));

test('data ディレクトリを読む（金融機関に無い支店のファイルは使わない）', () => {
    const d = readSource(fixture);
    assert.equal(d.version, '2026-12-07');
    assert.deepEqual(d.banks.map((b) => b.code), ['0001', '9999']);
    assert.deepEqual(d.branches.map((b) => `${b.bankCode}-${b.code}`), ['0001-001', '0001-004']);
});

test('CSV に書いて読み戻すと同じ（, を含む名前・支店の無い金融機関も）', () => {
    const csv = toCsv(readSource(fixture));
    const rows = parseCsv(csv);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[2], ['9999', '', 'テスト,銀行', 'テスト', '', '']);
    assert.equal(digest(rows), digest(parseCsv(csv)));
});

test('大きく減ったら止める', () => {
    const prev = [];
    for (let i = 0; i < 1000; i++) prev.push(['0001', String(i).padStart(3, '0'), 'みずほ', 'ミズホ', `支店${i}`, 'シテン']);
    assert.equal(compare(prev, prev).errors.length, 0);
    assert.equal(compare(prev, prev.slice(0, 990)).errors.length, 0);
    assert.ok(compare(prev, prev.slice(0, 600)).errors.length > 0);
    assert.ok(compare(prev, [['0005', '001', 'a', 'a', 'b', 'b']]).errors.some((e) => e.includes('0001')));
});

test('SQLite3 を作る', () => {
    const out = mkdtempSync(join(tmpdir(), 'bank-'));
    try {
        execFileSync(process.execPath, ['build.mjs', '--from', fixture, '--out', out], { cwd: root });
        const db = new DatabaseSync(join(out, 'jp_bank_code.db'), { readOnly: true });
        assert.equal(db.prepare("SELECT value FROM meta WHERE key = 'version'").get().value, '2026-12-07');
        assert.equal(db.prepare('SELECT name FROM branches WHERE bank_code = ? AND code = ?').get('0001', '004').name, '丸の内中央');
        assert.equal(db.prepare('SELECT count(*) AS n FROM banks').get().n, 2);
        db.close();
        assert.match(readFileSync(join(out, 'SHA256SUMS'), 'utf8'), /jp_bank_code\.db\n/);
    } finally {
        rmSync(out, { recursive: true, force: true });
    }
});
