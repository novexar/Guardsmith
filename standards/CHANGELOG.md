# Changelog

## v0.9.0
- **ローカル CI のディスク使用量を抑制**: git worktree ごとに Compose のプロジェクト名が変わり、別タグの
  イメージが残り続ける問題への対策を標準化(`docs/CI_CD.md`「ディスク使用量の抑制」)
  - `docker-compose.ci.yml`: 各サービスに `image: {{CI_IMAGE_PREFIX}}-<service>` と `build.labels` を明示
  - `Makefile` / `docker/ci/run-ci.sh`: 終了時(成功・失敗・中断)に `docker compose down --rmi local --volumes` と、タグが外れた本 PJ の旧 CI イメージの削除を実行(`CI_CLEANUP`)
  - `docs/CI_CD.md` / `docs/SETUP.md`: Docker Engine のビルドキャッシュ上限(builder GC)の設定を追記
  - `init-project`: 新プレースホルダ `{{CI_IMAGE_PREFIX}}`(英小文字・数字・ハイフン)を compose と Makefile で同じ値に
    具体化する手順と、その残置を確認する自己検証項目を追加。マスターの名称を `novexar/guardsmith` に、
    スタンプの確認文字列を `guard new` が書く形式に訂正
  - `README.md`: 構成図に DESIGN.md・vars・ローカル CI・settings.json を追加し、「標準更新への追随」を
    `guard bump` の手順に更新
  - `docs/CI_CD.md`: 結果 JSON の例のジョブ名を雛形の `backend-ci` に合わせた
  - **既存 PJ**: この 3 ファイルは `guard bump` の取り込み対象外。`docs/CI_CD.md` の表に沿って手で反映する
    (手順: GuardSmith リポジトリの `docs/migration/v0.9.0.ja.md`)。未対応は baseline の `ci/fixed-image-names` / `ci/cleanup-after-run`(warn)が検出する
- policy / vars の例のタグを `@v0.9.0` へ更新

## v0.8.1
- `docs/SETUP.md`: Understand-Anything の導入手順を訂正(リポジトリのルートでセッションを開いてフォルダを
  信頼してからインストールする。v0.8.0 の手順だけでは「marketplace に無い」と失敗する)
- `.gitignore` に `.ua/.trash-*/` と `.ua/tmp/` を追加(`/understand` が残す作業用フォルダ)
- `docs/SETUP.md`: security-audit の検証スクリプトは Windows ネイティブの Node.js で動かないことと、
  WSL / コンテナでの実行例を追記
- `.claude/settings.json`: `ponytail` マーケットプレイスをタグ固定(`ref: v5.3.3`)。`docs/SETUP.md` に `ref` を外さない旨を追記
- policy / vars の例のタグを `@v0.8.1` へ更新

## v0.8.0
- **ナレッジグラフを標準化**: Understand-Anything プラグイン(タグ `v2.9.8` 固定)を `.claude/settings.json` で有効化。
  グラフは `.ua/` にコミットし、**PR ごとに PM が `/understand` で更新する**(`finish-task` 手順 8、
  `docs/DEVELOPMENT_WORKFLOW.md`「ナレッジグラフ」)。`.gitignore` に `.ua/intermediate/` と `.ua/diff-overlay.json` を追加
- **セキュリティ監査を標準化**: Cloudflare の security-audit スキルを `.claude/skills/security-audit/` に導入する
  (コミット SHA 固定。手順は `docs/SETUP.md`)。`qa-engineer` に「セキュリティレビュー(必須)」を追加し全 PR で差分を確認、
  PM は `main` 昇格前にフル監査を行う。`confirmed` の critical / high が残る間は昇格しない
- PR テンプレートに「セキュリティレビュー済み」「ナレッジグラフ更新済み」の確認項目を追加
- init-project に両者の導入手順と自己検証項目を追加

## v0.7.2
- `docs/AGENTS.md` の PM(メインセッション)のモデルを固定バージョンから「Claude Fable(最新版)」へ変更。
  実行者がその時点で最新の Fable を選択する(バージョン番号はポリシーに固定しない)ことを原則に明記
- policy / vars の例のタグを `@v0.7.2` へ更新

## v0.7.1
- init-project の「マスター更新への追随」を `guard bump <tag> --dry-run` → `guard bump <tag>` に修正。
  `guard sync`(dry-run)は現在のタグでの未適用分の確認であり、bump の予見にはならないことを明記
- フラグ表に `guard bump <tag> --dry-run` の行(終了コードと「1 バイトも書かない」)を追加
- policy / vars の例のタグを `@v0.7.1` へ更新

## v0.7.0
- init-project に `guardsmith.vars.yaml`(プレースホルダ値の辞書)の記入手順を追加。
  キーは `{{...}}` の内側の文字列そのまま、値は実際に書き込んだ文字列と一致させる。秘密情報は入れない
- init-project の自己検証に vars の 3 条件を追加(全プレースホルダが揃っている / `standards` が
  CLAUDE.md 末尾スタンプと一致 / 秘密情報を含まない)
- 「マスター更新への追随」を手作業の差分取り込みから `guard bump <tag>`(dry-run は `guard sync`)へ変更。
  衝突したファイルだけを解決し、`guard sync --write` で再適用する運用にした
- CLAUDE.md の生成規約 5 に、末尾スタンプが `guardsmith.vars.yaml` の `standards` と同じタグを
  指すこと(`guard bump` が両方を更新すること)を明記

## v0.6.0
- コードレビューを PM から独立 QA(`qa-engineer`)へ移管。QA がコードレビューと受入検証の両方を持つ
- エンジニアのモデル方針を刷新(backend / db は `opus`、frontend は `sonnet`、qa は `opus` + `effort: high`)
- CLAUDE.md の `@` インポートを常駐が必要な 1 文書(`docs/CODING_STANDARDS.md`)のみに限定。
  他の文書は通常パス + 「読む条件」で記載する
- 行数規則(50 / 800 / 4)を閾値ではなく目安に変更
- 初回セットアップを `docs/SETUP.md` へ分離(`docs/DEVELOPMENT_WORKFLOW.md` は日常運用のみ)
- Issue ごとの作業状態を `.guardsmith/state/<issue番号>.md` に現在状態として上書き記録
- init-project の frontend プリセット例を `@v0.6.0` に更新

## v0.1.0
- 初版: CLAUDE.md 雛形 / agents 4種 / skills 4種 / docs 雛形 / GitHub テンプレ
