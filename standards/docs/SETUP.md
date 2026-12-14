<!-- gen: 初回セットアップ手順の雛形。PJ で使わない節(ponytail / hooks)は節ごと削除してよい(Understand-Anything / security-audit の節は標準。削除しない)。完成後 gen: コメントと {{ を全削除。 -->
# 初回セットアップ — {{PROJECT_NAME}}

> **対象**: リポジトリを初めて開く人・環境を管理する人。
> 日常の開発規則は `docs/DEVELOPMENT_WORKFLOW.md` を参照する(本書を毎回読む必要はない)。

## ponytail プラグイン(過剰実装の抑制)

役割とコマンドは `docs/DEVELOPMENT_WORKFLOW.md`「過剰実装の抑制(ponytail)」を参照。ここでは導入だけを扱う。

- 本リポジトリの `.claude/settings.json` により、ponytail マーケットプレイスはフォルダを開いた時点で
  自動登録される(初回はフォルダ trust の確認プロンプトが出る)。
- ただしプラグイン本体は個別インストールが必要な場合がある。有効にならないときは
  `/plugin marketplace add DietrichGebert/ponytail` → `/plugin install ponytail@ponytail` を実行する。
- マーケットプレイスは `.claude/settings.json` の `ref` でタグ固定している(`v5.3.3`)。サードパーティのコードが
  エージェントのセッションに読み込まれるため、**`ref` を外さない**。上げるときは更新内容を確認してから書き換える。
- Node.js が非対話シェルの PATH に必要。
- 既定強度の変更は環境変数 `PONYTAIL_DEFAULT_MODE`(lite / full / ultra)。
- 仕様確認の根拠(確認日 2026-09-16):
  [settings-reference](https://code.claude.com/docs/en/settings-reference) /
  [discover-plugins](https://code.claude.com/docs/en/discover-plugins)

## Understand-Anything プラグイン(ナレッジグラフ)

役割と運用は `docs/DEVELOPMENT_WORKFLOW.md`「ナレッジグラフ」を参照。ここでは導入だけを扱う。

- `.claude/settings.json` がマーケットプレイス(`Egonex-AI/Understand-Anything`、タグ `v2.9.8` 固定)を登録し、
  プラグインを有効化している。ただし**有効化の宣言だけではプラグイン本体は取得されない**。
  クローンごとに 1 回、次の順で導入する:
  1. **リポジトリのルートで** Claude Code を起動し、フォルダの信頼(trust)を承認する。
     マーケットプレイスはこのとき初めて取得される(サブディレクトリから起動した場合や、
     信頼する前に CLI だけを実行した場合は取得されない)。
  2. セッション内で `/plugin install understand-anything@understand-anything` を実行する。
- `Plugin "understand-anything" not found in marketplace` と出るときは、マーケットプレイスが未取得。
  `claude plugin marketplace list` に `understand-anything` が無ければ、手順 1 をやり直す。
- グラフは `.ua/` にあり、コミット済み。**閲覧だけなら生成は不要**(`/understand-dashboard` または
  `/understand-chat` をそのまま使える)。
- `.ua/` が無い PJ(導入直後)は `/understand --language ja` で初回生成する。全ファイルを解析するため
  トークン消費が大きい。巨大なモノレポはサブディレクトリ単位で実行できる(`/understand <dir>`)。
- 生成時に `.ua/.trash-*/` や `.ua/tmp/` が残ることがある。作業用の退避フォルダなのでコミットしない
  (`.gitignore` 済み)。
- プラグインは SessionStart / PostToolUse の hook を持つ。自動更新(`autoUpdate`)を有効にしない限り、
  hook は何も起動しない(標準では無効のまま使う)。
- タグを上げるときは `.claude/settings.json` の `ref` を書き換える(更新内容を確認してから。`ref` を外さない)。
- 仕様確認の根拠(確認日 2026-12-08):
  [plugin marketplaces](https://code.claude.com/docs/en/plugins/marketplace-reference) /
  [Understand-Anything README](https://github.com/Egonex-AI/Understand-Anything/blob/v2.9.8/README.md)

## security-audit スキル(セキュリティ監査)

役割と運用は `docs/DEVELOPMENT_WORKFLOW.md`「セキュリティ監査」を参照。ここでは導入だけを扱う。

スキルは `.claude/skills/security-audit/` に置いて**コミットする**(チーム全員と `qa-engineer` が同じ版を使う)。
配布元にリリースタグが無いため、**コミット SHA を固定して取得する**。PJ への導入は 1 回だけでよい。

```bash
# 固定するコミット(確認日 2026-12-08 時点の main)
SAS_COMMIT=c1c8a8c1471069fb0e188eeaff69b8e8db6564a8
tmp="$(mktemp -d)"
git clone --quiet https://github.com/cloudflare/security-audit-skill "$tmp"
git -C "$tmp" checkout --quiet "$SAS_COMMIT"
mkdir -p .claude/skills
cp -r "$tmp/skills/security-audit" .claude/skills/
cp "$tmp/LICENSE" .claude/skills/security-audit/LICENSE   # MIT。ライセンス文を同梱する
rm -rf "$tmp"
```

- 導入したコミット SHA を PR 本文に書く。**版を上げるときも同じ手順で SHA を明示**し、差分をレビューしてからコミットする
  (監査の判断基準そのものが変わるため、無確認で追随しない)。
- 配布元の公式手順は Skills CLI(`npx skills add cloudflare/security-audit-skill@<SHA> --skill security-audit`)。
  npm レジストリへの接続と利用統計の送信を伴うため、標準では上の git による取得を使う。
- 検証スクリプト(`validate-findings.cjs` / `validate-coverage-ledger.cjs`)の実行に Node.js が必要。
  **どちらも Windows ネイティブの Node.js では動かない**(`O_NOFOLLOW` 等が必要)。Windows では
  WSL か Linux コンテナ(例: `docker run --rm --network none -v <スキル>:/skill:ro -v <出力先>:/out:ro node:20-slim node /skill/validate-findings.cjs /out/findings.json`)で実行する。
- フル監査で対象コードを動かす検証は、ネットワーク遮断・読み取り専用のサンドボックス内に限る
  (スキルの規定)。Docker などが使えない環境では実行せず、`needs_validation` として残す。
- フル監査の出力先は既定でリポジトリの外(`~/security-audit-skill/<repo>/run-<N>`)。変更しない。

## 外部ツール連携(hooks)

外部ツール(ccdash 等)は Claude Code の **HTTP hooks** でセッション/タスクのイベントを受け取れる。
ローカル CI の結果 JSON(`.guardsmith/ci-results/`、詳細: `docs/CI_CD.md`)と合わせて、
開発状況を可視化する外部ツールの受け口になる。

1. `.claude/settings.local.json.example` を `.claude/settings.local.json` にコピーする。
2. 受信側の URL・トークン(環境変数名)を自分の環境に合わせて編集する。
3. トークン・URL は `settings.local.json` 側にのみ置き、コミットしない
   (`.claude/settings.local.json` は `.gitignore` 済み。共有の `.claude/settings.json` には書かない)。

- 仕様確認の根拠(確認日 2026-09-16): [hooks](https://code.claude.com/docs/en/hooks)

## Docker のビルドキャッシュ上限

ローカル CI(`make ci`)はイメージ名の固定と終了時の片付けを行うが、ビルドキャッシュの上限は
端末側の設定である。Docker Engine の設定で builder の GC を有効にする(端末ごとに 1 回。
設定例は `docs/CI_CD.md`「ディスク使用量の抑制」)。

## 作業状態ディレクトリ

`.guardsmith/` は GuardSmith のランタイム成果物(CI 結果 JSON、`state/<issue番号>.md` の作業状態)を置く場所で、
`.gitignore` 済み。**コミット/プッシュ禁止**(リポジトリ名・SHA 等の PJ 固有情報を含む)。
手動で作る必要はなく、初回利用時に作成される。

## PJ 固有のセットアップ
<!-- gen: 環境変数・ローカル DB・外部サービスのアカウント等。無ければ「特記事項なし」 -->
- {{SETUP_PROJECT_SPECIFIC}}
