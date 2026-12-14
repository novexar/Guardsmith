# 開発標準雛形 — GuardSmith standards

このリポジトリは [GuardSmith](https://github.com/novexar/Guardsmith) の `guard new` で
標準雛形から展開されています。まだ初期化が済んでいない場合は、以下の手順で初期化してください。

## 初期化手順

1. **Claude Code を起動**: `claude`
   - CLAUDE.md 冒頭の未初期化警告(「`{{` が残っている間は実装禁止」)により、
     Claude が `init-project` スキルの初期化フローに入る。入らなければ「init-project を実行して」と伝える
   - インタビューに回答すると CLAUDE.md / docs / .claude/agents / ローカル CI(Makefile・docker-compose.ci.yml)が具体化され、
     置換値が guardsmith.vars.yaml に記録される。不要エージェントは削除される
2. **機械検証**: `npx @guardsmith/cli lint`
   - プレースホルダ残置・契約見出しの欠落・資格情報の混入などが検出される。PASS するまでが初期化
3. **コミット**: `git add -A && git commit -m "chore: init-projectによるPJ初期化"`
4. 本 README はプロジェクト自身の README に書き換えてよい(標準の説明は GuardSmith リポジトリを参照)

以降の通常運用: Issue 起票 → `start-task` → TDD 実装 → `finish-task`。

## 構成

```
├── CLAUDE.md                  ← 雛形(未初期化警告つき。init-project が具体化)
├── DESIGN.md                  ← デザイン仕様の雛形(FE の無い PJ は削除)
├── guard.policy.yaml          ← 検証ポリシー(baseline をタグ固定で extends)
├── guardsmith.vars.yaml       ← プレースホルダ置換値の記録(guard bump の 3-way マージが使う)
├── Makefile                   ← ローカル CI の入口(make ci。終了時に片付けを実行)
├── docker-compose.ci.yml      ← ローカル CI 用 compose(各サービスの image 名を固定)
├── docker/ci/                 ← CI 用 Dockerfile と run-ci.sh
├── .claude/
│   ├── settings.json          ← プラグイン(ponytail / Understand-Anything)の設定
│   ├── agents/                ← エンジニア Agent 雛形(frontend/backend/db/qa)
│   ├── skills/                ← init-project / start-task / finish-task / new-system
│   └── templates/             ← モノレポ用システム別 CLAUDE.md 雛形 / frontend 構成の参照
├── docs/                      ← REQUIREMENTS / ARCHITECTURE / CODING_STANDARDS / DEVELOPMENT_WORKFLOW / SETUP 雛形 + AGENTS / CI_CD / FRONTEND_STANDARDS(標準)
└── .github/                   ← Issue(feature/bug/chore)/ PR テンプレ / workflows/deploy.yml(deploy のみ)
```

## 標準更新への追随

1. `npx @guardsmith/cli bump <tag> --dry-run` — 新タグでの差分と衝突予測を確認する(何も書かない)
2. `npx @guardsmith/cli bump <tag>` — 3-way マージで取り込む。`guard.policy.yaml` の extends タグ・
   `guardsmith.vars.yaml`・CLAUDE.md 末尾スタンプも一緒に更新され、PJ 固有の記述は保持される
3. `npx @guardsmith/cli lint` で確認する。ローカル CI の 3 ファイル(`docker-compose.ci.yml` /
   `Makefile` / `docker/ci/run-ci.sh`)は `guard bump` の対象外なので、各リリースの移行ガイド
   (GuardSmith リポジトリの `docs/migration/`)に沿って手で反映する

## 設計原則(雛形を編集する際の約束)

- **gen: コメント方式**: 各雛形に生成規約(`<!-- gen: ... -->`)を同梱。どのセッションの Claude でも同じ品質で初期化できる。完成版からコメントは削除する
- **契約見出し**: CLAUDE.md の「技術スタック」「よく使うコマンド」「ブランチ戦略」「PJ固有ルール」は agents/skills が参照する。改名・削除禁止(`guard lint` が検証)
- **標準節の固定**: エージェント雛形の「作業フロー」「共通規約」「原則」は共通標準。初期化時の削除・緩和禁止(追記は可)
- **バージョン追跡**: CLAUDE.md 末尾の `<!-- standards: novexar/guardsmith vX.Y.Z -->` を維持し、標準更新時の追随判断に使う
