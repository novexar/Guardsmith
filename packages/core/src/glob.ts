/**
 * glob ヘルパー — lint / sync の全ファイル走査をここに集約する。
 *
 * 採用方式: fast-glob の `ignore` で走査を枝刈りし、結果を ignore パッケージ(kaelzhang)で
 *           最終フィルタする(= .gitignore と同じ意味論で判定する)。
 *
 * 検討して不採用にした案: globby の `gitignore: true`
 *   globby は内部で fast-glob を走らせた「結果」を ignore パッケージでフィルタする実装で、
 *   走査そのものは枝刈りされない。5,000 ファイルの疑似 .venv を含む fixture の実測では
 *   ignore 無し 8.6ms に対し globby 30.5ms(全階層の .gitignore 探索が加わるため逆に遅い)、
 *   本方式 0.7ms。本対応の主目的が「巨大な無関係ディレクトリを走査しないこと」のため不採用。
 *
 * 正確性の優先順位:
 *   1. git が追跡するファイルを誤って除外しない → 判定の正は ignore パッケージによる最終フィルタ
 *   2. 走査の枝刈り(速度)                       → 安全に変換できる行だけを fast-glob へ渡す
 *
 * 枝刈りと否定(`!`)の関係:
 *   深い階層の .gitignore の否定は、浅い階層の除外行を打ち消しうる。打ち消される可能性がある
 *   行から枝刈りパターンを作ると、git が追跡するファイルを走査前に落としてしまう(最終フィルタ
 *   では救えない)。そこで、除外行 L(ファイル F)について **F 自身と F 配下の .gitignore の
 *   否定行 N** を集め、N が「L がマッチするパスそのものを再包含しうる」なら L から枝刈り
 *   パターンを一切作らない。判定は最終セグメント(パスの最後の要素)の互換性で行う:
 *     - 双方リテラル      → 完全一致で衝突
 *     - 片方だけ glob     → micromatch.isMatch(リテラル, glob) で衝突判定
 *     - 双方 glob         → 保守的に衝突とみなす
 *   F より上位(ancestor)の否定は、より深い F の除外行が勝つため無視してよい。
 *   例:
 *     - ルート `build` + `sub/.gitignore` の `!build` → 衝突。git は sub/build を追跡するので
 *       枝刈りしてはいけない
 *     - ルート `out/` + `deep/.gitignore` の `!out/keep` → 非衝突(`out` ≠ `keep`)。git は
 *       『除外されたディレクトリ配下は再包含できない』ため deep/out/keep を追跡しない
 *     - ルート `node_modules/` + `standards/.gitignore` の `!.env.example` → 非衝突。
 *       本リポジトリの枝刈りは維持される
 *
 * その他の制約(いずれも「枝刈りしない」に倒れるだけで、除外判定の正確性は最終フィルタが担保する):
 *   - `{} () \` を含む行は gitignore と fast-glob(micromatch)で意味が異なりうるため使わない。
 *   - ネストした .gitignore の探索自体もルート .gitignore 由来の枝刈りパターンで行う。
 *     git も除外済みディレクトリには降りず、その配下の .gitignore を読まないため挙動は一致する。
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import fg from "fast-glob";
import ignoreFactory from "ignore";
import micromatch from "micromatch";

/** git が追跡しないため常に除外するパス */
export const ALWAYS_IGNORED: readonly string[] = ["**/.git/**"];

export interface GlobOptions {
  /** policy の ignore(glob)。fast-glob の ignore にそのまま渡す */
  ignore?: readonly string[];
  /** ローカルの .gitignore を尊重するか(既定 true) */
  gitignore?: boolean;
}

export interface GlobScope {
  /** 走査の基点(絶対パス) */
  readonly root: string;
  /** fast-glob へ渡す ignore(枝刈り用) */
  readonly fgIgnore: readonly string[];
  /** 結果の最終フィルタ(true = 除外)。root 相対の posix パスを受け取る */
  readonly isIgnored: (relPath: string) => boolean;
}

/** .gitignore 1ファイル分。base は root 相対の posix ディレクトリ(ルートは "") */
export interface GitignoreFile {
  readonly base: string;
  readonly lines: readonly string[];
}

/**
 * 走査スコープを作る。1回の lint / sync につき1度だけ作り、全ルールで使い回すこと
 * (.gitignore の探索・読込を1回に抑えるため)。
 */
export async function createGlobScope(root: string, options: GlobOptions = {}): Promise<GlobScope> {
  const base = [...ALWAYS_IGNORED, ...(options.ignore ?? [])];
  if (options.gitignore === false) {
    return { root, fgIgnore: base, isIgnored: () => false };
  }

  const rootLines = readGitignore(join(root, ".gitignore"));
  const rootFile: GitignoreFile[] = rootLines.length > 0 ? [{ base: "", lines: rootLines }] : [];
  // 探索時点ではネストした否定行をまだ知らないため、ルート由来の枝刈りだけで .gitignore を探す
  // (git も除外済みディレクトリには降りず、その配下の .gitignore を読まない)
  const discoveryIgnore = [...base, ...derivePrunePatterns(rootFile)];
  const files = [...rootFile, ...(await collectNestedGitignoreFiles(root, discoveryIgnore))];
  if (files.length === 0) {
    return { root, fgIgnore: base, isIgnored: () => false };
  }

  // 最終的な枝刈りは全 .gitignore の否定行を踏まえて作り直す(ルート行の採否が変わりうる)
  return {
    root,
    fgIgnore: [...base, ...derivePrunePatterns(files)],
    isIgnored: createIgnoreMatcher(files),
  };
}

/**
 * .gitignore 群から除外判定関数を作る(root 相対の posix パスを受け取り、true = 除外)。
 * ignore パッケージは後から add した行が優先される(= git の「後勝ち」)。深い .gitignore ほど
 * 優先度が高いため、深さの昇順に安定ソートしてから add する。
 * fast-glob の列挙順は保証されないので、この正規化が無いと深い `!keep.log` が
 * 浅い `*.log` に負けることがある。
 */
export function createIgnoreMatcher(files: readonly GitignoreFile[]): (relPath: string) => boolean {
  const ordered = [...files].sort((a, b) => baseDepth(a.base) - baseDepth(b.base));
  const matcher = ignoreFactory().add(
    ordered.flatMap((f) => f.lines.map((line) => rebaseLine(line, f.base))),
  );
  return (relPath) => relPath.length > 0 && matcher.ignores(relPath);
}

/** base のセグメント数(ルートは 0) */
function baseDepth(base: string): number {
  return base === "" ? 0 : base.split("/").length;
}

/** スコープに従ってファイルを列挙する(root 相対の posix パス) */
export async function globFiles(
  scope: GlobScope,
  patterns: readonly string[],
  options: { onlyFiles?: boolean } = {},
): Promise<string[]> {
  const hits = await fg([...patterns], {
    cwd: scope.root,
    dot: true,
    ignore: [...scope.fgIgnore],
    ...(options.onlyFiles === undefined ? {} : { onlyFiles: options.onlyFiles }),
  });
  const inside = createRootGuard(scope.root);
  return hits.filter((p) => inside(p) && !scope.isIgnored(p));
}

/**
 * root 相対パスが「文字列上も実体としても」root の配下にあるかを判定する関数を作る。
 *
 * スキーマは `..` や絶対パスのパターンを落とすが、`{/etc/passwd,x}` のようなブレース展開や、
 * ツリー内のリンクは文字列検査をすり抜ける。policy は remote extends から継承されうるので、
 * 走査結果の側でも root の外を指すものを必ず捨てる(lint の読み取りと sync の書き込みの両方に効く)。
 */
export function createRootGuard(root: string): (relPath: string) => boolean {
  let realRoot: string | undefined;
  return (relPath) => {
    if (isAbsolute(relPath) || escapes(relPath) || isGitInternal(relPath)) return false;
    try {
      realRoot ??= realpathSync(root);
      const rel = relative(realRoot, realpathSync(join(root, relPath)));
      // 実体側でも判定する(ルート内のリンクが `.git` を指している場合を拾う)
      return !isAbsolute(rel) && !escapes(rel) && !isGitInternal(rel);
    } catch {
      return false; // 実体を確かめられないもの(壊れたリンク等)は対象にしない
    }
  };
}

/**
 * パスのどこかに git の管理ディレクトリ(`.git`)に当たる要素があるか。
 *
 * ALWAYS_IGNORED の glob 除外は書き方に依存する(`.git/./config` は一致しない)うえ、
 * 大文字小文字を区別しないボリュームでは `.GIT`、8.3 短縮名が有効なら `GIT~1`、Windows では
 * 末尾のドットや空白を落とした `.git.` も同じディレクトリを指す。`.git/hooks` への書き込みは
 * 次の git 操作でのコード実行になるため、名前を正規化して判定し、読み取りも書き込みも拒否する。
 */
export function isGitInternal(relPath: string): boolean {
  return relPath.split(/[\\/]/).some((segment) => {
    // NTFS の代替データストリーム(`.git::$INDEX_ALLOCATION`)は `:` の前が実体
    // macOS(HFS+ / APFS)は無視可能なコードポイント(ZWNJ 等)を落とし、互換文字(全角ピリオド等)を
    // 畳んで比較するため、同じ正規化を先にかける
    const name = segment
      .split(":")[0]
      .normalize("NFKC")
      .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
      .replace(/[. ]+$/, "")
      .toLowerCase();
    return name === ".git" || /^git~\d+$/.test(name);
  });
}

/** 相対パスが親ディレクトリへ出るか(`..foo` という名前は出ない) */
function escapes(rel: string): boolean {
  return rel === ".." || rel.startsWith("../") || rel.startsWith(`..${sep}`);
}

/* ---------- .gitignore の収集 ---------- */

/** ルート以外の .gitignore を集める(ルート分は呼び出し側が読み込み済み) */
async function collectNestedGitignoreFiles(
  root: string,
  discoveryIgnore: readonly string[],
): Promise<GitignoreFile[]> {
  const found = await fg("**/.gitignore", {
    cwd: root,
    dot: true,
    onlyFiles: true,
    ignore: [...discoveryIgnore],
  });
  const files: GitignoreFile[] = [];
  for (const rel of found) {
    const idx = rel.lastIndexOf("/");
    if (idx < 0) continue; // ルートの .gitignore は読み込み済み
    const lines = readGitignore(join(root, rel));
    if (lines.length > 0) files.push({ base: rel.slice(0, idx), lines });
  }
  return files;
}

/**
 * .gitignore を行配列にする(空行・コメント・末尾空白を除去)。存在しなければ空配列。
 * 読めた/読めないを取り違えると走査範囲が静かに変わるため、読取失敗は原因パスを添えて投げる
 * (黙って空扱いにはしない)。
 */
function readGitignore(path: string): string[] {
  if (!existsSync(path)) return [];
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    throw new Error(`failed to read .gitignore: ${path}: ${(e as Error).message}`);
  }
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/, ""))
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

/* ---------- 意味論変換 ---------- */

/** ネストした .gitignore の行を root 基準の gitignore パターンへ書き換える */
function rebaseLine(line: string, base: string): string {
  if (base === "") return line;
  const negated = line.startsWith("!");
  const body = negated ? line.slice(1) : line;
  const anchored = isAnchored(body);
  const core = body.startsWith("/") ? body.slice(1) : body;
  // 非アンカーの行は「その .gitignore 配下の任意の深さ」を意味する
  const rebased = anchored ? `${base}/${core}` : `${base}/**/${core}`;
  return negated ? `!${rebased}` : rebased;
}

/** 先頭 `/` があるか、末尾以外に `/` を含む行はアンカー扱い(git の規則) */
function isAnchored(body: string): boolean {
  const withoutTrailingSlash = body.endsWith("/") ? body.slice(0, -1) : body;
  return body.startsWith("/") || withoutTrailingSlash.includes("/");
}

/* ---------- 枝刈りパターンの生成 ---------- */

/** gitignore と fast-glob(micromatch)で解釈が食い違いうる文字 */
const UNSAFE_FOR_FASTGLOB = /[{}()\\]/;

/** 1行から得られる枝刈りパターン */
interface PrunePattern {
  /** マッチしたディレクトリの配下。深い否定に覆されないため常に使える */
  readonly contents: string;
  /** マッチした要素そのもの。深い否定に再包含されうるため条件付きで使う */
  readonly entry?: string;
}

/** パターンの最終セグメント(比較用) */
interface Segment {
  readonly text: string;
  /** glob メタ文字を含まないか */
  readonly literal: boolean;
}

/**
 * 枝刈りパターンを作る。
 * 自身および配下の .gitignore の否定行に打ち消されうる行は、枝刈りに使わない。
 */
function derivePrunePatterns(files: readonly GitignoreFile[]): string[] {
  const patterns: string[] = [];
  for (const file of files) {
    const negations = files
      .filter((f) => isSelfOrDescendant(f.base, file.base))
      .flatMap((f) => f.lines.filter((line) => line.startsWith("!")))
      .map((line) => finalSegment(line.slice(1)));

    for (const line of file.lines) {
      if (line.startsWith("!")) continue;
      const p = toFastGlobIgnore(line, file.base);
      if (p === null) continue;
      const target = finalSegment(line);
      if (negations.some((n) => segmentsCollide(target, n))) continue;
      patterns.push(p.contents);
      if (p.entry !== undefined) patterns.push(p.entry);
    }
  }
  return patterns;
}

/** candidate が ancestor 自身、または ancestor の配下か */
function isSelfOrDescendant(candidate: string, ancestor: string): boolean {
  if (ancestor === "") return true;
  return candidate === ancestor || candidate.startsWith(`${ancestor}/`);
}

/** gitignore パターンの最終セグメントを取り出す(先頭 `/`・末尾 `/` は除去) */
function finalSegment(pattern: string): Segment {
  let body = pattern.endsWith("/") ? pattern.slice(0, -1) : pattern;
  if (body.startsWith("/")) body = body.slice(1);
  const idx = body.lastIndexOf("/");
  const seg = idx < 0 ? body : body.slice(idx + 1);
  return { text: unescapeGitignore(seg), literal: isLiteralSegment(seg) };
}

/** エスケープされていない glob メタ文字を含まないか */
function isLiteralSegment(seg: string): boolean {
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if ("*?[]{}".includes(c)) return false;
  }
  return true;
}

/** gitignore のエスケープ(`\#` 等)を外す */
function unescapeGitignore(seg: string): string {
  return seg.replace(/\\(.)/g, "$1");
}

/** 除外行の最終セグメントと否定行の最終セグメントが同じパスを指しうるか(保守的判定) */
function segmentsCollide(target: Segment, negation: Segment): boolean {
  if (target.literal && negation.literal) return target.text === negation.text;
  if (target.literal) return micromatch.isMatch(target.text, negation.text, { dot: true });
  if (negation.literal) return micromatch.isMatch(negation.text, target.text, { dot: true });
  return true; // 双方 glob は交差判定が難しいため衝突扱い(= 枝刈りしない)
}

/** .gitignore の1行を fast-glob の ignore パターンへ変換する(安全に変換できない行は null) */
function toFastGlobIgnore(line: string, base: string): PrunePattern | null {
  if (line.startsWith("!") || UNSAFE_FOR_FASTGLOB.test(line)) return null;
  const dirOnly = line.endsWith("/");
  const body = dirOnly ? line.slice(0, -1) : line;
  const anchored = isAnchored(line);
  const core = body.startsWith("/") ? body.slice(1) : body;
  if (core.length === 0) return null;

  const prefix = base === "" ? "" : `${base}/`;
  const head = anchored ? `${prefix}${core}` : `${prefix}**/${core}`;
  // micromatch の `**` は0セグメントにもマッチするため `<head>/**` は <head> 自身も巻き込む。
  // 1セグメント以上を要求する `<head>/**/*` で「配下だけ」を表す。
  // ディレクトリ限定の行は同名ファイルを除外してはならないので entry を持たない。
  return dirOnly ? { contents: `${head}/**/*` } : { contents: `${head}/**/*`, entry: head };
}
