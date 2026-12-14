# naver-bridge (주문 연동 서버)

네이버 스마트스토어의 결제 완료 주문을 브릭라이즈로 가져오고, 브릭라이즈 검증을 통과한 주문을 자동으로 **발주확인**하는 작은 서버입니다. 취소·반품 요청도 브릭라이즈 환불 규칙대로 처리하고, 판매자센터에서 송장을 등록하면 택배사·송장번호를 브릭라이즈 관리자 화면에 기록합니다. 서버는 **네이버 클라우드 플랫폼**에 둡니다 (2026-12 결정).

네이버 커머스 API는 커머스API센터에 등록한 **국내 고정 IP**에서만 호출할 수 있습니다. 브릭라이즈 사이트(Vercel)는 IP가 바뀌어서 직접 호출할 수 없기 때문에, 네이버와 통신하는 일만 이 서버가 맡습니다. 주문 코드 저장, 4단계 검증, 관리자 화면은 브릭라이즈 서버에 그대로 있습니다.

```
네이버 ─(결제 완료 주문)→ naver-bridge ─(주문 내용)→ 브릭라이즈 서버: 4단계 검증
네이버 ←(발주확인)───── naver-bridge ←(발주확인할 상품주문번호)─ 브릭라이즈 서버
```

## 하는 일 (1분마다)

1. `last-changed-statuses`로 지난 조회 이후 바뀐 상품주문(결제 완료, 취소·반품·교환 요청·완료, 발송 처리·배송 완료·구매확정)을 찾습니다. 조회 범위를 10분씩 겹쳐서 빠지는 주문이 없게 합니다.
2. `product-orders/query`로 주문 상세(옵션 문구, 주문 코드, 금액, 배송 메모)를 받아 주문번호별로 묶습니다.
3. 브릭라이즈 `POST /api/bridge/orders`로 보냅니다. 브릭라이즈가 주문 코드를 찾아 검증하고, 같은 주문은 다시 와도 한 번만 처리합니다.
4. 통과한 주문만 `product-orders/confirm`으로 **발주확인**합니다(최대 30건씩). 고객 주문 상태가 "상품준비중"으로 바뀝니다. 판매자센터에서 이미 발주확인한 건은 건너뜁니다.
5. 결과를 `POST /api/bridge/confirmations`로, 조회 상태를 `POST /api/bridge/heartbeat`로 보냅니다.
6. `POST /api/bridge/pending-confirms`로 **발주확인 대기** 주문(관리자가 처리 대기에서 바른 코드로 재검증한 주문)을 받아 발주확인합니다. 이미 발주확인됐거나 결제 완료가 아닌 건은 네이버에 요청하지 않습니다. 관리자 화면의 "마지막 동기화"가 이 신호입니다.

불일치(옵션·금액, 코드 없음)는 발주확인하지 않고 관리자 화면의 **처리 대기**에 올라갑니다.

### 발송 처리 (송장 등록 이후)

판매자센터에서 송장을 등록하면(발송 처리) 다음 조회 때 상세 응답의 `delivery`(택배사 코드, 송장번호, 발송일, 배송 완료일)를 `POST /api/bridge/shipments`로 보냅니다. 네이버에 아무것도 보내지 않으므로 `DRY_RUN=1`이어도 실행됩니다.

- 관리자 화면 최근 검증·주문 코드 상태: **발송 완료** (배송이 끝나면 **배송 완료**), 마우스를 올리면 택배사·송장번호
- 작업지시서: "발송 완료 · 12월 11일 · CJ대한통운 123456789012"
- 결제 후 **영업일 5일**(스마트스토어 발송기한과 같음, 주말·공휴일 제외)이 마감이고, 마감 하루 전 영업일까지 송장이 없으면 처리 대기에 **발송 기한 임박·초과** ('D-1' / '오늘 마감' / '영업일 N일 초과'). 취소가 끝난 주문은 빠집니다

### 취소·반품 (브릭라이즈 환불 규칙)

| 요청 | 시점 | 처리 |
|---|---|---|
| 취소 요청 | 택배 발송 전 (결제 완료·상품준비중) | **자동 승인** → 네이버가 전액 환불. 작업지시서에 "작업하지 마세요" 표시 |
| 반품 요청, 단순 변심 사유 | 택배 발송 후 | **자동 거부** (맞춤 제작 상품 안내 문구를 거부 사유로 보냄) |
| 반품 요청, 파손·누락·오배송 등 | 택배 발송 후 | 관리자 화면 처리 대기 → 톡톡으로 확인 후 판매자센터에서 처리 |
| 교환 요청, 발송 후 들어온 취소 요청 | - | 관리자 화면 처리 대기 |

사용한 API: 취소 요청 승인 `POST /v1/pay-order/seller/product-orders/{상품주문번호}/claim/cancel/approve`, 반품 거부 `POST .../{상품주문번호}/claim/return/reject` (공식 문서 확인).

## 리허설 (스토어 개설 전 시험)

네이버 쪽만 가짜로 만들고, 이 서버의 조회·처리 코드와 브릭라이즈 사이트는 실제 것을 써서 흐름을 시험합니다. 커머스 API 키·고정 IP 없이 **내 PC**에서 돌릴 수 있습니다 (Node.js 20 이상).

1. Vercel 환경변수에 `BRIDGE_SECRET`(24자 이상)을 넣고 Redeploy. 같은 값을 이 폴더 `.env`에 `BRICKRISE_URL=https://brickrise.vercel.app`과 함께 넣습니다.
2. 브릭라이즈 사이트에서 시안을 만들고 주문 코드를 받습니다.
3. 아래 명령을 차례로 실행하고, 매번 관리자 화면을 새로고침해 확인합니다.

| 명령 | 시험하는 것 | 관리자 화면 |
|---|---|---|
| `node scripts/rehearsal.js pay BR-2D10-XXXX` | 결제 완료 → 자동 검증 → 발주확인 | 최근 검증 "자동 · 통과 · 발주확인 완료", 코드 "주문 확인" |
| `node scripts/rehearsal.js pay BR-2D10-… --option "평면 15cm"` (옵션 다르게) | 불일치 | 처리 대기 "옵션 불일치" |
| `node scripts/rehearsal.js ship TEST…` | 송장 등록 | "발송 완료", 작업지시서에 택배사·송장번호 |
| `node scripts/rehearsal.js deliver TEST…` | 배송 완료 | "배송 완료" |
| `node scripts/rehearsal.js cancel TEST…` | 발송 전 취소 요청 → 자동 승인 | "취소됨", 작업지시서 "작업하지 마세요" |
| `node scripts/rehearsal.js return TEST…` | 발송 후 단순 변심 반품 → 자동 거부 | 거부 사유 문구가 화면(터미널)에 출력 |
| `node scripts/rehearsal.js return TEST… broken` | 파손 반품 → 관리자 판단 | "취소·반품·교환 요청" 목록 |
| `node scripts/rehearsal.js pay BR-…(한 글자 바꿔)` → 관리자 화면 후보에서 "이 코드로 재검증" → `node scripts/rehearsal.js sync` | 코드 오타 → 후보 코드 → 재검증 → 자동 발주확인 | 처리 대기 후보 → "자동 · 통과 · 발주확인 완료" |

- `TEST…`는 `pay`가 출력한 테스트 주문번호입니다. 한 코드는 한 번만 통과하므로 시나리오마다 새 코드를 받으세요 (같은 사진·옵션이면 같은 코드가 나오니 크기를 바꿔 가며).
- 리허설 주문은 실제 DB에 `TEST`로 시작하는 주문번호로 남습니다. 처리 대기는 '처리 완료'로 닫으면 됩니다.
- 리허설은 동기화 신호를 보내지 않아 "마지막 동기화"는 '기록 없음' 그대로입니다. 그래서 발송 기한 경고(영업일 기준)도 리허설에서는 뜨지 않습니다 (자동 테스트로 확인).

## 준비물

| 항목 | 어디서 |
|---|---|
| 네이버 클라우드 서버 1대 + 공인 IP 1개 | 네이버 클라우드 플랫폼 콘솔. 가장 작은 사양으로 충분. 공인 IP는 월 약 4,032원, 서버 요금은 사양별 공식 요금표 확인. 신규 가입 크레딧(최대 30만 원)으로 테스트 기간 충당 |
| 커머스 API 애플리케이션 ID·시크릿 | 커머스API센터 → 내 스토어 애플리케이션 등록 (스토어 통합매니저 계정) |
| `BRIDGE_SECRET` | 24자 이상 무작위 문자열. 이 서버의 `.env`와 Vercel 환경변수에 **같은 값**으로 넣음 |

## 네이버 클라우드에 설치

콘솔 메뉴 이름은 화면 개편에 따라 조금 다를 수 있습니다. 공식 가이드: [Server 생성 (VPC)](https://guide.ncloud-docs.com/docs/server-create-vpc).

1. **가입·결제 수단 등록:** [네이버 클라우드 플랫폼](https://www.ncloud.com)에 가입하고 결제 수단을 등록합니다. 신규 가입 크레딧이 있는지 확인합니다.
2. **VPC·Subnet:** 콘솔 → VPC에서 VPC 1개와 **Public Subnet** 1개(Internet Gateway 연결)를 만듭니다. 공인 IP는 Public Subnet의 서버에만 붙일 수 있습니다.
3. **서버 생성:** 콘솔 → Server → 서버 생성
   - 리전: 한국 / 이미지: Ubuntu (22.04 이상) / 사양: 가장 작은 것
   - 위에서 만든 VPC와 **Public Subnet** 선택
   - 인증키: 새로 만들어 `.pem` 파일을 안전한 곳에 보관 (관리자 비밀번호 확인에 필요)
   - ACG(방화벽): 들어오는 연결은 **SSH(22번 포트)를 관리자 PC의 IP에서만** 허용. 나가는 연결은 기본값(전체 허용) 유지
4. **공인 IP:** 콘솔 → Server → Public IP → 공인 IP 신청 → 방금 만든 서버에 할당. 이 IP가 **커머스API센터에 등록할 IP**입니다. 서버를 지워도 IP는 남아 있으니, 서버를 새로 만들면 같은 IP를 다시 할당합니다.
5. **접속:** 콘솔 → 서버 선택 → 서버 관리 및 설정 변경 → 관리자 비밀번호 확인(인증키 `.pem` 업로드) → 나온 비밀번호로 접속합니다.

```bash
ssh root@<공인 IP>
```

6. **IP 등록:** 커머스API센터 → 내 스토어 애플리케이션 → 수정 → **API호출 IP**에 4번의 공인 IP를 등록합니다. 서버 안에서 아래 명령으로 나가는 IP가 같은지 확인합니다.

```bash
curl -s https://api.ipify.org
```

7. **Node.js 20 설치:**

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs git
```

8. **코드 받기:** 저장소에서 `LetsGo2/Brickrise/naver-bridge` 폴더만 서버의 `/opt/naver-bridge`로 옮기고 설치합니다.

```bash
useradd --system --home /opt/naver-bridge bridge
```

```bash
git clone --depth 1 https://github.com/wnsgur0091-spec/MyClaude.git /tmp/myclaude && cp -r /tmp/myclaude/LetsGo2/Brickrise/naver-bridge /opt/naver-bridge && rm -rf /tmp/myclaude
```

```bash
cd /opt/naver-bridge && npm ci --omit=dev && chown -R bridge /opt/naver-bridge
```

9. **설정 (`.env`):** `.env.example`을 `.env`로 복사해 채웁니다.

```bash
cp .env.example .env && nano .env
```

   - `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`: 커머스API센터 애플리케이션 값
   - `BRICKRISE_URL`: 브릭라이즈 사이트 주소
   - `BRIDGE_SECRET`: 24자 이상 무작위 문자열 (`openssl rand -hex 32`로 만들 수 있음)
   - `POLL_MINUTES=1`
   - **`DRY_RUN=1`** (처음엔 발주확인·취소 승인·반품 거부를 하지 않고 조회·검증만)
10. **Vercel:** 프로젝트 Settings → Environment Variables에 `BRIDGE_SECRET`을 **9번과 같은 값**으로 추가 → Redeploy.
11. **연결 확인:** 네이버 토큰 발급과 브릭라이즈 연결이 둘 다 성공해야 합니다. 브릭라이즈 관리자 화면 "마지막 동기화"가 "방금"으로 바뀝니다.

```bash
npm run check
```

12. **상시 실행 등록:**

```bash
cp deploy/naver-bridge.service /etc/systemd/system/ && systemctl enable --now naver-bridge
```

```bash
journalctl -u naver-bridge -f
```

13. **테스트 후 실제 처리 켜기:** 테스트 결제로 관리자 화면에 "자동" 검증이 뜨는지 확인한 뒤 `.env`를 `DRY_RUN=0`으로 바꾸고 재시작합니다.

```bash
systemctl restart naver-bridge
```

### 설치 후 체크리스트

- [ ] `.env`의 `BRIDGE_SECRET`과 Vercel의 `BRIDGE_SECRET`이 같은 값
- [ ] 커머스API센터 API호출 IP = 서버 공인 IP
- [ ] `npm run check` 성공, 관리자 화면 "마지막 동기화" 초록색
- [ ] 테스트 결제가 관리자 화면에 "자동"으로 검증됨 (`DRY_RUN=1`)
- [ ] `DRY_RUN=0`으로 바꾼 뒤 테스트 결제가 자동 발주확인되고 고객 화면 "상품준비중"
- [ ] 테스트 결제 취소 요청이 자동 승인됨
- [ ] 판매자센터에서 송장을 등록하면 1~2분 안에 관리자 화면에 "발송 완료"

## 장애 시

- 관리자 화면 "마지막 동기화"가 30분 넘게 멈추거나 빨간색이면: `journalctl -u naver-bridge -n 100`으로 원인을 확인합니다. 그동안은 판매자센터 주문을 관리자 화면에서 **수동 검증**하고 판매자센터에서 직접 발주확인합니다.
- `GW.IP_NOT_ALLOWED` 오류: 서버 IP가 바뀌었거나 등록되지 않았습니다. 2번을 다시 합니다.
- 토큰 오류: 애플리케이션 ID·시크릿을 확인합니다. 커머스 API는 연 2회 이메일 인증이 필요하다는 안내가 있으니, 인증 메일을 놓치지 않게 담당자를 정해 둡니다.
- 서버를 다시 켜면 `state.json`의 위치부터 이어서 조회합니다. 처음부터 다시 조회해도 같은 주문은 브릭라이즈가 중복 처리하지 않습니다.

## 개발

```bash
npm test
```

API 형식은 커머스API센터 공식 문서(인증 토큰 발급, 변경 상품 주문 내역 조회, 상품 주문 상세 내역 조회, 발주 확인 처리)를 따릅니다. `NAVER_API_BASE`는 가짜 네이버 서버로 전체 흐름을 시험할 때만 씁니다.

**실제 스토어에서 확인할 것:** 주문 코드(직접입력형 옵션)가 상세 응답의 `productOption`에 들어오는지 확인하세요. 브릭라이즈는 `productOption`과 `shippingMemo`에서 `BR-…` 코드를 찾습니다. (2026-12-14부터 추가상품 '블럭 10개'는 쓰지 않습니다. 예전 주문에 추가상품이 있어도 금액에만 합산됩니다.)
