/**
 * ルート封じ込めの回帰テスト(セキュリティ監査 run-1 の confirmed 3 件)。
 *
 *  1. policy の単一 `path` フィールドが root の外を読める
 *  2. リモート層が `file:` の drift source / root 外の `file:` extends を指定できる
 *  3. 書き込みがツリー内のシンボリックリンクを辿って root の外へ届く
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { create } from "tar";
import { writeAtomically } from "../src/atomic.js";
import { runLint } from "../src/lint.js";
import { loadPolicy } from "../src/resolver.js";
import { PolicyDocument as PolicySchema } from "../src/schema.js";
import { VARS_FILENAME, writeVars } from "../src/vars.js";
import { makeFixtureDir, write } from "./helpers.js";

const cleanupDirs: string[] = [];
afterAll(() => {
  for (const d of cleanupDirs) rmSync(d, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const d = makeFixtureDir(prefix);
  cleanupDirs.push(d);
  return d;
}

/** ディレクトリ junction は Windows でも権限不要。作れない環境ではリンクのテストを飛ばす */
const CAN_LINK = ((): boolean => {
  const probe = makeFixtureDir("gs-link-probe");
  try {
    mkdirSync(join(probe, "target"));
    symlinkSync(join(probe, "target"), join(probe, "link"), "junction");
    return true;
  } catch {
    return false;
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
})();

function policyWith(rule: Record<string, unknown>): unknown {
  return {
    version: 1,
    target: "claude-code",
    rules: [{ id: "t/rule", severity: "error", ...rule }],
  };
}

describe("policy の単一 path フィールドは root 相対のみ", () => {
  const cases: [string, Record<string, unknown>][] = [
    [
      "json-path",
      { check: "json-path", with: { path: "P", assert: [{ query: "$", op: "exists" }] } },
    ],
    ["content-match", { check: "content-match", with: { path: "P", must: ["x"] } }],
    ["max-lines", { check: "max-lines", with: { path: "P", limit: 10 } }],
    ["import-budget", { check: "import-budget", with: { path: "P" } }],
  ];
  const escapes = [
    "../outside.json",
    "docs/../../outside.json",
    "/etc/passwd",
    "C:/Windows/win.ini",
    "c:\\Windows\\win.ini",
    "//host/share/file.json",
    "\\\\host\\share\\file.json",
    "~/.npmrc",
  ];

  for (const [name, rule] of cases) {
    it(`${name}: root の外を指す path はスキーマエラー`, () => {
      for (const p of escapes) {
        const doc = policyWith({ ...rule, with: { ...(rule.with as object), path: p } });
        expect(PolicySchema.safeParse(doc).success, `${name} ${p}`).toBe(false);
      }
    });

    it(`${name}: root 相対の path は通る`, () => {
      const doc = policyWith({
        ...rule,
        with: { ...(rule.with as object), path: ".claude/x.json" },
      });
      expect(PolicySchema.safeParse(doc).success).toBe(true);
    });
  }

  it("paths(配列)も絶対パス・UNC・~ を拒否する", () => {
    for (const p of ["/etc/**", "C:/**", "//host/share/**", "~/**", "!/etc/**"]) {
      const doc = policyWith({ check: "file-exists", with: { paths: [p] } });
      expect(PolicySchema.safeParse(doc).success, p).toBe(false);
    }
  });

  it.skipIf(!CAN_LINK)("json-path はリンク経由で root の外にある実体を読まない", async () => {
    const root = tempDir("gs-jp-root");
    const outside = tempDir("gs-jp-outside");
    write(outside, "secret.json", JSON.stringify({ token: "OUTSIDE-SECRET" }));
    symlinkSync(outside, join(root, "link"), "junction");
    const policy = PolicySchema.parse(
      policyWith({
        check: "json-path",
        with: { path: "link/secret.json", assert: [{ query: "$.token", op: "eq", value: "x" }] },
      }),
    );
    const result = await runLint(policy, root);
    expect(JSON.stringify(result)).not.toContain("OUTSIDE-SECRET");
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].severity).toBe("info");
    expect(result.findings[0].message).toContain("outside the repository root");
  });
});

describe("走査結果は root の外を返さない(スキーマをすり抜ける形の保険)", () => {
  it("ブレースで包んだ絶対パスは読まれない", async () => {
    const root = tempDir("gs-rg-root");
    const outside = tempDir("gs-rg-outside");
    write(outside, "secret.txt", "a\nb\nc\n");
    write(root, "ok.txt", "a\n");
    const abs = join(outside, "secret.txt").replaceAll("\\", "/");
    const policy = PolicySchema.parse(
      policyWith({ check: "max-lines", with: { path: `{${abs},ok.txt}`, limit: 2 } }),
    );
    const result = await runLint(policy, root);
    expect(result.findings).toEqual([]);
  });

  it.skipIf(!CAN_LINK)("content-match はリンク経由で root の外にある実体を読まない", async () => {
    const root = tempDir("gs-rg-root");
    const outside = tempDir("gs-rg-outside");
    write(outside, "secret.md", "FORBIDDEN-WORD");
    write(root, "docs/ok.md", "fine");
    symlinkSync(outside, join(root, "link"), "junction");
    const policy = PolicySchema.parse(
      policyWith({
        check: "content-match",
        with: { path: "**/*.md", must_not: ["FORBIDDEN-WORD"] },
      }),
    );
    const result = await runLint(policy, root);
    expect(result.findings).toEqual([]);
  });

  it.skipIf(!CAN_LINK)("root の中に留まるリンクは従来どおり対象になる", async () => {
    const root = tempDir("gs-rg-root");
    write(root, "docs/real.md", "FORBIDDEN-WORD");
    symlinkSync(join(root, "docs"), join(root, "link"), "junction");
    const policy = PolicySchema.parse(
      policyWith({
        check: "content-match",
        with: { path: "link/*.md", must_not: ["FORBIDDEN-WORD"] },
      }),
    );
    const result = await runLint(policy, root);
    expect(result.findings.map((f) => f.file)).toEqual(["link/real.md"]);
  });

  it("`..` で始まる名前のディレクトリは root の中として扱う", async () => {
    const root = tempDir("gs-rg-root");
    write(root, "..data/settings.json", JSON.stringify({ a: 1 }));
    const policy = PolicySchema.parse(
      policyWith({
        check: "json-path",
        with: { path: "..data/settings.json", assert: [{ query: "$.a", op: "eq", value: 2 }] },
      }),
    );
    const result = await runLint(policy, root);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].severity).toBe("error");
  });
});

/* ---------- リモート層 ---------- */

async function makeTarball(buildContents: (dir: string) => void): Promise<Buffer> {
  const stage = tempDir("gs-rc-tar");
  const top = "repo-1.0.0";
  mkdirSync(join(stage, top), { recursive: true });
  buildContents(join(stage, top));
  const out = join(stage, "out.tgz");
  await create({ file: out, gzip: true, cwd: stage }, [top]);
  return readFileSync(out);
}

function makeFetch(repos: Record<string, Buffer>): typeof fetch {
  return (async (input: unknown) => {
    const m = /^https:\/\/codeload\.github\.com\/([^/]+)\/([^/]+)\/tar\.gz\/refs\/tags\/(.+)$/.exec(
      String(input),
    );
    const buf = m ? repos[`${m[1]}/${m[2]}@${m[3]}`] : undefined;
    if (!buf) return new Response("not found", { status: 404 });
    return new Response(new Uint8Array(buf));
  }) as typeof fetch;
}

const DRIFT_RULE = (source: string): string =>
  [
    "  - id: drift/x",
    "    severity: error",
    "    check: drift",
    "    with:",
    `      source: "${source}"`,
    '      paths: ["*.md"]',
  ].join("\n");

async function loadWithRemote(
  remoteFiles: Record<string, string>,
  localRules = "rules: []",
): Promise<unknown> {
  const tarball = await makeTarball((dir) => {
    for (const [file, text] of Object.entries(remoteFiles)) write(dir, file, text);
  });
  const root = tempDir("gs-rc-proj");
  write(
    root,
    "guard.policy.yaml",
    `version: 1\ntarget: claude-code\nextends:\n  - github:acme/standards@v1.0.0\n${localRules}\n`,
  );
  return loadPolicy(join(root, "guard.policy.yaml"), {
    cacheDir: tempDir("gs-rc-cache"),
    fetchImpl: makeFetch({ "acme/standards@v1.0.0": tarball }),
    token: "",
  });
}

const HEAD = "version: 1\ntarget: claude-code\n";

describe("リモート層は取得したリポジトリの外を参照できない", () => {
  it("リモート層の file: drift source(絶対パス)を拒否する", async () => {
    const outside = tempDir("gs-rc-outside").replaceAll("\\", "/");
    await expect(
      loadWithRemote({ "guard.policy.yaml": `${HEAD}rules:\n${DRIFT_RULE(`file:${outside}`)}\n` }),
    ).rejects.toThrow(/remote policy layer may only use github: sources/);
  });

  it("リモート層の file: drift source(.git などの相対パス)を拒否する", async () => {
    await expect(
      loadWithRemote({ "guard.policy.yaml": `${HEAD}rules:\n${DRIFT_RULE("file:.git")}\n` }),
    ).rejects.toThrow(/drift\/x/);
  });

  it("リモート層がさらに extends した同一リポジトリ内の層でも拒否する", async () => {
    await expect(
      loadWithRemote({
        "guard.policy.yaml": `${HEAD}extends:\n  - file:./inner.yaml\nrules: []\n`,
        "inner.yaml": `${HEAD}rules:\n${DRIFT_RULE("file:.git")}\n`,
      }),
    ).rejects.toThrow(/remote policy layer may only use github: sources/);
  });

  it("リモート層の file: extends はリポジトリの外へ出られない", async () => {
    await expect(
      loadWithRemote({
        "guard.policy.yaml": `${HEAD}extends:\n  - file:../../../../outside.yaml\nrules: []\n`,
      }),
    ).rejects.toThrow(/cannot reference a file outside its repository/);
  });

  it("リモート層の file: extends は同じリポジトリの中なら解決する", async () => {
    const policy = (await loadWithRemote({
      "guard.policy.yaml": `${HEAD}extends:\n  - file:./inner.yaml\nrules: []\n`,
      "inner.yaml": `${HEAD}rules:\n  - id: a/b\n    severity: warn\n    check: file-exists\n    with: { paths: ["README.md"] }\n`,
    })) as { rules: { id: string }[] };
    expect(policy.rules.map((r) => r.id)).toEqual(["a/b"]);
  });

  it("PJ 自身の層の file: drift source は引き続き使える", async () => {
    const policy = (await loadWithRemote(
      { "guard.policy.yaml": `${HEAD}rules: []\n` },
      `rules:\n${DRIFT_RULE("file:./master")}`,
    )) as { rules: { id: string }[] };
    expect(policy.rules.map((r) => r.id)).toEqual(["drift/x"]);
  });
});

/* ---------- 書き込み ---------- */

describe("writeAtomically はシンボリックリンクを辿らない", () => {
  it.skipIf(!CAN_LINK)("リンクになった親ディレクトリ配下への書き込みを拒否する", () => {
    const root = tempDir("gs-wa-root");
    const outside = tempDir("gs-wa-outside");
    symlinkSync(outside, join(root, "docs"), "junction");
    expect(() => writeAtomically(root, [{ file: "docs/a.md", content: "x" }])).toThrow(
      /'docs' is a symbolic link/,
    );
    expect(readdirSync(outside)).toEqual([]);
  });

  it.skipIf(!CAN_LINK)("一時ファイル名の位置にあるリンクを拒否し、リンク先に触れない", () => {
    const root = tempDir("gs-wa-root");
    const outside = tempDir("gs-wa-outside");
    write(outside, "keep.txt", "KEEP");
    symlinkSync(outside, join(root, "a.md.guardsmith.tmp"), "junction");
    expect(() => writeAtomically(root, [{ file: "a.md", content: "x" }])).toThrow(
      /is a symbolic link/,
    );
    expect(readdirSync(outside)).toEqual(["keep.txt"]);
    expect(existsSync(join(root, "a.md"))).toBe(false);
  });

  it.skipIf(!CAN_LINK)("後続の 1 件が拒否されたら、先行分も 1 バイトも書かない", () => {
    const root = tempDir("gs-wa-root");
    const outside = tempDir("gs-wa-outside");
    write(root, "first.md", "ORIGINAL");
    symlinkSync(outside, join(root, "docs"), "junction");
    expect(() =>
      writeAtomically(root, [
        { file: "first.md", content: "CHANGED" },
        { file: "docs/second.md", content: "x" },
      ]),
    ).toThrow(/nothing was applied/);
    expect(readFileSync(join(root, "first.md"), "utf8")).toBe("ORIGINAL");
    expect(existsSync(join(root, "first.md.guardsmith.tmp"))).toBe(false);
    expect(readdirSync(outside)).toEqual([]);
  });

  it.skipIf(!CAN_LINK)("writeVars もリンクを辿らない", () => {
    const root = tempDir("gs-wa-root");
    const outside = tempDir("gs-wa-outside");
    symlinkSync(outside, join(root, `${VARS_FILENAME}.guardsmith.tmp`), "junction");
    expect(() => writeVars(root, { version: 1, standards: "v0.8.0", vars: {} })).toThrow(
      /symbolic link/,
    );
    expect(readdirSync(outside)).toEqual([]);
  });

  it("前回の中断で残った通常ファイルの tmp は置き換えて続行する", () => {
    const root = tempDir("gs-wa-root");
    writeFileSync(join(root, "a.md.guardsmith.tmp"), "STALE");
    writeAtomically(root, [{ file: "a.md", content: "NEW" }]);
    expect(readFileSync(join(root, "a.md"), "utf8")).toBe("NEW");
    expect(existsSync(join(root, "a.md.guardsmith.tmp"))).toBe(false);
  });
});
