/**
 * naver-bridge (주문 연동 서버) 실행
 *   node src/index.js          1분(POLL_MINUTES)마다 계속 조회
 *   node src/index.js --once   한 번만 조회하고 종료
 *   node src/index.js --check  네이버 토큰 발급과 브릭라이즈 연결만 확인
 */
import { BrickriseClient } from "./brickrise.js";
import { config, loadEnv } from "./config.js";
import { NaverClient } from "./naver.js";
import { loadState, saveState } from "./state.js";
import { syncOnce } from "./sync.js";

const VERSION = "0.1.0";
const log = (...a) => console.log(new Date().toISOString(), ...a);

loadEnv();
const cfg = config();
// NAVER_API_BASE는 테스트용 (가짜 네이버 서버로 전체 흐름 확인). 운영에서는 비워 둔다
const naver = new NaverClient({ clientId: cfg.clientId, clientSecret: cfg.clientSecret, log, ...(process.env.NAVER_API_BASE ? { baseUrl: process.env.NAVER_API_BASE } : {}) });
const brickrise = new BrickriseClient({ baseUrl: cfg.brickriseUrl, secret: cfg.bridgeSecret });

async function heartbeat(body) {
  try { await brickrise.post("/api/bridge/heartbeat", { version: VERSION, ...body }); }
  catch (e) { log("동기화 신호 전송 실패:", e.message); }
}

/**
 * 이번 조회에서 네이버에 쓰는 동작(발주확인·취소 승인·반품 거부)을 할지.
 * .env DRY_RUN=1이면 서버 잠금(항상 끔). 아니면 브릭라이즈 관리자 화면의 '자동 처리' 스위치를 따른다.
 * 스위치를 읽지 못하면 안전하게 끈다.
 */
let lastMode = null;
async function decideDryRun() {
  if (cfg.dryRun) return true;
  try {
    const c = await brickrise.post("/api/bridge/control", {});
    return c.autoProcess !== true;
  } catch (e) {
    log("자동 처리 스위치를 읽지 못해 이번 조회는 꺼짐으로 동작:", e.message);
    return true;
  }
}

async function tick() {
  const state = loadState(cfg.stateFile);
  const dryRun = await decideDryRun();
  const mode = cfg.dryRun ? "서버 잠금(DRY_RUN=1)" : dryRun ? "꺼짐" : "켜짐";
  if (mode !== lastMode) { log(`자동 처리: ${mode}`); lastMode = mode; }
  try {
    const r = await syncOnce({ naver, brickrise, state, dryRun, startFrom: cfg.startFrom, log });
    saveState(cfg.stateFile, { ...state, cursor: r.cursor });
    log(`조회 완료: 주문 ${r.ordersSeen}건, 발주확인 ${r.confirmed}건, 실패 ${r.failed}건, 취소·반품 ${r.claimsSeen}건, 발송 ${r.shipmentsSeen}건 (자동 처리 ${mode})`);
    await heartbeat({ ok: true, ordersSeen: r.ordersSeen, polledTo: r.cursor, dryRun, lock: cfg.dryRun });
  } catch (e) {
    log("조회 실패:", e.message);
    await heartbeat({ ok: false, error: e.message, dryRun, lock: cfg.dryRun });
  }
}

const args = process.argv.slice(2);
if (args.includes("--check")) {
  await naver.getToken();
  log("네이버 커머스 API 토큰 발급 성공 (등록한 IP에서 호출됨)");
  const dryRun = await decideDryRun();
  await heartbeat({ ok: true, ordersSeen: 0, dryRun, lock: cfg.dryRun });
  log(`브릭라이즈 연결 성공 · 자동 처리 ${cfg.dryRun ? "서버 잠금(DRY_RUN=1)" : dryRun ? "꺼짐 (관리자 화면에서 켤 수 있음)" : "켜짐"}`);
} else if (args.includes("--once")) {
  await tick();
} else {
  log(`naver-bridge ${VERSION} 시작: ${cfg.pollMinutes}분마다 조회${cfg.dryRun ? ", 서버 잠금(DRY_RUN=1): 네이버에 쓰는 동작 안 함" : ", 자동 처리는 관리자 화면 스위치를 따름"}`);
  let running = false;
  const loop = async () => { if (running) return; running = true; try { await tick(); } finally { running = false; } };
  await loop();
  const timer = setInterval(loop, cfg.pollMinutes * 60_000);
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { clearInterval(timer); log("종료"); process.exit(0); });
}
