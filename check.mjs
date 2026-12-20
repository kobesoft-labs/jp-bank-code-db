#!/usr/bin/env node
/**
 * できたデータ（dist/）を確かめ、前回（リポジトリに置いてある jp_bank_code.csv）と比べる。
 *
 *   node check.mjs                          # dist/ と ./jp_bank_code.csv を比べる
 *   node check.mjs --allow-large-change     # 大きく減っても止めない（中身を目で見たあとに）
 *
 * - SHA256SUMS がファイルと合わないとき、DB と CSV の件数が合わないときは失敗する
 * - 前回から金融機関・支店が大きく減ったときは失敗する
 * - 中身が前回と同じかどうかを GitHub Actions の出力 changed=true|false に書く
 */
import { appendFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { compare, digest, parseCsv } from './lib/zengin.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, 'dist');
const previousPath = join(here, 'jp_bank_code.csv');
const allowLargeChange = process.argv.includes('--allow-large-change');

let failed = false;
const fail = (message) => {
    console.error(`✗ ${message}`);
    failed = true;
};

for (const line of (await readFile(join(dist, 'SHA256SUMS'), 'utf8')).trim().split('\n')) {
    const [hash, name] = line.split(/\s+/);
    const actual = createHash('sha256').update(await readFile(join(dist, name))).digest('hex');
    if (actual !== hash) fail(`SHA256SUMS が ${name} と合いません`);
}

const next = parseCsv(await readFile(join(dist, 'jp_bank_code.csv'), 'utf8'));
const previous = existsSync(previousPath) ? parseCsv(await readFile(previousPath, 'utf8')) : null;

const db = new DatabaseSync(join(dist, 'jp_bank_code.db'), { readOnly: true });
const version = db.prepare("SELECT value FROM meta WHERE key = 'version'").get().value;
const banks = db.prepare('SELECT count(*) AS n FROM banks').get().n;
const branches = db.prepare('SELECT count(*) AS n FROM branches').get().n;
const orphans = db.prepare('SELECT count(*) AS n FROM branches WHERE bank_code NOT IN (SELECT code FROM banks)').get().n;
db.close();
if (banks !== new Set(next.map((r) => r[0])).size) fail('DB と CSV で金融機関の数が合いません');
if (branches !== next.filter((r) => r[1] !== '').length) fail('DB と CSV で支店の数が合いません');
if (orphans > 0) fail(`金融機関の無い支店が ${orphans} 件あります`);

const { errors, notes } = compare(previous, next);
for (const n of notes) console.log(`- ${n}`);
for (const e of errors) {
    if (allowLargeChange) console.warn(`! ${e}（--allow-large-change のため続ける）`);
    else fail(e);
}

const changed = previous === null || digest(previous) !== digest(next);
console.log(changed ? `中身が変わりました（版 ${version}）` : '中身は前回と同じです');

if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\nversion=${version}\n`);
}

if (failed) process.exit(1);
