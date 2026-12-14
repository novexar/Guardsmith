/** baseline.yaml E2E: 準拠リポジトリ=PASS / 違反リポジトリ=期待どおり検出(旧 test-lint.ts を移行) */
import { readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { runLint, type LintResult } from "../src/lint.js";
import { parsePolicy, type PolicyDocument } from "../src/schema.js";
import { makeFixtureDir, REPO_ROOT, write } from "./helpers.js";

const policyDoc = parsePolicy(
  parse(readFileSync(resolve(REPO_ROOT, "presets/baseline.yaml"), "utf8")),
);
if (!policyDoc.ok) throw new Error(policyDoc.errors.join("; "));
const policy: PolicyDocument = policyDoc.policy;

/** 配布マスターのローカル CI 構成({{CI_IMAGE_PREFIX}} を具体化した PJ 相当) */
const renderStandard = (file: string): string =>
  readFileSync(resolve(REPO_ROOT, "standards", file), "utf8").replaceAll(
    "{{CI_IMAGE_PREFIX}}",
    "acme",
  );
const STANDARD_COMPOSE = renderStandard("docker-compose.ci.yml");
const STANDARD_MAKEFILE = renderStandard("Makefile");

const GOOD_CLAUDE_MD = `# CLAUDE.md — sample
## 技術スタック
React / FastAPI
## よく使うコマンド
npm test
## ブランチ戦略
<type>/<issue番号>-<slug>(例: feature/142-preset-loader)
## PJ固有ルール
なし
<!-- standards: novexar/guardsmith v0.1.0 -->
`;

function buildGood(root: string) {
  write(root, "CLAUDE.md", GOOD_CLAUDE_MD);
  write(
    root,
    ".claude/agents/backend-engineer.md",
    "---\nname: backend-engineer\ndescription: API実装担当\nmodel: sonnet\ntools: Read, Write, Bash\n---\n作業フロー\n",
  );
  write(
    root,
    ".claude/skills/start-task/SKILL.md",
    "---\nname: start-task\ndescription: Issue着手\n---\nintro\n## 手順\nstep1\n## PJ固有手順\n(追記)\n",
  );
  write(
    root,
    ".claude/skills/finish-task/SKILL.md",
    "---\nname: finish-task\ndescription: 完了処理\n---\nintro\n## 手順\nstep1\n## PJ固有手順\n(追記)\n",
  );
  write(root, "docs/overview.md", "docs\n");
  // Understand-Anything の有効化 + ref 固定(knowledge-graph/plugin-enabled の正例)
  write(
    root,
    ".claude/settings.json",
    JSON.stringify({
      permissions: { allow: ["npm test"] },
      extraKnownMarketplaces: {
        "understand-anything": {
          source: { source: "github", repo: "Egonex-AI/Understand-Anything", ref: "v2.9.8" },
        },
      },
      enabledPlugins: { "understand-anything@understand-anything": true },
    }),
  );
  // GuardSmith ランタイム成果物とナレッジグラフ中間生成物の除外
  // (hygiene/guardsmith-artifacts-ignored / knowledge-graph/scratch-ignored の正例)
  write(
    root,
    ".gitignore",
    "node_modules/\n.guardsmith/\n.claude/settings.local.json\n.ua/intermediate/\n.ua/diff-overlay.json\n",
  );
  // コミット済みナレッジグラフ(knowledge-graph/graph-committed の正例)
  write(root, ".ua/knowledge-graph.json", "{}\n");
  write(root, ".ua/meta.json", `{"gitCommitHash":"0000000"}\n`);
  // サードパーティの security-audit スキル(security/audit-skill-installed の正例。
  // マスターに無いファイルだが drift/skills-sync の対象外)
  write(
    root,
    ".claude/skills/security-audit/SKILL.md",
    "---\nname: security-audit\ndescription: Security guidance\n---\n# Security Audit\n",
  );
  write(root, ".claude/skills/security-audit/HUNTING.md", "# Hunting\n");
  // deploy.yml 相当(push main のみ・テスト系ステップ無し)は ci/no-remote-test-workflows に検出されない
  write(
    root,
    ".github/workflows/deploy.yml",
    "name: Deploy\non:\n  push:\n    branches: [main]\njobs:\n  deploy:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo deploy placeholder\n",
  );
  // ローカル CI 構成は配布マスターそのもの(ci/fixed-image-names / ci/cleanup-after-run の正例。
  // baseline とテンプレートの同期もここで保証する)
  write(root, "docker-compose.ci.yml", STANDARD_COMPOSE);
  write(root, "Makefile", STANDARD_MAKEFILE);
}

function buildBad(root: string) {
  buildGood(root);
  // 未初期化テンプレのまま運用(プレースホルダ+警告+gen:コメント+契約見出し欠落)
  write(
    root,
    "CLAUDE.md",
    "> 未初期化テンプレート\n<!-- gen: 置換せよ -->\n# CLAUDE.md — {{PROJECT_NAME}}\n",
  );
  // agent: gen:コメント残存 + tools欠落
  write(
    root,
    ".claude/agents/backend-engineer.md",
    "<!-- gen: 具体化せよ -->\n---\nname: backend-engineer\ndescription: {{BE_STACK}}担当\n---\n",
  );
  // agent: frontmatterは正しいがtools欠落(frontmatterチェック単体の検証用)+ 日付付きmodel ID固定
  write(
    root,
    ".claude/agents/db-engineer.md",
    "---\nname: db-engineer\ndescription: DB担当\nmodel: claude-sonnet-5-20260101\n---\n作業フロー\n",
  );
  // シークレット混入 + 必須skill欠落
  write(root, ".claude/notes.md", 'api_key = "sk1234567890abcdefghij"\n');
  rmSync(join(root, ".claude/skills/finish-task"), { recursive: true });
  // リモートCI違反: pull_request トリガー + テストコマンド(ci/no-remote-test-workflows)
  write(
    root,
    ".github/workflows/test.yml",
    "name: Test\non:\n  pull_request:\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm test\n",
  );
  // v0.8.1 以前の雛形相当: image: 無指定 + 終了時の片付け無し(ci/fixed-image-names / ci/cleanup-after-run)
  write(root, "docker-compose.ci.yml", STANDARD_COMPOSE.replace(/^ {4}image:.*\r?\n/gm, ""));
  write(
    root,
    "Makefile",
    'COMPOSE = docker compose -f docker-compose.ci.yml\nci:\n\tbash docker/ci/run-ci.sh "backend-ci=$(COMPOSE) run --rm --build backend-ci"\n',
  );
  // GuardSmith ランタイム成果物の除外行が両方無い(hygiene/guardsmith-artifacts-ignored)
  write(root, ".gitignore", "node_modules/\ndist/\n");
  // ナレッジグラフ未生成 + プラグインを無効化し ref 固定も外す + security-audit 未導入
  rmSync(join(root, ".ua"), { recursive: true });
  rmSync(join(root, ".claude/skills/security-audit"), { recursive: true });
  write(
    root,
    ".claude/settings.json",
    JSON.stringify({
      permissions: { allow: ["npm test"] },
      extraKnownMarketplaces: {
        "understand-anything": {
          source: { source: "github", repo: "Egonex-AI/Understand-Anything" },
        },
      },
      enabledPlugins: { "understand-anything@understand-anything": false },
    }),
  );
}

let goodRoot: string;
let badRoot: string;
let good: LintResult;
let bad: LintResult;

beforeAll(async () => {
  goodRoot = makeFixtureDir("gs-good");
  badRoot = makeFixtureDir("gs-bad");
  buildGood(goodRoot);
  buildBad(badRoot);
  good = await runLint(policy, goodRoot);
  bad = await runLint(policy, badRoot);
});

afterAll(() => {
  rmSync(goodRoot, { recursive: true, force: true });
  rmSync(badRoot, { recursive: true, force: true });
});

describe("baseline: 収録ルール", () => {
  it("テスト58: 3-way 追随ルール drift/standards-sync を配布する", () => {
    const rule = policy.rules.find((r) => r.id === "drift/standards-sync");
    expect(rule?.check).toBe("drift3");
    expect(rule?.severity).toBe("warn");
    if (rule?.check !== "drift3") throw new Error("unreachable");
    expect(rule.with.source).toBe("github:novexar/guardsmith//standards@v0.9.0");
    expect(rule.with.paths).toEqual([
      "CLAUDE.md",
      "DESIGN.md",
      "docs/**/*.md",
      ".claude/agents/**/*.md",
    ]);
    // 節単位の skills ルールは据え置き(1 リリースで両方の意味を変えない)
    const skills = policy.rules.find((r) => r.id === "drift/skills-sync");
    expect(skills?.check).toBe("drift");
  });

  it("vars ファイルを secret-scan の対象に含める (R6)", () => {
    const rule = policy.rules.find((r) => r.id === "security/no-secrets-in-context");
    if (rule?.check !== "secret-scan") throw new Error("unreachable");
    expect(rule.with.paths).toContain("guardsmith.vars.yaml");
  });

  it("self preset は drift3 を持たない (R12: standards/ は配布マスター)", () => {
    const self = parsePolicy(parse(readFileSync(resolve(REPO_ROOT, "presets/self.yaml"), "utf8")));
    expect(self.ok, self.ok ? "" : self.errors.join("; ")).toBe(true);
    if (!self.ok) return;
    expect(self.policy.rules.some((r) => r.check === "drift3")).toBe(false);
  });
});

describe("baseline: good fixture", () => {
  it("passes", () => {
    expect(good.ok).toBe(true);
  });

  it("drift3 は github: source のまま info スキップされる(warn を増やさない)", () => {
    const hits = good.findings.filter((f) => f.ruleId === "drift/standards-sync");
    expect(hits).toHaveLength(1);
    expect(hits[0].severity).toBe("info");
    expect(hits[0].message).toContain("requires remote fetch");
  });

  it("has zero warn (drift/skills-sync is info-skipped until github: fetch)", () => {
    expect(good.stats.warn).toBe(0);
  });

  it("does not flag alias model (agents/no-pinned-model)", () => {
    expect(good.findings.filter((f) => f.ruleId === "agents/no-pinned-model")).toHaveLength(0);
  });

  it("does not flag deploy-only workflow (ci/no-remote-test-workflows)", () => {
    expect(good.findings.filter((f) => f.ruleId === "ci/no-remote-test-workflows")).toHaveLength(0);
  });

  it("does not flag .gitignore with both exclusion lines (hygiene/guardsmith-artifacts-ignored)", () => {
    expect(
      good.findings.filter((f) => f.ruleId === "hygiene/guardsmith-artifacts-ignored"),
    ).toHaveLength(0);
  });
});

describe("baseline: bad fixture", () => {
  const ids = () => bad.findings.filter((f) => !f.suppressed).map((f) => f.ruleId);

  it("fails", () => {
    expect(bad.ok).toBe(false);
  });

  it("detects missing required file", () => {
    expect(ids()).toContain("structure/required-layout");
  });

  it("detects uninitialized template", () => {
    expect(ids().filter((i) => i === "claude-md/initialized")).toHaveLength(3);
  });

  it("detects missing contract headings", () => {
    expect(ids().filter((i) => i === "claude-md/contract-headings")).toHaveLength(4);
  });

  it("detects agent placeholder/gen comment", () => {
    expect(ids().filter((i) => i === "agents/no-template-placeholder")).toHaveLength(2);
  });

  it("detects frontmatter invalidated by leading comment", () => {
    expect(
      bad.findings.some(
        (f) =>
          f.ruleId === "agents/frontmatter" &&
          f.file?.includes("backend-engineer") &&
          f.message.includes("missing or invalid"),
      ),
    ).toBe(true);
  });

  it("detects agent missing tools", () => {
    expect(
      bad.findings.some(
        (f) =>
          f.ruleId === "agents/frontmatter" &&
          f.file?.includes("db-engineer") &&
          f.message.includes("tools"),
      ),
    ).toBe(true);
  });

  it("detects pinned model id in agent", () => {
    expect(
      bad.findings.some(
        (f) => f.ruleId === "agents/no-pinned-model" && f.file?.includes("db-engineer"),
      ),
    ).toBe(true);
    expect(ids().filter((i) => i === "agents/no-pinned-model")).toHaveLength(1);
  });

  it("detects secret", () => {
    expect(ids()).toContain("security/no-secrets-in-context");
  });

  it("detects remote test workflow (pull_request trigger + test command)", () => {
    const hits = bad.findings.filter(
      (f) => f.ruleId === "ci/no-remote-test-workflows" && f.file?.includes("test.yml"),
    );
    // \bpull_request\b / pnpm test / npm test(pnpm test の部分一致)の3パターンが検出される
    // (deploy.yml 相当が検出されないことは good 側で検証)
    expect(hits).toHaveLength(3);
    expect(hits.every((f) => f.severity === "warn")).toBe(true);
  });

  it("detects missing standards version", () => {
    expect(ids()).toContain("claude-md/standards-version");
  });

  it("detects .gitignore missing both artifact exclusions (hygiene/guardsmith-artifacts-ignored)", () => {
    const hits = bad.findings.filter(
      (f) => f.ruleId === "hygiene/guardsmith-artifacts-ignored" && !f.suppressed,
    );
    // must の2パターン(.guardsmith/ と .claude/settings.local.json)がそれぞれ warn として検出される
    expect(hits).toHaveLength(2);
    expect(hits.every((f) => f.severity === "warn")).toBe(true);
  });
});

describe("knowledge-graph / security-audit ルール", () => {
  const of = (r: LintResult, id: string) => r.findings.filter((f) => f.ruleId === id);

  it("準拠リポジトリでは 4 ルールとも検出しない", () => {
    for (const id of [
      "knowledge-graph/plugin-enabled",
      "knowledge-graph/graph-committed",
      "knowledge-graph/scratch-ignored",
      "security/audit-skill-installed",
    ]) {
      expect(of(good, id), id).toEqual([]);
    }
  });

  it("サードパーティの security-audit スキルを drift/skills-sync の対象にしない", async () => {
    // github: のままだと drift は info でスキップされ走査しない。空のローカルマスターへ
    // 差し替えて実際に走査させ、除外パターンが効いていることを確かめる
    const master = makeFixtureDir("gs-kg-master");
    try {
      const local: PolicyDocument = {
        ...policy,
        rules: policy.rules.map((r) =>
          r.id === "drift/skills-sync" && r.check === "drift"
            ? { ...r, with: { ...r.with, source: `file:${master.replaceAll("\\", "/")}` } }
            : r,
        ),
      };
      const result = await runLint(local, goodRoot);
      const scanned = of(result, "drift/skills-sync").map((f) => f.file);
      // 走査している証拠: マスターに無い PJ 側スキルは報告される
      expect(scanned).toContain(".claude/skills/start-task/SKILL.md");
      expect(scanned.filter((f) => f?.startsWith(".claude/skills/security-audit/"))).toEqual([]);
    } finally {
      rmSync(master, { recursive: true, force: true });
    }
  });

  it("プラグイン無効化と ref 未固定を warn で検出する", () => {
    const hits = of(bad, "knowledge-graph/plugin-enabled");
    expect(hits).toHaveLength(2);
    expect(hits.every((f) => f.severity === "warn")).toBe(true);
  });

  it("グラフ未生成(2 ファイル)と .gitignore の除外行欠落(2 行)を warn で検出する", () => {
    expect(of(bad, "knowledge-graph/graph-committed")).toHaveLength(2);
    expect(of(bad, "knowledge-graph/scratch-ignored")).toHaveLength(2);
  });

  it("security-audit スキル未導入を warn で検出する", () => {
    const hits = of(bad, "security/audit-skill-installed");
    expect(hits).toHaveLength(1);
    expect(hits[0].severity).toBe("warn");
  });

  it("enabledPlugins に項目が無い settings.json も検出する(eq は 0 件で通るため exists と対)", async () => {
    const root = makeFixtureDir("gs-kg-noplugin");
    try {
      write(root, ".claude/settings.json", JSON.stringify({ enabledPlugins: {} }));
      const result = await runLint(policy, root);
      expect(of(result, "knowledge-graph/plugin-enabled")).toHaveLength(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("配布する standards/.claude/settings.json 自身がルールを満たす", async () => {
    const root = makeFixtureDir("gs-kg-dist");
    try {
      write(
        root,
        ".claude/settings.json",
        readFileSync(resolve(REPO_ROOT, "standards/.claude/settings.json"), "utf8"),
      );
      write(root, ".gitignore", readFileSync(resolve(REPO_ROOT, "standards/.gitignore"), "utf8"));
      const result = await runLint(policy, root);
      expect(of(result, "knowledge-graph/plugin-enabled")).toEqual([]);
      expect(of(result, "knowledge-graph/scratch-ignored")).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("ci/fixed-image-names / ci/cleanup-after-run", () => {
  const of = (r: LintResult, id: string) => r.findings.filter((f) => f.ruleId === id);

  /** compose だけ差し替えた PJ を lint し、ci/fixed-image-names の指摘を返す */
  async function lintCompose(compose: string) {
    const root = makeFixtureDir("gs-ci-image");
    try {
      buildGood(root);
      write(root, "docker-compose.ci.yml", compose);
      return of(await runLint(policy, root), "ci/fixed-image-names");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it("配布マスターの compose / Makefile は指摘されない", () => {
    expect(of(good, "ci/fixed-image-names")).toEqual([]);
    expect(of(good, "ci/cleanup-after-run")).toEqual([]);
  });

  it("image: が 1 つも無い compose は must と must_not の両方で warn になる", () => {
    const hits = of(bad, "ci/fixed-image-names");
    expect(hits).toHaveLength(2);
    expect(hits.every((f) => f.severity === "warn")).toBe(true);
  });

  it("片付けの無い Makefile は warn になる", () => {
    const hits = of(bad, "ci/cleanup-after-run");
    expect(hits).toHaveLength(1);
    expect(hits[0].severity).toBe("warn");
  });

  it.each([
    ["先頭のサービスだけ image: が無い", /^ {4}image:.*backend.*\r?\n/m, "backend-ci"],
    ["末尾のサービスだけ image: が無い", /^ {4}image:.*frontend.*\r?\n/m, "frontend-ci"],
  ])("%s", async (_name, drop, service) => {
    const compose = STANDARD_COMPOSE.replace(drop, "");
    const hits = await lintCompose(compose);
    expect(hits).toHaveLength(1);
    // 指摘行は image: を欠くサービスの見出し行
    expect(compose.split(/\r?\n/)[hits[0].line! - 1]).toBe(`  ${service}:`);
  });

  it("CRLF の compose でも同じ結果になる", async () => {
    const crlf = STANDARD_COMPOSE.replace(/\r?\n/g, "\r\n");
    expect(await lintCompose(crlf)).toEqual([]);
    expect(await lintCompose(crlf.replace(/^ {4}image:.*frontend.*\r\n/m, ""))).toHaveLength(1);
  });

  it("image: が build: の後にあっても、build を持たないサービス(既製イメージ)でも指摘されない", async () => {
    const compose =
      "services:\n  app-ci:\n    build:\n      context: .\n\n    image: acme-app-ci\n  db:\n    image: postgres:16\nvolumes:\n  data:\n";
    expect(await lintCompose(compose)).toEqual([]);
  });

  it.each([
    ["行頭のコメント", "# note"],
    ["インデント 2 のコメント", "  # note"],
    ["空白だけの行", "    "],
  ])("build: と image: の間に%sがあっても指摘されない", async (_name, line) => {
    const compose = `services:\n  app-ci:\n    build: .\n${line}\n    image: acme-app-ci\n`;
    expect(await lintCompose(compose)).toEqual([]);
  });

  it.each([
    ["末尾コメント", "  app-ci: # CI 用"],
    ["アンカー", "  app-ci: &ci"],
    ["引用符付きのキー", '  "app-ci":'],
  ])("サービス見出しに%sがあっても image: の欠落を検出する", async (_name, heading) => {
    const compose = `services:\n  db:\n    image: postgres:16\n${heading}\n    build: .\n`;
    const hits = await lintCompose(compose);
    expect(hits).toHaveLength(1);
    expect(hits[0].line).toBe(4);
  });

  it("コメントアウトされた image: は明示とみなさない", async () => {
    const compose =
      "services:\n  db:\n    image: postgres:16\n  app-ci:\n    build: .\n    # image: acme-app-ci\n";
    expect(await lintCompose(compose)).toHaveLength(1);
  });

  /** Makefile だけ差し替えた PJ を lint し、ci/cleanup-after-run の指摘を返す */
  async function lintMakefile(makefile: string) {
    const root = makeFixtureDir("gs-ci-cleanup");
    try {
      buildGood(root);
      write(root, "Makefile", makefile);
      return of(await runLint(policy, root), "ci/cleanup-after-run");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it.each([
    ["--volumes が先", "down --volumes --rmi local", 0],
    ["-v の短縮形", "down -v --rmi local", 0],
    ["--volumes が無い", "down --rmi local", 1],
    ["--rmi local が無い", "down --volumes", 1],
    ["別の行に分かれている", "down\n\techo --rmi local --volumes", 1],
  ])("片付けコマンドの書き方: %s", async (_name, command, expected) => {
    const hits = await lintMakefile(`ci:\n\tdocker compose -f docker-compose.ci.yml ${command}\n`);
    expect(hits).toHaveLength(expected);
  });

  it("細工した入力でも走査時間が入力長に対して膨らまない(ReDoS 対策)", () => {
    const rule = (id: string) => {
      const found = policy.rules.find((r) => r.id === id);
      if (!found || found.check !== "content-match") throw new Error(`rule not found: ${id}`);
      return found.with;
    };
    const image = rule("ci/fixed-image-names");
    const cleanup = rule("ci/cleanup-after-run");
    const n = 20000;
    const cases: [string, string][] = [
      // 旧パターンで 3 乗時間になった形: build: の連続 + 空白だけの行の連続 + image:
      [
        image.must_not![0],
        `services:\n  a:\n${"    build: .\n".repeat(n)}${"    \n".repeat(n)}    image: a\n`,
      ],
      [image.must_not![0], `services:\n${"  a:\n# c\n".repeat(n)}`],
      [image.must![0], "    \n".repeat(n * 4)],
      [cleanup.must![0], "down ".repeat(n) + "--rmi local ".repeat(n)],
    ];
    for (const [pattern, text] of cases) {
      const started = performance.now();
      new RegExp(pattern, "m").exec(text);
      expect(performance.now() - started).toBeLessThan(2000);
    }
  });

  it("Docker CI を持たない PJ(両ファイル無し)は info でスキップされる", async () => {
    const root = makeFixtureDir("gs-no-docker-ci");
    try {
      buildGood(root);
      rmSync(join(root, "docker-compose.ci.yml"));
      rmSync(join(root, "Makefile"));
      const result = await runLint(policy, root);
      for (const id of ["ci/fixed-image-names", "ci/cleanup-after-run"]) {
        const hits = of(result, id);
        expect(hits).toHaveLength(1);
        expect(hits[0].severity).toBe("info");
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("hygiene/guardsmith-artifacts-ignored", () => {
  it("info-skips when .gitignore itself is absent (file-exists の責務)", async () => {
    const root = makeFixtureDir("gs-no-gitignore");
    try {
      const result = await runLint(policy, root);
      const hits = result.findings.filter(
        (f) => f.ruleId === "hygiene/guardsmith-artifacts-ignored",
      );
      expect(hits).toHaveLength(1);
      expect(hits[0].severity).toBe("info");
      expect(hits[0].message).toContain("content-match skipped");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("security/dangerous-permissions", () => {
  it("does not error on settings.json without a permissions key (guard new 配布物と同形)", async () => {
    const root = makeFixtureDir("gs-settings-noperm");
    try {
      write(
        root,
        ".claude/settings.json",
        JSON.stringify({
          $schema: "https://json.schemastore.org/claude-code-settings.json",
          extraKnownMarketplaces: {
            ponytail: { source: { source: "github", repo: "DietrichGebert/ponytail" } },
          },
          enabledPlugins: { "ponytail@ponytail": true },
        }),
      );
      const result = await runLint(policy, root);
      expect(result.findings.filter((f) => f.ruleId === "security/dangerous-permissions")).toEqual(
        [],
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("exemptions", () => {
  it("active exemption suppresses / expired exemption surfaces as error", async () => {
    const withEx: PolicyDocument = {
      ...policy,
      exemptions: [
        {
          rule: "claude-md/initialized",
          reason: "移行中",
          expires: "2099-01-01",
          approved_by: "tech-lead",
        },
        {
          rule: "claude-md/thin-diff",
          reason: "期限切れテスト",
          expires: "2020-01-01",
          approved_by: "tech-lead",
        },
      ],
    };
    const ex = await runLint(withEx, badRoot);
    expect(ex.findings.some((f) => f.ruleId === "claude-md/initialized" && f.suppressed)).toBe(
      true,
    );
    expect(ex.findings.some((f) => f.message.includes("exemption expired"))).toBe(true);
  });
});
