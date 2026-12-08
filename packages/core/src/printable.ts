/**
 * 端末・ログへ出す文字列から制御文字を取り除く(見える形に置き換える)。
 *
 * 計画表示(`guard sync` / `guard bump --dry-run`)は書き込み前に利用者が確認する場所だが、
 * そこに出るファイル名・見出し・ルールの説明は、マスターや継承した policy 層が決める。
 * 改行や CR、ESC を含む名前をそのまま出すと、行を隠したり偽の行を作ったりできてしまう。
 * C0 / DEL / C1 を `\xNN` に置き換えて、1 エントリが必ず 1 行に収まるようにする。
 */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

export function printable(text: string): string {
  return text.replace(CONTROL, (c) => {
    const code = c.charCodeAt(0);
    return code <= 0xff
      ? `\\x${code.toString(16).padStart(2, "0")}`
      : `\\u${code.toString(16).padStart(4, "0")}`;
  });
}

/**
 * 複数行のメッセージ用。行の区切り(LF)は保ち、各行の中の制御文字だけを置き換える。
 * エラーメッセージは自前で改行を入れることがあるため、`printable` をそのまま当てると読めなくなる。
 */
export function printableLines(text: string): string {
  return text.split("\n").map(printable).join("\n");
}

/** 制御文字を含むか(tar エントリ名の検査用) */
export function hasControlChar(text: string): boolean {
  CONTROL.lastIndex = 0;
  return CONTROL.test(text);
}
