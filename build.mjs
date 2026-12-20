#!/usr/bin/env node
/**
 * zengin-code/source-data から、金融機関・支店のコードの SQLite3 を作る。
 *
 *   node build.mjs                 # zengin-code/source-data の最新を取ってきて dist/ に出す
 *   node build.mjs --from <dir>    # 手元の data ディレクトリ（banks.json・branches/・updated_at）から作る
 *   node build.mjs --out <dir>     # 出す先（既定 dist/）
 *
 * 出すもの
 *   jp_bank_code.db    金融機関と支店（SQLite3）
 *   jp_bank_code.csv   同じ中身の CSV（1 行 = 1 支店）
 *   SHA256SUMS         上の 2 つの SHA-256
 *
 * Node.js 22.5 以上（node:sqlite を使う）。依存ライブラリは無い。取ってくるときは tar を使う。
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { SOURCE, readSource, toCsv } from './lib/zengin.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
};
const outDir = option('--out') ?? join(here, 'dist');

// 1. 元データ
let fromDir = option('--from');
let work = null;
let commit = '';
if (!fromDir) {
    work = await mkdtemp(join(tmpdir(), 'zengin-'));
    const res = await fetch(SOURCE.tarball, { headers: { 'User-Agent': 'jp-bank-code-db' } });
    if (!res.ok) throw new Error(`取ってこられません: ${SOURCE.tarball} (${res.status})`);
    await writeFile(join(work, 'source.tar.gz'), Buffer.from(await res.arrayBuffer()));
    execFileSync('tar', ['-xzf', join(work, 'source.tar.gz'), '-C', work, '--strip-components=1']);
    fromDir = join(work, 'data');
    commit = await latestCommit();
}
const data = readSource(fromDir);
if (data.banks.length < 1) throw new Error('金融機関がありません');

// 2. 書き出す
await mkdir(outDir, { recursive: true });
const generatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const dbPath = join(outDir, 'jp_bank_code.db');
await rm(dbPath, { force: true });
writeDatabase(dbPath, data, { generatedAt, commit });
await writeFile(join(outDir, 'jp_bank_code.csv'), toCsv(data));

const sums = [];
for (const name of ['jp_bank_code.db', 'jp_bank_code.csv']) {
    const hash = createHash('sha256').update(await readFile(join(outDir, name))).digest('hex');
    sums.push(`${hash}  ${name}`);
}
await writeFile(join(outDir, 'SHA256SUMS'), `${sums.join('\n')}\n`);
await writeFile(join(outDir, 'VERSION'), `${data.version}\n`);
if (work) await rm(work, { recursive: true, force: true });

console.log(`版 ${data.version}: 金融機関 ${data.banks.length}・支店 ${data.branches.length}`);

async function latestCommit() {
    try {
        const res = await fetch('https://api.github.com/repos/zengin-code/source-data/commits/master', {
            headers: { 'User-Agent': 'jp-bank-code-db', Accept: 'application/vnd.github.sha' },
        });
        return res.ok ? (await res.text()).trim() : '';
    } catch {
        return '';
    }
}

function writeDatabase(path, d, info) {
    const db = new DatabaseSync(path);
    db.exec(`
        PRAGMA journal_mode = OFF;
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
        CREATE TABLE banks (
            code TEXT PRIMARY KEY, name TEXT NOT NULL, kana TEXT NOT NULL, hira TEXT NOT NULL, roma TEXT NOT NULL
        ) WITHOUT ROWID;
        CREATE TABLE branches (
            bank_code TEXT NOT NULL REFERENCES banks (code), code TEXT NOT NULL,
            name TEXT NOT NULL, kana TEXT NOT NULL, hira TEXT NOT NULL, roma TEXT NOT NULL,
            PRIMARY KEY (bank_code, code)
        ) WITHOUT ROWID;
        CREATE INDEX banks_kana ON banks (kana);
        CREATE INDEX branches_kana ON branches (bank_code, kana);
    `);
    db.exec('BEGIN');
    const meta = db.prepare('INSERT INTO meta VALUES (?, ?)');
    for (const [k, v] of Object.entries({
        format: '1', version: d.version, generated_at: info.generatedAt, source: SOURCE.url, source_commit: info.commit,
        license: SOURCE.license, license_url: SOURCE.licenseUrl, credit: SOURCE.credit,
        banks: String(d.banks.length), branches: String(d.branches.length),
    })) meta.run(k, v);
    const bank = db.prepare('INSERT INTO banks VALUES (?, ?, ?, ?, ?)');
    for (const b of d.banks) bank.run(b.code, b.name, b.kana, b.hira, b.roma);
    const branch = db.prepare('INSERT INTO branches VALUES (?, ?, ?, ?, ?, ?)');
    for (const b of d.branches) branch.run(b.bankCode, b.code, b.name, b.kana, b.hira, b.roma);
    db.exec('COMMIT');
    db.exec('VACUUM');
    db.close();
}
