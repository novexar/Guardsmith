# CI/CD 運用 — {{PROJECT_NAME}}

<!-- gen: 本ファイルは Novexar 標準の CI/CD 方針。init-project で {{PROJECT_NAME}} を置換し、
     「PJ 固有の運用差分」節のみ PJ に合わせて追記する。方針そのものの緩和・削除は禁止。 -->

## 方針(Novexar 標準)

**日常の CI はローカル Docker で実行し、GitHub Actions にテスト系ワークフローを置かない。**
GitHub Actions は `main` への push 時の deploy のみに使う(private リポジトリの Actions 分数を消費しないため)。

## ブランチ × CI 対応表

| ブランチ | CI | 実行方法 |
|---|---|---|
| feature / bug | ローカル Docker | `make ci`(finish-task スキルの品質ゲート) |
| develop(統合) | ローカル Docker | マージ前に PR 作成者が `make ci` を通す |
| main | CI なし(deploy のみ) | `.github/workflows/deploy.yml`(push 時) |

## main で CI をしない理由と前提条件

`main` へ入るコードは、develop 上で **同一コンテナ・同一コマンド**(`make ci`)を通過済みである。
Docker イメージでツールチェーンが固定されているため、「別環境では通らない」リスクが小さく、
main で再実行しても分数を消費するだけで新しい情報が得られない。

この前提が成り立つ条件(崩す運用をしない):

- `main` へのマージは **develop からの PR のみ**(feature から直接 main へ入れない)
- develop へのマージ前に必ず `make ci` を通す(finish-task スキルの品質ゲート)
- CI のツールチェーンを変えるときは Dockerfile(docker/ci/)を更新し、同一 PR で `make ci` を通す

## ブランチ保護の推奨設定

- `main`: 直接 push 禁止 / PR 必須(develop からのみ)/ レビュー 1 名以上
- `develop`: 直接 push 禁止 / PR 必須
- GitHub の required status checks は使わない(リモート CI が無いため)。
  代わりに PR テンプレートのチェックリストで `make ci` 通過を宣言する

## 使い方

```bash
make ci           # 全ジョブ(backend-ci → frontend-ci)+ 結果 JSON 出力
make ci-backend   # バックエンドのみ
make ci-frontend  # フロントエンドのみ
```

- 前提: GNU make + bash + Docker。**Windows は Git Bash または WSL から実行する**(PowerShell / cmd 不可)
- 実体は `docker/ci/run-ci.sh` が `docker compose -f docker-compose.ci.yml` の各サービスを実行する
- 失敗したジョブがあると exit 1(以降のジョブは実行されない)
- 終了時に片付けが走る(「ディスク使用量の抑制」を参照)。片付けの失敗は警告のみで、CI の結果には影響しない

## ディスク使用量の抑制(Novexar 標準)

git worktree で並行作業すると、Compose のプロジェクト名(既定はディレクトリ名)が worktree ごとに変わる。
イメージ名を明示していないと worktree の数だけ別タグのイメージが作られ、消されないまま残る。
以下の 3 点を守る(1・2 は雛形に実装済み。削除・緩和しない)。

| 対策 | 内容 | 実装場所 |
|---|---|---|
| イメージ名を固定する | 各サービスに `image: <PJ名>-backend-ci` のように明示する。worktree が違っても同じタグを上書きする | `docker-compose.ci.yml` |
| CI 終了時に片付ける | `docker compose down --rmi local --volumes` と、タグが外れた本 PJ の旧 CI イメージの削除を、成功・失敗・中断のいずれでも実行する | `Makefile`(`CI_CLEANUP`)→ `docker/ci/run-ci.sh` |
| ビルドキャッシュに上限を付ける | Docker Engine の設定で builder の GC を有効にする(下記。端末ごとに 1 回) | 各自の Docker 設定 |

- 片付けで消えるのは、その実行のネットワーク・ボリュームと、compose がビルドした CI イメージである。
  イメージは毎回消えるが、レイヤーはビルドキャッシュに残るため次回のビルドは速い
  (だからキャッシュ側に上限が要る)。片付けが走らなかった実行(強制終了など)が残した旧イメージは、
  次回の片付けが `guardsmith.ci.project` ラベルで本 PJ のものに限定して削除する
- 片付けに `--remove-orphans` を足さない。同じディレクトリに開発用の `docker-compose.yml` がある PJ では、
  稼働中の開発用コンテナとそのイメージまで削除される(Compose のプロジェクト名が同じため)
- イメージ名の固定は、片付けが走らなかったときの保険である。名前が固定なら、残っても次の実行が
  同じタグを上書きするので、worktree の数だけ増えることがない
- baseline の `ci/fixed-image-names`(`image:` の明示)と `ci/cleanup-after-run`(終了時の片付け)が
  `guard lint` でこの 2 点を検査する(warn)
- CI 用 compose にサービスを追加するときは、必ず `image:` と `build.labels` を同じ形で付ける
- 同じタグを共有するため、依存マニフェストが異なる複数の worktree で `make ci` を**同時に**実行すると、
  互いのイメージを上書きし合う。並行実行は避けるか、完了を待ってから次を実行する

ビルドキャッシュの上限(Docker Desktop は Settings → Docker Engine、Linux は `/etc/docker/daemon.json`):

```json
{
  "builder": { "gc": { "enabled": true, "defaultKeepStorage": "20GB" } }
}
```

`defaultKeepStorage` は新しい Docker Engine で `defaultReservedSpace` に改称されている。
設定画面で警告が出る場合は、使用中のバージョンのドキュメントに従って読み替える。

## CI 結果 JSON

`make ci` は結果を `.guardsmith/ci-results/<UTCタイムスタンプ>.json` に出力し、
同内容を `.guardsmith/ci-results/latest.json` にも書く(外部ツールは latest.json を読む)。

> **リポジトリへのコミット/プッシュ禁止**: `.guardsmith/` 配下の結果 JSON は
> リポジトリ名・ブランチ名・コミット SHA 等の **PJ 固有情報**を含むため、リポジトリへ
> コミット/プッシュしないこと。`.gitignore` で除外済みであり、baseline の
> `hygiene/guardsmith-artifacts-ignored` が除外行の存在を検査する。

スキーマ:

```json
{
  "provider": "docker_local",
  "repo": "owner/name",
  "ref": "feature/142-preset-loader",
  "commit_sha": "…",
  "status": "success",
  "started_at": "2026-09-16T10:00:00+09:00",
  "finished_at": "2026-09-16T10:03:12+09:00",
  "jobs": [{ "name": "backend-test", "status": "success", "duration_sec": 88 }]
}
```

- `repo`: `git remote get-url origin` から抽出した owner/name(取得不可なら `unknown`)
- `ref` / `commit_sha`: 実行時点の git ブランチ名 / コミット SHA
- `status` / `jobs[].status`: `success` | `failure`(全ジョブ成功のときのみ全体 success)
- `started_at` / `finished_at`: ISO 8601(実装は UTC の `Z` 表記で出力する)
- `jobs[].duration_sec`: ジョブ所要秒数(整数)

## PJ 固有の運用差分

<!-- gen: デプロイ先・環境(staging/prod)・リリース手順など PJ 固有の CI/CD 差分をここに記載。無ければ「特記事項なし」 -->
- {{CICD_DIFFS}}
