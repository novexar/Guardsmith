# gen: ローカル CI 実行用 Makefile(init-project で PJ のスタックへ具体化する)
# gen: FE / BE の片方しか無い PJ は、不要なターゲットを削除し、ci ターゲットから
#      該当ジョブを取り除く。ジョブ名は CI 結果 JSON の jobs[].name になる。
# gen: CI_IMAGE_PREFIX は docker-compose.ci.yml の {{CI_IMAGE_PREFIX}} と同じ値にする。
# 前提: GNU make + bash + Docker(Windows は Git Bash または WSL から実行する)
# 結果 JSON: .guardsmith/ci-results/<UTCタイムスタンプ>.json と latest.json(詳細: docs/CI_CD.md)

CI_IMAGE_PREFIX = {{CI_IMAGE_PREFIX}}
COMPOSE = docker compose -f docker-compose.ci.yml
# 終了時の片付け(成功・失敗・中断のいずれでも run-ci.sh が実行する。詳細: docs/CI_CD.md)
#   - down: この実行(worktree)のネットワーク・ボリュームと、compose がビルドした CI イメージを削除
#   - image prune: 片付けが走らなかった実行の残り(タグが外れた本 PJ の旧 CI イメージ)を削除(ラベルで限定)
# --remove-orphans は付けない(同じディレクトリの開発用 compose のコンテナとイメージまで消してしまう)
# イメージは毎回消えるが、レイヤーはビルドキャッシュに残るため次回のビルドは速い
# (キャッシュの総量は Docker Engine の builder GC で上限を付ける)
CI_CLEANUP = $(COMPOSE) down --rmi local --volumes; \
	docker image prune -f --filter label=guardsmith.ci.project=$(CI_IMAGE_PREFIX)
RUN_CI = CI_CLEANUP='$(CI_CLEANUP)' bash docker/ci/run-ci.sh

.PHONY: ci ci-backend ci-frontend

# 全ジョブ実行(BE → FE の順。失敗した時点で打ち切り、結果 JSON を出力)
ci:
	$(RUN_CI) \
		"backend-ci=$(COMPOSE) run --rm --build backend-ci" \
		"frontend-ci=$(COMPOSE) run --rm --build frontend-ci"

ci-backend:
	$(RUN_CI) "backend-ci=$(COMPOSE) run --rm --build backend-ci"

ci-frontend:
	$(RUN_CI) "frontend-ci=$(COMPOSE) run --rm --build frontend-ci"
