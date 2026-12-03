import { readFileSync, renameSync, writeFileSync } from "node:fs";

/** 어디까지 조회했는지(cursor) 저장. 서버를 재시작해도 이어서 조회한다 */
export function loadState(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch { return {}; }
}
export function saveState(file, state) {
  writeFileSync(file + ".tmp", JSON.stringify(state, null, 2));
  renameSync(file + ".tmp", file);
}
