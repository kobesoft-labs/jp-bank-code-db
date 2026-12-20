# jp-bank-code-db

日本の金融機関コード（4 桁）と支店コード（3 桁）、いわゆる全銀コードを
SQLite3 にして配っています。振込先の入力欄の候補や、全銀フォーマットの振込ファイル作りに使えます。

元データは [zengin-code/source-data](https://github.com/zengin-code/source-data)（MIT License）です。
毎日自動で確かめ、元データが更新されていればリリースし直します（[GitHub Actions](.github/workflows/update-db.yml)）。

- **`jp_bank_code.db`**（SQLite3、約 2.8MB）: 金融機関と支店の表
- **`jp_bank_code.csv`**（約 2MB）: 同じ中身の CSV。1 行 = 1 支店（支店の無い金融機関は支店の欄が空の 1 行）

## ダウンロード

以下の URL から常に最新版を取得できます（[Releases](https://github.com/kobesoft-labs/jp-bank-code-db/releases)）。

```
https://github.com/kobesoft-labs/jp-bank-code-db/releases/latest/download/jp_bank_code.db
https://github.com/kobesoft-labs/jp-bank-code-db/releases/latest/download/jp_bank_code.csv
https://github.com/kobesoft-labs/jp-bank-code-db/releases/latest/download/SHA256SUMS
```

```bash
curl -L -O https://github.com/kobesoft-labs/jp-bank-code-db/releases/latest/download/jp_bank_code.db
curl -L -O https://github.com/kobesoft-labs/jp-bank-code-db/releases/latest/download/SHA256SUMS
shasum -a 256 -c SHA256SUMS --ignore-missing
```

最新の `jp_bank_code.csv` はリポジトリにも置いてあり（[`jp_bank_code.csv`](jp_bank_code.csv)）、
コミットの履歴で統廃合などの移り変わりを追えます。

## jp_bank_code.db の形

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- version（元データの日付 YYYY-MM-DD）, generated_at, source, source_commit,
-- license, license_url, credit, banks（件数）, branches（件数）

CREATE TABLE banks (
    code TEXT PRIMARY KEY,   -- 金融機関コード（4 桁）
    name TEXT NOT NULL,      -- 名前（「銀行」などは付かない。例: みずほ）
    kana TEXT NOT NULL,      -- 半角ではなく全角のカナ（全銀の決まりどおり小さい字は無い）
    hira TEXT NOT NULL,      -- ひらがな
    roma TEXT NOT NULL       -- ローマ字
);

CREATE TABLE branches (
    bank_code TEXT NOT NULL, -- 金融機関コード
    code TEXT NOT NULL,      -- 支店コード（3 桁）
    name TEXT NOT NULL, kana TEXT NOT NULL, hira TEXT NOT NULL, roma TEXT NOT NULL,
    PRIMARY KEY (bank_code, code)
);
```

```bash
sqlite3 jp_bank_code.db "SELECT b.name, r.code, r.name FROM branches r JOIN banks b ON b.code = r.bank_code WHERE b.code = '0001' LIMIT 3"
```

## 自分で作る

Node.js 22.5 以上（`node:sqlite` を使います）と `tar` があれば、依存ライブラリなしで作れます。

```bash
node build.mjs                 # 元データの最新を取ってきて dist/ に出す
node build.mjs --from <dir>    # 手元の zengin-code/source-data の data ディレクトリから作る
node check.mjs                 # dist/ をリポジトリの jp_bank_code.csv と比べる
node --test test/*.test.mjs
```

`check.mjs` は、前回より金融機関・支店が大きく減ったときに止めます（元データの形が変わって
読み損ねたまま配らないため）。

## ライセンス

このリポジトリのコードは [MIT License](LICENSE) です。
データの出典は zengin-code/source-data（MIT License、元は http://ykaku.net/ginkokensaku/index.php ）です。
内容の正しさは保証しません。振込などに使う前に、取引先の金融機関の案内も確かめてください。
