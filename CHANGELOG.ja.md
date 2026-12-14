# Changelog

[English](CHANGELOG.md) | **日本語**

## v0.9.0 (2026-12-15)

ローカル CI が git worktree ごとに Docker イメージを溜め込まなくなり、未対応の PJ を検出する baseline ルールを
2 本追加した。CLI 本体のコードは変えていない。core / cli 0.8.0 は新しい雛形と baseline を同梱する。
既存 PJ の手順: [docs/migration/v0.9.0.ja.md](docs/migration/v0.9.0.ja.md)。

### 標準

- **ローカル CI が git worktree ごとに Docker イメージを溜め込まなくなった。** Compose はディレクトリ名から
  プロジェクト名を決めるため、worktree ごとに別タグのイメージが作られ、消されずに残っていた。CI 用 compose の
  雛形は各サービスのイメージ名を明示し(`image: {{CI_IMAGE_PREFIX}}-<service>`)、`make ci` は終了時
  (成功・失敗・中断のいずれでも)に `docker compose down --rmi local --volumes` と、
  ラベルで本 PJ に限定した旧 CI イメージの削除を行う(`run-ci.sh` が `CI_CLEANUP` のコマンドを実行する)。
  `docs/CI_CD.md` と `docs/SETUP.md` に Docker Engine のビルドキャッシュ上限の設定を追記した。既存 PJ は
  compose / Makefile / `run-ci.sh` の変更を手で反映する(この 3 ファイルは `guard bump` の対象外)
- **baseline に warn ルールを 2 本追加** — `ci/fixed-image-names`(`docker-compose.ci.yml` で `build:` を持つ
  サービスがすべて `image:` を明示していること)と `ci/cleanup-after-run`(`Makefile` が
  `down --rmi local --volumes` を実行すること)。未対応の既存 PJ を検出する。これらのファイルを持たない PJ は
  info でスキップされる
- GuardSmith 自身の `make ci` も同じ方式でイメージにラベルを付け、旧イメージを削除する

## v0.8.1 (2026-12-08)

セキュリティ修正と手順訂正のリリース。GuardSmith 自身へのフル監査を 2 回(quick、続いて修正後の
ソースに standard)行い、critical / high / medium は 0 件だった。CLI 0.7.2 は、1 回目で見つかった
severity low の封じ込め不備 3 件と、2 回目の指摘のうちコード側で塞げるものを修正する。Action は、
lint 対象のワークスペースが CLI を選んだりレポートの出力先を変えたりできないようにした。v0.8.0 の
導入手順も訂正した。

### セキュリティ

- **policy の `path` をリポジトリルート内に限定。** `json-path` / `content-match` / `max-lines` /
  `import-budget` の単一 `path` は `..` を受け付けていた。そのため `extends` で継承した層が
  `guard lint` に lint ルート外のファイルを読ませることができ、`json-path` はその値をレポートに載せていた。
  すべてのパスパターン(`path` と `paths`)が `..` セグメントと、絶対パス・ドライブレター・UNC・`~` を
  拒否するようになった。走査結果からも、ルートの外にあるもの(実体が外にあるものを含む)を捨てるので、
  ブレースで包んだ絶対パスやツリー内のリンクも読まれない。パターンの先頭に `` と `~` は使えない
- **リモートの policy 層はローカルの drift source を指定できない。** `extends: github:...` で読み込まれた層が
  `source: file:<dir>` を宣言でき、`guard sync --write` が利用者のマシン上のそのディレクトリ
  (`.git` を含む)からファイルを PJ へコピーしていた。リモート層の `file:` drift source は拒否する。
  リモート層の `file:` extends も自身のリポジトリの外へは出られない。PJ 自身の policy には影響しない
- **`guard sync --write` / `guard bump` はシンボリックリンクを辿って書き込まない。** 書き込み先の
  封じ込めが文字列上の確認だけだったため、PJ ツリー内のリンク(リンクになった親ディレクトリや
  `<file>.guardsmith.tmp` という名前のリンク)が書き込みを PJ の外へ向けていた。書き込む前に経路の
  各要素を確認し、一時ファイルは排他的に作成する。バッチ全体を先に検証するので、途中の拒否で先行分の
  書き込みが残ることもない。`guardsmith.vars.yaml` も同じ経路で書く
- **Action: CLI をワークスペースの外に導入する。** `source: npm` のとき、Action はチェックアウトした
  リポジトリ内で `npx` を実行していた。そのため同じバージョンの `node_modules/@guardsmith/cli`(または
  `.npmrc`)を含むツリーが、トークンを持って動くコードを決められた。固定したバージョンをランナーの
  一時ディレクトリへ導入し、絶対パスで呼ぶようにした。`cli-version` は正確なバージョン、`release-tag` は
  `vX.Y.Z` 形式が必須。ワークフロー式はスクリプトへ直接埋め込まず `env` 経由で渡す

- **git の管理ディレクトリは読み書きしない。** 防御は glob の `**/.git/**` だけで、
  `.git/./hooks/pre-commit` という書き方には一致せず、Windows や macOS の既定ボリュームが区別しない
  大文字小文字も区別していた。`.git` に当たる要素(`.GIT`、8.3 短縮名の `GIT~1`、`.git.` を含む)を
  持つパスは、書き込みでは拒否し、lint の全チェック(`json-path` を含む)で対象外にする
- **ブレースで包んだ絶対パスを拒否。** `{/etc/x,a}` や `{//host/share/x,a}` はスキーマを通っていた。
  ルートの外が読まれることは無かったが、その前にファイルシステムへの問い合わせが発生していた
  (Windows では UNC 形式が外向きの接続を開きうる)
- **同梱の preset とテンプレートは CLI の隣から先に探す。** 探索はコードの 3 階層上から始まっていた。
  そこは npm で導入した場合は利用側の `node_modules`、リリースバンドルでは展開先の上位ディレクトリで、
  無関係な `presets/` があると baseline と `guard new` のテンプレートが黙って置き換わっていた
- **計画表示はファイル名で偽装できない。** `guard sync`、`guard bump --dry-run`、`guard explain` は、
  マスターや継承した層が決めるファイル名・見出し・ルールの説明をそのまま出力していた。改行、CR、
  エスケープシーケンスを含む名前で、書き込み前に確認する一覧の行を隠したり偽装したりできた。
  制御文字は `\xNN` として表示し、そうした名前の tarball エントリは展開しない
- **Action: レポートをワークスペースの外に書く。** レポート、SARIF、コメント用ファイルは lint 対象の
  チェックアウト内に固定名で置かれ、そこにあるシンボリックリンクを辿って書かれていた。ランナーの
  一時ディレクトリ配下の新しいディレクトリへ書くようにした。`sarif-file` 出力は絶対パスになる
- **exemption の `expires` は実在する日付のみ。** `2026-13-01` は期限切れにならなかった
- 標準テンプレート: `ponytail` プラグインのマーケットプレイスをタグ固定(`ref: v5.3.3`)。固定されずに
  配布されていた唯一のリモート参照だった

### 変更

- **従来の挙動に依存していた policy には破壊的**: 上記 3 つの拒否と、移行ガイドの手順 1 を参照。
  GuardSmith 同梱の preset は影響を受けない
- npm: `@guardsmith/core` / `@guardsmith/cli` 0.7.2。Action の `cli-version` 既定値は 0.7.2、
  `release-tag` は v0.8.1

### 修正(標準)

- `docs/SETUP.md`: Understand-Anything の導入順。マーケットプレイスの取得前にインストールすると
  「marketplace に無い」と失敗する。先にリポジトリのルートを Claude Code で開いてフォルダを信頼する
- `.gitignore` テンプレート: `.ua/.trash-*/` と `.ua/tmp/`(`/understand` が残す作業用フォルダ)
- `docs/SETUP.md`: security-audit の検証スクリプトは 2 本とも Windows では WSL かコンテナが必要

### 移行

[docs/migration/v0.8.1.ja.md](docs/migration/v0.8.1.ja.md)

## CLI 0.7.1 (2026-12-08)

npm のみのパッチ。標準とタグに変更は無い(v0.8.0 のまま)。

### Fixed

- **`--no-cache` が `ENOENT` / `EPERM` で間欠的に失敗する問題を修正。** 1 つの policy が同じ
  `repo@tag` を複数箇所から参照することがあり(baseline は自身の `extends` と drift source 2 本の
  計 3 箇所)、drift source は並行に解決される。各取得が同じ一時ディレクトリへ展開し、同じ展開先を
  削除していたため、全取得を強制的にやり直す `--no-cache` では展開中のファイルを互いに消し合っていた。
  同じ `repo@tag` への並行取得を 1 回にまとめるようにした。`--no-cache` なしの実行で影響があったのは、
  そのタグを初めて取得するときだけ
- npm: `@guardsmith/core` / `@guardsmith/cli` 0.7.1。Action の `cli-version` 既定値は次のタグで
  0.7.1 になる。それまで Action で `--no-cache` を使う場合は `cli-version: "0.7.1"` を明示する

## v0.8.0 (2026-12-08)

標準に 2 つの運用を組み込んだ: PR ごとに更新するコミット済みナレッジグラフと、
Cloudflare の security-audit スキルによるセキュリティレビュー。

### Added

- 標準: [Understand-Anything](https://github.com/Egonex-AI/Understand-Anything) プラグインを
  `.claude/settings.json` で有効化(マーケットプレイスはタグ `v2.9.8` 固定)。グラフは `.ua/` に
  コミットし、QA 合格後に PM が PR ごとに `/understand` で更新する(`finish-task` 手順 8)
- 標準: Cloudflare の [security-audit](https://github.com/cloudflare/security-audit-skill)
  スキルを `.claude/skills/security-audit/` にコミット SHA 固定で導入する(`docs/SETUP.md`)。
  `qa-engineer` が全 PR の差分をレビューし、PM が `main` 昇格前にフル監査を行う。
  `confirmed` の critical / high が残る間は昇格しない
- baseline: `warn` ルール 4 本 — `knowledge-graph/plugin-enabled` /
  `knowledge-graph/graph-committed` / `knowledge-graph/scratch-ignored` /
  `security/audit-skill-installed`。既存の check 種別だけで書いてあるため、旧 CLI でも
  プリセットを読める

### Changed

- baseline `drift/skills-sync` は `.claude/skills/security-audit/**` を走査しない
  (標準にマスターを持たないサードパーティのスキル)
- 標準の PR テンプレート: 「セキュリティレビュー済み」「ナレッジグラフ更新済み」の確認項目
- リモート参照タグと生成物スタンプを v0.8.0 へ更新(baseline の drift source / `guard new` が
  生成する policy / docs の例 / Action の `release-tag` 既定値)
- npm: `@guardsmith/core` / `@guardsmith/cli` 0.7.0(Action の `cli-version` 既定値も 0.7.0)。
  CLI の挙動に変更は無い。0.6.2 との差は `guard new` 用に同梱する標準と、刻印する v0.8.0 タグのみ。
  v0.8.0 の baseline 自体は CLI 0.6.0 以上で読める

### Migration

`guard bump` だけでは揃わない。`.claude/settings.json`・`.gitignore`・security-audit スキル・
初回のナレッジグラフ生成は 1 回限りの手作業になる。
[docs/migration/v0.8.0.ja.md](docs/migration/v0.8.0.ja.md) を参照。

## v0.7.2 (2026-11-11)

標準の文言を直すリリース。Agent モデルポリシーが PM(メインセッション)のモデルを特定の
バージョンで記載していたため、モデルのリリースのたびに文書が古くなっていた。
「Claude Fable の最新版」という表現に改め、バージョン番号を書かないようにした。
CLI の挙動に変更は無い。

### Changed

- 標準の `docs/AGENTS.md`: PM(メインセッション)のモデルを固定バージョンから
  「Claude Fable(最新版)」へ変更。原則にも、実行者が `/model` 等でその時点で最新の Fable を
  選択すること(バージョン番号はポリシーに固定しない)を明記
- リモート参照タグと生成物のスタンプを v0.7.2 へ更新(baseline の drift source /
  `guard new` が生成する policy / docs の例 / Action の `release-tag` 既定値)
- npm: `@guardsmith/core` / `@guardsmith/cli` 0.6.2(Action の `cli-version` 既定値も 0.6.2)。
  0.6.1 との差は同梱する標準と、`guard new` が刻む v0.7.2 のタグのみ

## v0.7.1 (2026-09-25)

文書と実装のずれを直すリリース。v0.7.0 の移行ガイドと `init-project` はどちらも
「`guard sync` で差分と衝突予測を確認してから `guard bump <tag>`」と案内していたが、
`guard sync` が基準にするのは policy が **現在** 固定しているタグなので、そのタグどおりに
追随済みの PJ では変更 0 件と表示される一方、`guard bump` では相応にマージが起きる。
`guard bump <tag> --dry-run` がこの穴を埋める。新タグを解決し、本番と同じ計画を組み立て、
何も書かない。

### Added

- `guard bump <tag> --dry-run`: **新タグ**のマスターを解決し、本番と同じ 3-way・節単位の
  計画を組み立てて、衝突予測と `guard.policy.yaml` の書き換え予定行まで表示する。そのうえで
  policy も `guardsmith.vars.yaml` もスタンプもファイルも一時ファイルも **一切書かない**。
  終了コードは本番と同じで、クリーンに適用できるなら `0`、衝突ありで `1`、実行エラー
  (vars の未完成・`TODO`・巻き戻し等も適用時と同じ判定)で `2`。`--conflict-markers` との
  併用は usage エラー(`2`)

### Changed

- docs/migration/v0.7.0.ja.md と標準の `init-project` の追随手順を
  `guard bump <tag> --dry-run` → `guard bump <tag>` に修正。`guard sync`(dry-run)は
  「**現在のタグ**で未適用のものがあるかの確認」であり bump の予見にはならない、と位置づけを明記
- リモート参照タグと生成物のスタンプを v0.7.1 へ更新(baseline の drift source /
  `guard new` が生成する policy / docs の例 / Action の `release-tag` 既定値)
- npm: `@guardsmith/core` / `@guardsmith/cli` 0.6.1(Action の `cli-version` 既定値も 0.6.1)

### Fixed

- **リモート取得に失敗したときの終了コードが 127 ではなく 2 になった。** CLI の入口が
  `process.exit()` を呼んでおり、undici のハンドルが閉じ切る前にプロセスを落とすため、
  Windows の libuv が `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)` で異常終了し、
  シェルからは 127 に見えていた。`process.exitCode` を立ててイベントループの自然終了に
  任せるようにし、存在しないタグや到達できない標準リポジトリが本来の実行エラーとして
  報告されるようにした(`guard lint` / `sync` / `bump` 共通)
- **`--dry-run` を `guard bump` 以外では拒否するようにした。** 全サブコマンドで解析されるが
  読むのは `bump` だけだったため、`guard sync --write --dry-run` が dry-run のつもりで
  **書き込み**、節単位モードが PJ の編集を上書きしたうえで 0 を返していた。`guard sync` /
  `guard lint` / `guard new` / `guard explain` は `unknown flag: --dry-run`(終了コード 2)で止まる

## v0.7.0 (2026-09-24)

「**生成元の標準に PJ を追随させ続ける**」ためのリリース。これまではマスターとの乖離を
測ることはできても、既に具体化された PJ へマスターの変更を取り込む手段が無かった
(プレースホルダが失われているため)。`guardsmith.vars.yaml` に「どのプレースホルダを
何に置換したか」を記録することで本物の 3-way マージが可能になり、`guard sync` と新設の
`guard bump` が PJ の編集を保ったまま標準の変更だけを取り込む。
既存 PJ の追随手順は docs/migration/v0.7.0.ja.md を参照。

### Added

- PJ ルートの `guardsmith.vars.yaml`(コミット対象): `version` / `standards`(生成元の
  タグ。`vX.Y.Z` 固定)/ `vars`(プレースホルダのキー → 値)。`{{PROJECT_NAME}}` 等が
  何になったかの唯一の記録であり、全ての 3-way 操作の入力になる
- `guard sync` に **3-way モード**を追加。実効ポリシーに `drift3` ルールがあるときに使う。
  旧マスター(`standards` タグ)と新マスター(source のタグ)を同じ vars で正規化し、
  その差分を PJ へマージする。PJ の編集は残り、標準の変更だけが入る。節単位モード
  (`check: drift`)は従来どおり同じ実行内で動く
- `guard sync --init-vars`: v0.7.0 以前に初期化した PJ 向けに、旧マスターの各行の
  プレースホルダ位置と PJ の対応行を突き合わせて `guardsmith.vars.yaml` を推定生成する。
  決められない値は `TODO`、候補が割れたものは最頻値を採用して全候補をコメントに並記し、
  秘密情報パターンに一致した値は書き出さず `TODO` に落とす
- `guard sync --conflict-markers` / `guard bump --conflict-markers`: 衝突ファイルを無変更で
  残す代わりに `<<<<<<<` / `|||||||` / `=======` / `>>>>>>>` 付きで書き出す。終了コードは
  1 のままで、基準タグは進めない
- `guard bump <tag> [--repo <owner>/<repo>]`: `guard.policy.yaml` のタグ固定参照を書き換え
  (正規表現によるテキスト置換のみ。コメント・インデント・キー順は保存される)、同じ 3-way
  計画で標準の変更を適用し、**`.claude/skills/**` の節単位同期も新タグのマスターに対して
  実行**したうえで、`standards` と `CLAUDE.md` のスタンプを進める。1 コマンドで完結し、
  後から別手順を実行する必要はない。衝突時は **1 ファイルも書かず** 1 を返す
- 新 check `drift3`(`with: { source, paths }`): 未適用の標準変更を rule の severity で
  報告する(`standards v0.6.0 → v0.7.0 not applied (N files, applies cleanly) —
run: guard bump v0.7.0`)。手作業が要るものは `info`。`guardsmith.vars.yaml` が無い場合は
  従来の節単位比較へ退避し、`--init-vars` を案内する
- baseline: `drift/standards-sync`(warn、`check: drift3`)。対象は `CLAUDE.md` /
  `DESIGN.md` / `docs/**/*.md` / `.claude/agents/**/*.md`。`drift/skills-sync` は節単位の
  まま据え置く(1 リリースで両方の意味を変えない)
- baseline `security/no-secrets-in-context` の対象に `guardsmith.vars.yaml` を追加
  (コミット対象であり、放置すると静かな流出経路になるため)
- `guard new` が `guardsmith.vars.yaml` の雛形(`standards: "v0.7.0"`・空の `vars`)を生成
  する(init-project が記入する)

### Changed

- 標準が黙って巻き戻ることはない。`guardsmith.vars.yaml` の基準タグが policy の配布タグより
  **新しい**場合(bump の policy 書き込みだけが失敗した、policy を revert・手編集した、など)、
  素直に 3-way を組むと「新 → 旧」の向きになり標準を取り消してしまう。`guard sync` と
  `guard bump` は計画を出さずに終了コード 2 で拒否し、`guard lint` は `warn` で報告する。
  意図した巻き戻しには `--allow-downgrade` の明示が必要
- `guard bump <tag>` は対象リポジトリの **`extends` 参照**も新タグで解決する。新タグの
  baseline でルールの `paths` が広がっていた場合、その bump で新規対象を取り込める
  (従来は次回実行まで漏れていた)
- 追随するのは `--repo`(既定 `novexar/guardsmith`)が指す標準リポジトリのみ。
  `guardsmith.vars.yaml` が持つ `standards` タグは 1 本なので、別リポジトリを指す `drift3`
  (Layer2 のオーバーレイ `github:novexar/guardsmith-private//standards@v3.0.0` など)は
  自分のタグと突き合わせず、警告を出したうえでそのルール自身の固定タグのままにする。
  同じ理由で、対象リポジトリ向けの `drift3` はポリシー全体で 1 本まで
- PJ の置換値が未完成のうちは書き込まない。`vars` の値が `TODO` のまま、または標準が使う
  プレースホルダが不足している場合、`guard sync --write` と `guard bump` は終了コード 2 で
  止まる。dry-run と `guard lint` は従来どおり `info` で不足キーを名指しするだけ
  (未確定の値がそのまま PJ へ書き込まれるのを防ぐため、書き込みだけを拒否する)
- 中途半端な適用を残さない。`guard sync --write` は先に 3-way の計画を作るため、衝突が
  あれば節単位モードの復元も止まる。書き込み(マージ結果・節単位の復元・
  `guardsmith.vars.yaml`・`CLAUDE.md` スタンプ)は 1 つのバッチとして全件を一時ファイルへ
  書き切ってから確定し、確定の途中で失敗した場合は確定済みの分も元へ戻す
- `paths` のパターンに `..` セグメントを書けなくし、実行時も書き込み先を PJ ルート配下に
  封じ込めた。`guard sync` は glob にマッチしたパスへ書き込み、policy は remote extends から
  継承されうるため、`../**/*.md` のようなパターンはリポジトリ外への書き込み経路になっていた

- 標準 / init-project: インタビュー結果を適用と同時に `guardsmith.vars.yaml` へ**記録**
  するようにし、「マスター更新への追随」手順を手動 diff から `guard bump <tag>` に変更
- リモート参照タグ・生成物のスタンプを v0.7.0 に更新(baseline の drift source /
  `guard new` の policy 生成 / docs 例示 / Action の `release-tag` 既定)
- npm: `@guardsmith/core` / `@guardsmith/cli` 0.6.0(Action の `cli-version` 既定も 0.6.0)

### Breaking

- **`guard sync` が衝突時に終了コード 1 を返す**。従来は常に 0 だったため、`--write`
  なしの `guard sync` をチェックとして CI で回している PJ は、標準と PJ が同じ行を
  触ったときに落ちるようになる。これは意図した挙動(黙って乖離が広がる方が有害)だが、
  タグを上げる前に対処が必要
- **baseline v0.7.0 は `@guardsmith/cli` 0.6.0 以上が必要**。`drift3` check を含むため、
  旧 CLI は strict スキーマで未知 check として拒否する。`extends` タグを上げる前に CLI を
  上げること
- **`guard new` の生成物が 1 ファイル増える**。`guardsmith.vars.yaml` は生成 PJ の一部で
  あり、コミット対象(init-project が記入する)

## v0.6.0 (2026-09-24)

「**どれだけ文脈を常駐させるか**」と「**誰が品質を確認するか**」を整理するリリース。
`guard lint` に `import-budget` を追加し、`CLAUDE.md` 本体と `@path` インポート先を
合わせた常駐量を測れるようにした(60 行の `CLAUDE.md` でも 5 文書をインポートしていれば
軽量ではなく、行数だけでは見えなかった)。標準側はコードレビューを独立 QA へ移す。
既存 PJ の追随手順は docs/migration/v0.6.0.ja.md を参照。

### Added

- 新 check `import-budget`: 起点ファイルと `@` インポートで到達する全ファイルの常駐合計量を
  測る。常に `info` を 1 件出し
  (`resident context: N files, X chars (≈Y tokens, rough estimate)` + ファイル別内訳)、
  `max_chars` 超過時は rule の severity で報告する。
  `with: { path, max_chars?, max_depth? }`。`max_depth` の既定は公式仕様の上限 4 hops
- インポートの意味論は Claude Code の memory ドキュメントに準拠: `@path` はファイル中の
  どこでも有効、相対パスはそのファイルのディレクトリ基準、コードスパン・フェンスドコード
  ブロックは読み飛ばす。循環・未解決・深さ上限はいずれも `info`。走査ルート外を指す参照
  (`..`・絶対パス・`~/`・バックスラッシュ・外を指すシンボリックリンク)は**読みに行かず**
  報告のみ
- baseline: `claude-md/thin-diff` の直後に `claude-md/import-budget`
  (warn、`max_chars: 32000`)
- 標準 v0.6.0: コードレビューを PM から独立 QA(`qa-engineer`)へ移し、QA がレビューと
  受入検証の両方を持つ / エンジニアのモデル方針を刷新(BE・DB は `opus`、FE は `sonnet`、
  QA は `opus`)/ `CLAUDE.md` の `@` インポートを常駐が必要な 1 文書のみに絞る /
  初回セットアップを `docs/SETUP.md` へ分離 / Issue ごとの作業状態を `.guardsmith/state/` に記録

### Changed

- 標準: `@docs/...` は**インポート**であることを明記した。docs/ へ移して `@` 参照にしても
  文脈量は減らない。`@` を付けるのは `docs/CODING_STANDARDS.md` のみとし、他は通常パス +
  「読む条件」で記載する
- 標準: 行数規則(50 / 800 / 4)を閾値ではなく**目安**に変更
- baseline `claude-md/thin-diff`: description を「本体行数のみ。常駐量は
  `claude-md/import-budget`」に補足
- リモート参照タグ・生成物のスタンプを v0.6.0 に更新(baseline の drift source /
  `guard new` の policy 生成 / docs 例示 / Action の `release-tag` 既定)
- npm: `@guardsmith/core` / `@guardsmith/cli` 0.5.0(Action の `cli-version` 既定も 0.5.0)

### Breaking

- **ポリシースキーマが再び厳格になった**。`with` の未知キーとルール直下の未知キーが
  **parse エラー**になり、該当パス付きで報告される
  (`rules.0.with: Unrecognized key: "limt"`)。従来は黙って捨てられていた
  (`Rule` を `discriminatedUnion(...).and(RuleBase)` で合成しており、intersection を通ると
  ブランチ側の strict 判定が失われていたため)。typo を含むポリシーは読み込めなくなるが、
  これが文書どおりの挙動(「未知のキーは拒否。typo はエラーになる」)
- **baseline v0.6.0 は `@guardsmith/cli` 0.5.0 以上が必要**。`import-budget` check を含み、
  旧 CLI は strict スキーマで未知の check として拒否する。extends タグを上げる前に CLI を
  上げること
- **`CLAUDE.md` 内のパッケージ名はバッククォートで囲む必要がある**。`@` はファイル中の
  どこでも有効(日本語では文中に `@` が現れるため必須)なので、`@scope/pkg` を裸で書くと
  Claude Code もインポートとして読みに行き、`import-budget` は `unresolved import` の info を
  出す。公式仕様どおりバッククォートで囲むこと

## v0.5.2 (2026-09-24)

`guard lint` / `guard sync` の走査対象を「**コミットされうるファイル**」に絞るリリース。
リポジトリ直下に巨大な除外済みツリー(各自 `.venv` / `node_modules` を持つエージェント
worktree 等)を抱える PJ で毎回その走査コストを払わなくなり、`secret-scan` が
リポジトリに入らないファイルを報告しなくなる。既存 PJ の追随手順は docs/migration/v0.5.2.ja.md を参照。

### Added

- ポリシー: トップレベル `ignore` キー(glob 配列)。全走査から除外する。`rules` と違い
  extends 間で**連結**される(重複は除去)ため、組織 overlay の除外が各 PJ に届く
- `guard lint` / `guard sync`: `--no-gitignore` で全走査に戻す(`--no-cache` と同じ扱い)。
  ポリシーの `ignore` と `.git/` の除外は引き続き効く
- `@guardsmith/core`: `runLint(policy, root, now?, { gitignore })` /
  `planSync(policy, root, { gitignore })`。新設の `glob` モジュールを公開

### Changed

- 全てのファイル走査が既定で `.gitignore`(入れ子の `.gitignore` も)に追従し、`.git/` を
  常に除外するようになった。`secret-scan` は `.claude/settings.local.json` 等を走査せず、
  `file-exists` は `.gitignore` 対象のパスを「存在しない」と扱う
- 除外対象は**走査の時点で枝刈り**する(結果フィルタではない)。5,000 ファイルの疑似 `.venv`
  を含む fixture で `.claude/**` の走査は 8.6ms → 0.7ms
- baseline `security/no-secrets-in-context`: `paths` に `!.claude/worktrees/**` を追加
  (presets/self.yaml と同じ)。旧 CLI でもエージェント worktree が除外される。
  baseline には `ignore:` キーを**入れない** — CLI 0.3.0 の strict スキーマが未知キーを拒否するため
- リモート参照タグ・生成物のスタンプを v0.5.2 に更新(baseline の drift source /
  `guard new` の policy 生成 / docs 例示 / Action の `release-tag` 既定)
- npm: `@guardsmith/core` / `@guardsmith/cli` 0.4.0(Action の `cli-version` 既定も 0.4.0)。
  **0.4.0 は npm に未公開** — 同日リリースの v0.6.0 に同梱された 0.5.0 に置き換わった。
  0.5.0 以上を使うこと

## v0.5.1 (2026-09-16)

GuardSmith ランタイム成果物(`.guardsmith/` の CI 結果 JSON、`.claude/settings.local.json`)の
commit/push 防止を仕組み化するリリース。既存 PJ の追随手順は docs/migration/v0.5.1.ja.md を参照。

### Added

- baseline 新ルール: `hygiene/guardsmith-artifacts-ignored`(warn で開始)。
  `.gitignore` に `.guardsmith/` と `.claude/settings.local.json` の除外行があることを検査
  (CI 結果 JSON はリポジトリ名・ブランチ名・SHA 等の PJ 固有情報、settings.local.json は
  hooks の URL/トークンを含むため)
- `finish-task` スキル: コミット前チェックに「`.guardsmith/` / `.claude/settings.local.json` が
  ステージに含まれていないことの確認」を追加

### Changed

- standards/docs/CI_CD.md: CI 結果 JSON の「リポジトリへのコミット/プッシュ禁止」を明文化
- リモート参照タグ・生成物のスタンプを v0.5.1 に更新(baseline の drift source /
  `guard new` の policy 生成 / docs 例示 / Action の `release-tag` 既定)
- npm: `@guardsmith/core` / `@guardsmith/cli` は 0.3.0 に同梱(0.3.0 は未公開だったため据え置き)

## v0.5.0 (2026-09-16)

標準の大規模刷新リリース(PR #3〜#7 を集約)。標準参照タグ(`STANDARDS_TAG`)を v0.5.0 に更新。
既存 PJ の追随手順は docs/migration/v0.5.0.ja.md を参照(タグ固定のため放置しても壊れない。追随は任意・段階適用可)。

### Added

- **A: フロントエンド UI 基盤標準**: shadcn/ui + Tailwind + TanStack を標準スタックとして採用。
  `presets/frontend.yaml` を新設(FE を持つ PJ のみ `extends` に追加。baseline には含めず
  BE のみの PJ への誤警告を回避)。詳細: standards/docs/FRONTEND_STANDARDS.md
- **C: ponytail 導入**(過剰実装抑制): `.claude/settings.json` でマーケットプレイスを自動登録、
  `finish-task` の品質ゲート前に `/ponytail-review` を実行。テスト・入力検証・セキュリティ・a11y は
  削減対象外と明記
- **D: DESIGN.md 運用**: awesome-design-md-jp ベースのデザイン仕様テンプレート(日本語 UI 仕様込み)を
  標準に追加。init-project で PJ ごとに具体化
- **F: Issue テンプレート標準化と外部連携の受け口**: feature / bug / chore の3種・固定見出し
  (旧 task.md は廃止)。`start-task` のブランチ命名を `<type>/<issue番号>-<slug>` に統一
  (外部ツールがブランチ名から Issue 番号を逆引きする契約)。HTTP hooks サンプル
  (`.claude/settings.local.json.example`)を同梱
- baseline 新ルール: `agents/no-pinned-model` / `ci/no-remote-test-workflows`(いずれも warn で開始)

### Changed

- **B: CI/CD 方針変更**: 日常 CI は Docker ローカル(`make ci`)に移行し、GitHub Actions は
  main push の deploy のみに。CI 結果 JSON を `.guardsmith/ci-results/` に出力し外部ツールの
  受け口とする。GuardSmith 自身は fork PR 限定の External PR CI を維持
- **E: agents の model/effort ポリシー**: qa は fable / effort high、実装系は sonnet を標準に
  (docs/AGENTS.md)。日付付き model ID のハードコードは baseline(`agents/no-pinned-model`)が警告
- リモート参照タグ・生成物のスタンプを v0.5.0 に更新(baseline の drift source /
  `guard new` の policy 生成 / docs 例示)
- npm: `@guardsmith/core` 0.3.0 / `@guardsmith/cli` 0.3.0(Action の `cli-version` 既定も 0.3.0)

## @guardsmith/core 0.2.3 (2026-08-14)

### Fixed

- `guard new` で展開したプロジェクトに `.gitignore` が含まれない問題(#1)。
  npm pack が `.gitignore` をパッケージから常に除外する仕様が原因。prepack で
  ドットなし(`standards/gitignore`)にして同梱し、`guard new` の展開時に復元する。
  GitHub Releases バンドル経由は従来から影響なし

## v0.4.0 (2026-08-14)

### Added

- **GitHub Releases での単一バンドル配布**: 依存をすべて同梱した `guard.mjs` + presets/standards の
  tar.gz をリリースに添付。npm レジストリへ到達できない環境(閉域網・egress制限)でも
  GitHub のみで CLI を利用可能に(`node guard.mjs lint`)
- **Action の取得元選択**: `source: npm | release` 入力を追加(既定 npm)。`release` は
  GitHub Releases のバンドルを使用し、npm レジストリ不要で実行(`release-tag` でタグ固定)
- npm パッケージに日英併記の README を同梱(`@guardsmith/core` / `@guardsmith/cli` 0.2.2 —
  これまで npmjs.com 上で説明が表示されていなかった問題の解消)

### Changed

- `guard new` の参照タグを npm バージョンから分離(`STANDARDS_TAG`)。標準の内容が変わった
  リリースでのみ参照タグを上げる運用に(現在 v0.2.1)

## v0.3.0 (2026-08-13)

### Changed

- GitHub Action をリポジトリルート(`action.yml`)へ移設し、Marketplace 公開可能な構成に。
  利用側は `uses: novexar/Guardsmith@v0.3.0` に変更(旧 `packages/action` は削除)
- Action の CLI 取得を「リポジトリ checkout + pnpm install」から npm 公開版の
  `npx @guardsmith/cli`(`cli-version` 入力でバージョン固定)へ変更 — セットアップが不要になり高速化。
  `guardsmith-ref` 入力は廃止(`cli-version` に置換)

npm パッケージ(@guardsmith/core / cli)は 0.2.1 のまま(CLI 本体に変更なし)。

## v0.2.1 (2026-08-13)

### Changed

- README を導入ガイドとして刷新(新規PJ / 既存PJ / CI / 標準更新への追随の一連手順)。
  standards/README.md も「guard new で生成されたPJ」視点に刷新(旧 Template repository 方式の記述を廃止)
- 公開準備: 内部開発ドキュメント(引き継ぎ書・検証記録)を削除し、公開向けに文言整理。
  リモート参照タグを v0.2.1 に更新
- リポジトリ履歴を公開用に初期化(旧タグ v0.1.0 / v0.2.0 は削除。以下の記録は参考)

## v0.2.0 (2026-08-12)

### Added

- `github:` リモートresolver: extends / drift source のタグ固定取得、
  `~/.guardsmith/cache` キャッシュ、`--no-cache`、`GITHUB_TOKEN` による private 対応、
  パストラバーサル対策、extends の多段解決(3層 overlay)と循環検出
- `guard sync`: drift ファイルのマスター復元(dry-run 既定 / `--write`、
  `allow_sections` 保全、欠落ファイル作成)
- `guard new <dir>`: standards/ 一式の新規PJ展開(D-001: A案で配布を一本化)
- GuardSmith Lint GitHub Action(`packages/action`): SARIF + Job Summary + PRコメント
- npm 公開可能なパッケージング: `@guardsmith/core`(dist + presets/standards 同梱)、
  `@guardsmith/cli`(`guard` bin)
- README.en.md、SECURITY.md、Issue テンプレート

### Changed

- drift / sync の比較を EOL 正規化(CRLF/LF 差を drift とみなさない)
- vitest 移行(カバレッジ80%ゲート)、pnpm workspace 化、eslint + prettier、CI、
  セルフ適用(presets/self.yaml)

### Fixed

- `guard init` が存在しない `preset:novexar-baseline` を参照していた問題
  (`preset:baseline` に修正)

## v0.1.0 (2026-08-12)

- 初回統合リリース: 旧 novexar/claude-standards(標準テンプレート)と
  aidev-guard(検証エンジン)を統合。8 check 種別の lint エンジン + CLI
  (init / lint / explain)+ presets/baseline.yaml + standards/ マスター
