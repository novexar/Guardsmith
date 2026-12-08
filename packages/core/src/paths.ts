/**
 * アセットルート解決 — presets/ と standards/ の探索基点。
 * 開発時(workspace): packages/core/src → ../../.. = リポジトリルート(構造が一致するときだけ)
 * 公開パッケージ: <pkg>/dist → .. = パッケージルート(prepack で presets/standards を同梱)
 * Releases バンドル: guard.mjs と同階層に presets/standards を同梱 → HERE 自身
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * 探索順は「このファイルに近い順」。以前はリポジトリルート(3 階層上)を最初に見ていたが、
 * npm で導入した場合その位置は利用側の `node_modules`、バンドルでは展開先の上位ディレクトリに
 * なり、そこに無関係な `presets/` があると同梱の baseline とテンプレートが黙って置き換わる。
 * 開発時のリポジトリルートは、構造が一致するとき(`<root>/packages/core` がこのパッケージ)だけ使う。
 */
const PACKAGE_ROOT = resolve(HERE, "..");
const DEV_ROOT = resolve(HERE, "../../..");
const IS_DEV_LAYOUT =
  resolve(DEV_ROOT, "packages", "core") === PACKAGE_ROOT &&
  existsSync(resolve(DEV_ROOT, "pnpm-workspace.yaml"));

const CANDIDATES = [HERE, ...(IS_DEV_LAYOUT ? [DEV_ROOT] : []), PACKAGE_ROOT];

export const ASSET_ROOT =
  CANDIDATES.find((c) => existsSync(resolve(c, "presets"))) ?? CANDIDATES[0];
