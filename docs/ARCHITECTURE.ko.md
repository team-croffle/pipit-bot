# 아키텍처

<p align="center"><a href="./ARCHITECTURE.md">English</a></p>

## 아이디어

작은 개발팀은 이미 디스코드에서 지냅니다. Pipit은 팀의 나머지 일상 업무를 그곳으로 가져옵니다 — 누군가를 기다리는 PR과
Issue, 역할과 온보딩, 초대, 통화방에서 함께 듣는 음악까지. 여기저기 흩어진 봇과 설정 파일 대신 웹 대시보드 하나에서
설정합니다.

설계를 이끄는 생각은 세 가지입니다.

- **팀마다 배포는 하나.** 봇, API, 대시보드가 한 프로세스, 한 이미지입니다. 음악 준비만 따로 돕니다.
  ([결정 002](./decisions/002_v0.5.0_one-process.md))
- **봇은 디스코드를 알고, 나머지 일은 계약 뒤에 둔다.** GitHub는 GitHub App으로, 음악은 오디오 파일을 준비하는
  **music worker**로 연결됩니다. 봇은 오디오를 가져오거나 디코딩하지 않으며, 그것이 어디서 오는지 아무것도 가정하지
  않습니다. ([001](./decisions/001_v0.5.0_music-worker.md), [007](./decisions/007_v0.6.0_github-app-and-webhook.md))
- **사람이 바꾸는 것은 모두 대시보드에서.** 설정은 코드가 아니라 데이터이고
  ([003](./decisions/003_v0.5.0_settings-in-json-files.md)), 대시보드는 명령으로 할 수 있는 일을 모두 할 수 있습니다
  ([014](./decisions/014_v0.7.0_music-controls-on-the-dashboard.md)).

## 시스템

![시스템 개요](./img/architecture/01-system-overview.png)

| 구성 요소 | 실행 형태 | 통신 대상 |
| --- | --- | --- |
| **pipit-bot** — 디스코드 봇, HTTP API, 대시보드 | Node.js 프로세스 하나, 컨테이너 하나 | 디스코드 게이트웨이·REST, GitHub API, music worker, OIDC 공급자 |
| **music worker** | 별도 컨테이너, [계약](./music-backend.md)을 구현한 무엇이든 | 봇에게서 작업을 받아 공유 볼륨에 파일을 쓰고 봇에게 콜백 |
| **공유 볼륨** (`STREAM_ROOT`) | 양쪽에 마운트된 Docker 볼륨 | 준비된 PCM 파일 — worker가 쓰고 봇이 읽음 |
| **PostgreSQL** | compose 스택의 컨테이너, 또는 운영자의 것 | 봇이 만들어 내고 계속 쌓는 것([024](./decisions/024_v0.8.0_database.md)) |
| **`data/`** | 봇의 볼륨 | 설정(JSON 파일) |
| **OIDC 공급자** | 팀이 운영하는 것 | 대시보드 로그인, 쓰기 권한용 그룹 |
| **GitHub App** | 조직에 설치 | 웹훅 전송, 봇이 PR·Issue·멤버를 읽게 해 줌 |

리버스 프록시로 공개하는 경로는 대시보드(`/`), API(`/api/*`), GitHub 웹훅(`/webhooks/github`)입니다. music worker의
콜백인 `/internal/*`은 같은 포트를 쓰지만 내부 네트워크에만 두어야 합니다.

## pipit-bot 내부

```
src/
  index.ts            시작: 설정 파일 로드, HTTP 서버 시작, 클라이언트 로그인
  commands/           슬래시 명령(Sapphire) — music/, /remind, /help, …
  listeners/          게이트웨이 이벤트 — 멤버 입장·퇴장, 초대, 반응, 음악 채널 채팅, ready
  interaction-handlers/  음악 배너의 버튼과 재생 입력 창
  preconditions/      명령 가드(음악 채널 전용 등)
  api/                내장 HTTP API(Hono)
    app.ts            앱 구성: 인증, /api/*, 라우트 모듈, 대시보드 정적 파일
    audit-middleware.ts  대시보드에서 바꾼 것을 모두 기록
    routes/           audit, auth, github-notify, github-webhook, invites, music, music-jobs, reaction-roles
    auth/             OIDC 세션, 조회·쓰기 가드, 내부 토큰 가드
    jobs/             음악 작업 레지스트리
  lib/                명령과 API가 함께 쓰는 모든 것
    audit/            감사 로그: 기록, 조회, 보관, 디스코드 기록기
    music/            재생 상태·동작, 음성 연결, 작업 제출, 로컬 파일 추출기, 볼륨
    github/           웹훅 정규화, 발송, 템플릿, 메시지 추적, App 클라이언트, 리마인더
    reaction-roles/   패널과 설정
    embed/            GitHub 템플릿과 리액션 롤 패널이 함께 쓰는 임베드 모델
dashboard/            Vue SPA — dashboard/dist로 빌드되어 / 에서 제공
```

각 부분을 묶는 규칙은 하나입니다. **명령과 API 라우트는 얇게, 같은 `lib/` 함수를 부른다.** `/skip`, 배너의 다음
버튼, 대시보드의 건너뛰기 버튼은 모두 `skipPlayback()`을 실행하고, `/remind`와 리마인더 카드는 같은 리마인더를 실행합니다. 동작은
`lib/`에 한 번만 있습니다.

프로세스 안에는:

- **디스코드 클라이언트** — 슬래시 명령, 버튼·입력 창 핸들러, 게이트웨이 리스너를 가진 Sapphire 클라이언트, 그리고 로컬 파일만 읽는 추출기
  하나를 쓰는 `discord-player`의 `Player`. 파일이 이미 출력 형식이라 플레이어의 오디오 처리 단계는 꺼 두고, 볼륨과(켜져 있으면) 모노는 봇이
  스트리밍하면서 직접 적용합니다 ([015](./decisions/015_v0.7.0_bot-side-volume.md), [021](./decisions/021_v0.7.5_playback-options.md)).
- **HTTP API** — Node HTTP 서버 위의 Hono 앱. 클라이언트가 로그인하기 전에 시작합니다. 대시보드 라우트는 로그인한
  세션이 필요하고, 설정을 바꾸려면 관리자 그룹이어야 합니다. worker 콜백은 내부 토큰이 필요합니다.
- **메모리** — 음악 작업 레지스트리, 플레이어의 대기열과 기록, GitHub 목록의 짧은 캐시, 5분마다 Google에서 읽는 팀
  캘린더의 앞으로 30일([028](./decisions/028_v0.9.0_calendar.md)). 재시작하면 다시 만들어지거나
  사라집니다.
- **데이터베이스** — 추적 중인 GitHub 메시지, 음악 채널 배너 메시지, 초대 통계, 감사 로그, 재생목록, 리액션 롤 패널,
  GitHub ↔ 디스코드 계정 연결([024](./decisions/024_v0.8.0_database.md)), 결산이 SQL로 세는 음악 재생 기록([025](./decisions/025_v0.8.1_music-recap.md)),
  보낸 캘린더 알림(일정과 시점마다 한 줄이라 같은 알림이 두 번 나가지 않음, [029](./decisions/029_v0.9.1_calendar-reminders.md)),
  같은 이유로 이미 본 블로그 글([030](./decisions/030_v0.10.0_blog-feeds.md)).
  저장소마다 시작할 때 행을 메모리로 읽어 두어 읽는 코드는 동기 그대로이고, 바뀐 것은 바로 데이터베이스에 씁니다. 감사 로그만은 기간·분류·글자로 SQL에서 바로 찾습니다.
  마이그레이션은 봇이 시작할 때 적용하고, 전에 쓰던 파일은 한 번 옮긴 뒤 `*.migrated`로 남깁니다.
- **디스크** — `data/` 아래의 설정. 시작할 때 읽고, 바뀔 때 파일 전체를 씁니다(대시보드에 들어갈 수 없을 때 편집기로
  고칠 수 있게).

**기능 스위치**([022](./decisions/022_v0.7.6_feature-switches.md))는 입구 하나, `isEnabled(feature)`를 각 기능이 동작하는
자리에서 읽습니다. 음악이나 GitHub을 켜고 끄면 봇의 슬래시 명령을 켜진 기능의 것으로 바꿉니다 — 시작할 때 프레임워크의 등록
뒤에 한 번, 그리고 바뀔 때마다.

**감사 로그**는 네 곳에서 씁니다 — 기능마다 기록을 챙길 필요가 없도록: 대시보드 변경 뒤의 미들웨어, 모든 슬래시 명령·버튼·입력 창에
답하는 `replyNotice`, GitHub의 `recordDelivery`, 멤버 리스너. 음악은 누가 어떤 기능을 썼는지만 남기고, 곡이나 요청한 내용은 남기지
않습니다([018](./decisions/018_v0.7.2_audit-log.md)).

## 음악 재생

![음악 재생: 요청, 작업, worker, 콜백, 재생](./img/architecture/03-music-flow.png)

![음악 작업 상태](./img/architecture/04-music-job-states.png)

1. 사용자가 곡을 요청합니다 — `/play`, 음악 채널에 친 한 줄, 배너의 재생 입력 창, 또는 대시보드의 재생 입력. 쿼리는 **불투명한 문자열**이라
   봇이 해석하지 않습니다.
2. 봇이 **작업**을 등록하고 music worker에 보냅니다(`POST /v1/jobs`).
3. worker가 오디오를 준비해 공유 볼륨에 `{file}.pcm`을 쓰고, 제목·길이·파일 이름과 함께 `ready`를 콜백합니다 — 또는
   오류와 (선택) 코드를 담아 `failed`를 콜백합니다.
4. 봇이 통화방에서 로컬 파일을 재생합니다. 대기열 끝에, "다음에 재생"이면 맨 앞에.

**검색**은 1단계 앞의 단계입니다: `/search`, 배너의 검색 버튼, 대시보드의 검색 창이 worker에 결과를 최대 5개 묻습니다
(`POST /v1/search`). 결과는 검색한 사람의 것으로 봇에 보관되고, 디스코드와 브라우저는 제목·길이·번호만 보며, 고르면 worker의
값을 그대로 작업의 쿼리로 돌려보냅니다([019](./decisions/019_v0.7.3_track-search.md)).

작업은 언제나 끝납니다 — 준비됨, 실패, 시간 초과, 취소 중 하나로. 대시보드는 최근 작업과 결과를 보여 줍니다
([016](./decisions/016_v0.7.1_music-job-lifecycle.md)). 대기열, 음성 연결, 볼륨은 봇의 것이고 worker는 보지 않습니다.

**재생목록**([020](./decisions/020_v0.7.4_playlists.md))은 곡마다 요청 값을 담아 데이터베이스에 보관하고 — 준비된 파일마다
작업이 ready일 때 기억한 값 — 제목만 보여 줍니다. 재생은 작업을 한꺼번에 쏟지 않습니다: 피더가 준비됐지만 아직 시작하지 않은 곡을
두 개로 유지하며 대기열이 움직일 때 다음 곡을 요청하고, 준비가 먼저 끝난 곡도 재생목록 순서대로 넣습니다. 가져오기는 worker에 요청
하나를 풀어 달라고 하고(`POST /v1/expand`), 검색과 가져오기 중 무엇을 보여 줄지는 worker의 선택 항목 `capabilities`가 정합니다.

**worker 상태**([023](./decisions/023_v0.7.7_worker-status.md)): 같은 health 확인으로 봇은 worker가 살아 있는지도 압니다 — 살아
있으면 5분마다, 꺼져 있으면 10초부터 1분까지, 요청이 닿지 못하면 바로 묻습니다. 요청은 다시 보내지 않고, 대신 배너·명령 답·
대시보드가 worker가 꺼져 있다고 말하며 돌아오면 저절로 평소로 돌아갑니다.

## GitHub 알림

![GitHub 알림: 웹훅 경로와 리마인드 경로](./img/architecture/05-github-flow.png)

1. GitHub App이 이벤트를 `/webhooks/github`로 보내고, 서명을 검증합니다.
2. 이벤트를 하나의 형태(항목, 행위자, 기다리는 사람들)로 **정규화**하고 **라우팅**합니다: 저장소의 채널과 켜진 이벤트,
   또는 물려받는 기본값.
3. 이벤트의 **템플릿**이 임베드와 평문 줄을 만듭니다. 임베드 안의 멘션은 아무도 알림을 받지 않으므로 멘션은 평문 줄에
   둡니다 ([008](./decisions/008_v0.6.4_embed-notifications.md)).
4. 여는 이벤트는 메시지를 게시하고 **추적**합니다. 같은 항목의 이후 변화는 새로 게시하지 않고 그 메시지를 수정합니다
   ([009](./decisions/009_v0.6.4_one-message-per-item.md)).
5. 모든 수신과 결과는 대시보드가 보여 주는 짧은 기록에 남습니다.

리마인더는 반대 방향입니다. `/remind`는 그 순간 GitHub에서 항목을 읽어 아직 기다리고 있는 사람을 부릅니다
([012](./decisions/012_v0.6.6_reminders-read-github-on-demand.md)).

## 대시보드

Vue 3 단일 페이지 앱(Vite, reka-ui 기반 shadcn-vue, Tailwind)으로, `dashboard/dist`에 빌드되어 봇이 제공합니다. 봇의
OIDC 클라이언트로 로그인하고([004](./decisions/004_v0.5.0_dashboard-sign-in-with-oidc.md)) `/api/*`하고만 통신합니다.
실시간 화면은 폴링하며 WebSocket은 없습니다. 모든 페이지가 하나의 디자인 시스템과 같은 선택 창 규칙을 씁니다
([011](./decisions/011_v0.6.4_dashboard-design-system.md), [013](./decisions/013_v0.6.8_lists-are-not-authoritative.md)).

## 배포

- 릴리즈마다 이미지 하나 — 릴리즈 워크플로가 빌드해 컨테이너 레지스트리에 올립니다
  ([005](./decisions/005_v0.5.0_releases-by-workflow.md)).
- compose 파일이 봇과, 공유 볼륨으로 이어진 music worker, PostgreSQL을 실행하고, `data/`는 봇의 볼륨입니다.
  백업은 데이터베이스와 `data/` 두 곳입니다.
- 환경 변수에는 배포 사실과 비밀만 둡니다(디스코드 토큰, OIDC, GitHub App, `INTERNAL_TOKEN`, `MUSIC_WORKER_URL`,
  `STREAM_ROOT`, `DATABASE_HOST` 등 또는 `DATABASE_URL`). 나머지는 모두 대시보드에서 설정합니다.

## 앞으로

방향은 [로드맵](./ROADMAP.ko.md)에 있습니다. 데이터베이스(v0.8)가 자리 잡았으니, 다음 기능들 — 월말 결산, 캘린더, 투표 — 은 같은 데이터를
여러 곳에서 읽습니다.