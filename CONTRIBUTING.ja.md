# Contributing to GuardSmith

[English](CONTRIBUTING.md) | **日本語**

GuardSmith への貢献に興味を持っていただきありがとうございます。

## 開発環境

- Node.js >= 20 / pnpm >= 10

```bash
pnpm install
pnpm test              # vitest
pnpm test:coverage     # カバレッジ (80% ゲート)
pnpm typecheck         # tsc strict
pnpm lint              # eslint + prettier --check
pnpm guard lint        # セルフ検査 (dogfooding)
```

## 変更の流れ

1. Issue を立てて方針を合意する(小さな修正は PR 直行で可)
2. `develop` 起点で `feature/<topic>` または `fix/<topic>` ブランチを作成(`feature/*` → `develop` → `main`)
3. テストを先に書く(TDD)。カバレッジ 80% 以上を維持
4. Conventional Commits 形式でコミット(`feat:` / `fix:` / `docs:` / `test:` / `chore:` など)
5. PR を作成。CI(lint / typecheck / test / guard lint)が全て GREEN であること

## CI(ハイブリッド方式)

GuardSmith はハイブリッド CI を採用している。メンテナの CI はローカル Docker(`make ci`)で実行し、
GitHub Actions の CI は fork からの外部 PR のみ実行される(同一リポジトリのブランチ PR ではスキップ)。
これは日常 CI で Actions 分数を消費しない方針と、public OSS として外部 PR の自動検証を残す要請を
両立させるための構成である。

- **PR 前に `make ci`(Docker ローカル CI)の通過が必須**。lint / typecheck / test:coverage /
  guard lint を Docker コンテナ内で一括実行し、結果 JSON を `.guardsmith/ci-results/` に出力する
  (前提: GNU make + bash + Docker。Windows は Git Bash / WSL から実行)
- CI イメージは Node 24 + pnpm 10 で、タグは常に `guardsmith-ci`(git worktree が違っても 1 つを
  共有する)。`make ci` の終了時(成功・失敗・中断のいずれでも)に、
  `guardsmith.ci.project=guardsmith` ラベルの付いた旧イメージを削除する
- **外部コントリビュータ(fork からの PR)** は GitHub Actions(External PR CI)が同じ検証を
  自動実行するため、Docker 環境が無くても PR を送れる(ローカルで `pnpm lint` などを
  個別実行しての事前確認は推奨)
- メンテナ自身(同一リポジトリのブランチ)の PR では GitHub Actions は実行されない

## ルール追加・変更時の注意

- `presets/baseline.yaml` のルールを変更する場合、対応する `standards/` テンプレートと
  テストフィクスチャを必ず同期させてください
- `standards/` は配布マスターです。`{{PLACEHOLDER}}` や `gen:` コメントは意図的なものです
- リモート参照(`github:`)はタグ固定が必須です。この制約を緩める変更は受け付けません

## ライセンス

貢献されたコードは [Apache-2.0](LICENSE) の下でライセンスされます。
