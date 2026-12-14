# GuardSmith 自身のローカル CI(Docker)— CONTRIBUTING.md の CI 節を参照
# 前提: GNU make + bash + Docker(Windows は Git Bash または WSL から実行する)
# 結果 JSON: .guardsmith/ci-results/<UTCタイムスタンプ>.json と latest.json
# (スキーマは standards/docs/CI_CD.md と同一)

# イメージ名は固定(worktree が違っても同じタグを上書きし、イメージを増やさない)
IMAGE = guardsmith-ci
LABEL = guardsmith.ci.project=guardsmith
# 終了時の片付け: 再ビルドでタグが外れた旧 CI イメージのみ削除(ラベルで限定)。
# 成功・失敗・中断のいずれでも run-ci.sh が実行する
CI_CLEANUP = docker image prune -f --filter label=$(LABEL)
RUN_CI = CI_CLEANUP='$(CI_CLEANUP)' bash docker/ci/run-ci.sh

.PHONY: ci

ci:
	$(RUN_CI) \
		"build=docker build -f docker/ci/Dockerfile -t $(IMAGE) --label $(LABEL) ." \
		"lint=docker run --rm $(IMAGE) pnpm lint" \
		"typecheck=docker run --rm $(IMAGE) pnpm typecheck" \
		"test-coverage=docker run --rm $(IMAGE) pnpm test:coverage" \
		"guard-lint=docker run --rm $(IMAGE) pnpm guard lint"
