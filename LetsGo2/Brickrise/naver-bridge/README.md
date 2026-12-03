# naver-bridge (주문 연동 서버)

네이버 스마트스토어의 결제 완료 주문을 브릭라이즈로 가져오고, 브릭라이즈 검증을 통과한 주문을 자동으로 **발주확인**하는 작은 서버입니다.

네이버 커머스 API는 커머스API센터에 등록한 **국내 고정 IP**에서만 호출할 수 있습니다. 브릭라이즈 사이트(Vercel)는 IP가 바뀌어서 직접 호출할 수 없기 때문에, 네이버와 통신하는 일만 이 서버가 맡습니다. 주문 코드 저장, 4단계 검증, 관리자 화면은 브릭라이즈 서버에 그대로 있습니다.

```
네이버 ─(결제 완료 주문)→ naver-bridge ─(주문 내용)→ 브릭라이즈 서버: 4단계 검증
네이버 ←(발주확인)───── naver-bridge ←(발주확인할 상품주문번호)─ 브릭라이즈 서버
```

## 하는 일 (5분마다)

1. `last-changed-statuses`로 지난 조회 이후 **결제 완료(PAYED)** 상품주문을 찾습니다. 조회 범위를 10분씩 겹쳐서 빠지는 주문이 없게 합니다.
2. `product-orders/query`로 주문 상세(옵션 문구, 추가상품 수량, 금액, 배송 메모)를 받아 주문번호별로 묶습니다.
3. 브릭라이즈 `POST /api/bridge/orders`로 보냅니다. 브릭라이즈가 주문 코드를 찾아 검증하고, 같은 주문은 다시 와도 한 번만 처리합니다.
4. 통과한 주문만 `product-orders/confirm`으로 **발주확인**합니다(최대 30건씩). 고객 주문 상태가 "상품준비중"으로 바뀝니다. 판매자센터에서 이미 발주확인한 건은 건너뜁니다.
5. 결과를 `POST /api/bridge/confirmations`로, 조회 상태를 `POST /api/bridge/heartbeat`로 보냅니다. 관리자 화면의 "마지막 동기화"가 이 신호입니다.

불일치(옵션·수량·금액, 코드 없음)는 발주확인하지 않고 관리자 화면의 **처리 대기**에 올라갑니다.

## 준비물

| 항목 | 어디서 |
|---|---|
| 국내 클라우드 소형 서버 1대 (서울 리전, 고정 공인 IP) | 예: 네이버 클라우드 플랫폼, AWS Lightsail 서울. Ubuntu 22.04 이상, 가장 작은 사양으로 충분 |
| 커머스 API 애플리케이션 ID·시크릿 | 커머스API센터 → 내 스토어 애플리케이션 등록 (스토어 통합매니저 계정) |
| `BRIDGE_SECRET` | 길고 무작위인 문자열. 이 서버의 `.env`와 Vercel 환경변수에 **같은 값**으로 넣음 |

## 설치

1. 서버의 공인 IP를 확인합니다.

```bash
curl -s https://api.ipify.org
```

2. 커머스API센터 → 내 스토어 애플리케이션 → 수정 → **API호출 IP**에 위 IP를 등록합니다.
3. Node.js 20 이상을 설치하고 코드를 `/opt/naver-bridge`에 둡니다.

```bash
sudo useradd --system --home /opt/naver-bridge bridge
sudo mkdir -p /opt/naver-bridge && sudo chown bridge /opt/naver-bridge
```

```bash
cd /opt/naver-bridge && npm ci --omit=dev
```

4. `.env.example`을 `.env`로 복사해 값을 채웁니다. 처음에는 `DRY_RUN=1`(발주확인 안 함)로 둡니다.
5. Vercel 프로젝트 환경변수에 `BRIDGE_SECRET`을 같은 값으로 추가하고 Redeploy합니다.
6. 연결을 확인합니다. 네이버 토큰 발급과 브릭라이즈 연결이 모두 성공해야 합니다.

```bash
npm run check
```

7. 한 번 조회해 봅니다. 결과는 브릭라이즈 관리자 화면에서 확인합니다.

```bash
npm run once
```

8. 상시 실행으로 등록합니다.

```bash
sudo cp deploy/naver-bridge.service /etc/systemd/system/ && sudo systemctl enable --now naver-bridge
```

```bash
journalctl -u naver-bridge -f
```

9. 테스트 주문으로 검증과 발주확인 흐름을 확인한 뒤 `.env`의 `DRY_RUN=0`으로 바꾸고 재시작합니다.

```bash
sudo systemctl restart naver-bridge
```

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

**실제 스토어에서 확인할 것:** 주문 코드(직접입력형 옵션)가 상세 응답의 `productOption`에 들어오는지 확인하세요. 브릭라이즈는 `productOption`과 `shippingMemo`에서 `BR-…` 코드를 찾습니다. 추가상품 구분값(`productClass`)과 상품명 "블럭 10개"도 실제 값으로 확인하세요.
