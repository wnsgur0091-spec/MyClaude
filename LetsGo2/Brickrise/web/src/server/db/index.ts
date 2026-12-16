import "server-only";
import { config } from "../config";
import { MemoryStore } from "./memory";
import { PostgresStore } from "./postgres";
import type { Store } from "./types";

const g = globalThis as unknown as { __brickrizeStore?: Store };

/** DATABASE_URL이 있으면 Postgres, 없으면 메모리 저장소 (개발 서버 재시작 시 초기화) */
export function getStore(): Store {
  if (!g.__brickrizeStore) {
    if (config.databaseUrl) g.__brickrizeStore = new PostgresStore(config.databaseUrl);
    else {
      if (config.isProd) console.warn("[brickrize] DATABASE_URL이 없어 메모리 저장소를 사용합니다. 데이터가 유지되지 않습니다.");
      g.__brickrizeStore = new MemoryStore();
    }
  }
  return g.__brickrizeStore;
}

export const storageMode = () => (config.databaseUrl ? "postgres" : "memory");
export type * from "./types";
export { paymentTotal } from "./types";
