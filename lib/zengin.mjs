/**
 * zengin-code/source-data の data ディレクトリを読み、比べるための関数。
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SOURCE = {
    name: 'zengin-code/source-data',
    url: 'https://github.com/zengin-code/source-data',
    tarball: 'https://codeload.github.com/zengin-code/source-data/tar.gz/refs/heads/master',
    license: 'MIT',
    licenseUrl: 'https://github.com/zengin-code/source-data/blob/master/LICENSE',
    credit: 'zengin-code/source-data (MIT License, https://github.com/zengin-code/source-data)',
};

/** CSV の見出し（1 行 = 1 支店。支店の無い金融機関は支店の欄を空にした 1 行） */
export const CSV_HEADER = ['bank_code', 'branch_code', 'bank_name', 'bank_kana', 'branch_name', 'branch_kana'];

const text = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * data ディレクトリ（banks.json・branches/<金融機関コード>.json・updated_at）を読む。
 * 決まりに合わない行があれば止める（形が変わったのに読み損ねたまま出さないため）。
 */
export function readSource(dir) {
    const updatedAt = readFileSync(join(dir, 'updated_at'), 'utf8').trim();
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(updatedAt);
    if (!m) throw new Error(`updated_at が読めません: ${updatedAt}`);
    const version = `${m[1]}-${m[2]}-${m[3]}`;

    const rawBanks = JSON.parse(readFileSync(join(dir, 'banks.json'), 'utf8'));
    const banks = [];
    const branches = [];
    for (const [code, b] of Object.entries(rawBanks)) {
        if (!/^\d{4}$/.test(code) || b.code !== code) throw new Error(`金融機関コードがおかしい: ${code}`);
        if (!text(b.name) || !text(b.kana)) throw new Error(`金融機関の名前が空です: ${code}`);
        banks.push({ code, name: text(b.name), kana: text(b.kana), hira: text(b.hira), roma: text(b.roma) });

        const path = join(dir, 'branches', `${code}.json`);
        const raw = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
        for (const [branchCode, r] of Object.entries(raw)) {
            if (!/^\d{3}$/.test(branchCode) || r.code !== branchCode) throw new Error(`支店コードがおかしい: ${code}-${branchCode}`);
            if (!text(r.name)) throw new Error(`支店の名前が空です: ${code}-${branchCode}`);
            branches.push({ bankCode: code, code: branchCode, name: text(r.name), kana: text(r.kana), hira: text(r.hira), roma: text(r.roma) });
        }
    }
    banks.sort((a, b) => a.code.localeCompare(b.code));
    branches.sort((a, b) => a.bankCode.localeCompare(b.bankCode) || a.code.localeCompare(b.code));

    return { version, banks, branches };
}

/** 6 列の CSV の行にする（リポジトリに置いて、移り変わりを差分で追えるように） */
export function toCsvRows({ banks, branches }) {
    const byBank = new Map();
    for (const br of branches) {
        if (!byBank.has(br.bankCode)) byBank.set(br.bankCode, []);
        byBank.get(br.bankCode).push(br);
    }
    const rows = [];
    for (const b of banks) {
        const list = byBank.get(b.code) ?? [];
        if (list.length === 0) rows.push([b.code, '', b.name, b.kana, '', '']);
        for (const br of list) rows.push([b.code, br.code, b.name, b.kana, br.name, br.kana]);
    }
    return rows;
}

const quote = (v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

export function toCsv(data) {
    return `${[CSV_HEADER, ...toCsvRows(data)].map((r) => r.map(quote).join(',')).join('\n')}\n`;
}

/** toCsv で書いた CSV を読む（引用符の中の , と "" だけ扱えればよい） */
export function parseCsv(csv) {
    const rows = [];
    for (const line of csv.split('\n')) {
        if (line === '') continue;
        const cells = [];
        let cur = '';
        let quoted = false;
        for (let i = 0; i < line.length; i++) {
            const c = line[i];
            if (quoted) {
                if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
                else if (c === '"') quoted = false;
                else cur += c;
            } else if (c === '"') quoted = true;
            else if (c === ',') { cells.push(cur); cur = ''; }
            else cur += c;
        }
        cells.push(cur);
        rows.push(cells);
    }
    if (rows.shift()?.join(',') !== CSV_HEADER.join(',')) throw new Error('CSV の見出しが違います');
    return rows;
}

export function digest(rows) {
    return createHash('sha256').update(rows.map((r) => r.join('\t')).join('\n')).digest('hex');
}

/**
 * 前回（CSV の行）と今回を比べる。
 * 大きく減ったときは errors に入れる（元データの形が変わって読み損ねたときに出さないため）。
 */
export function compare(previousRows, nextRows) {
    const notes = [];
    const errors = [];
    if (!previousRows) return { notes: ['前回のデータがありません（初回）'], errors };

    const banksOf = (rows) => new Map(rows.map((r) => [r[0], r[2]]));
    const branchesOf = (rows) => new Map(rows.filter((r) => r[1] !== '').map((r) => [`${r[0]}-${r[1]}`, r[4]]));
    const pb = banksOf(previousRows);
    const nb = banksOf(nextRows);
    const pr = branchesOf(previousRows);
    const nr = branchesOf(nextRows);

    const count = (from, to) => {
        let added = 0;
        let removed = 0;
        let renamed = 0;
        for (const [k, v] of to) {
            if (!from.has(k)) added++;
            else if (from.get(k) !== v) renamed++;
        }
        for (const k of from.keys()) if (!to.has(k)) removed++;
        return { added, removed, renamed };
    };
    const b = count(pb, nb);
    const r = count(pr, nr);
    notes.push(`金融機関 ${nb.size}（前回 ${pb.size}）: 追加 ${b.added}・廃止 ${b.removed}・名前の変更 ${b.renamed}`);
    notes.push(`支店 ${nr.size}（前回 ${pr.size}）: 追加 ${r.added}・廃止 ${r.removed}・名前の変更 ${r.renamed}`);

    if (b.removed > Math.max(20, pb.size * 0.05)) errors.push(`金融機関が ${b.removed} 件なくなりました（多すぎます）`);
    if (r.removed > Math.max(300, pr.size * 0.05)) errors.push(`支店が ${r.removed} 件なくなりました（多すぎます）`);
    for (const code of ['0001', '0005', '0009', '9900']) {
        if (pb.has(code) && !nb.has(code)) errors.push(`主な金融機関 ${code} がなくなりました`);
    }

    return { notes, errors };
}
