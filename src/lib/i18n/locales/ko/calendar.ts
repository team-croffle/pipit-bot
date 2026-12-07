import type { calendar as en } from '../en/calendar.js';

/** 팀 캘린더 (v0.9.0) — 한국어. */
export const calendar: typeof en = {
  titleToday: '오늘 일정',
  titleWeek: '앞으로 7일 일정',
  titleKind: '{{range}} — {{kind}}',
  today: '오늘',
  allDay: '종일',
  untilDay: '{{date}}까지',
  untitled: '(제목 없음)',
  more_one: '…외 {{count}}건',
  more_other: '…외 {{count}}건',
  empty: '일정이 없습니다.',
  noCalendars: '등록된 캘린더가 없습니다. 대시보드에서 추가하세요.',
  unreadable: '지금은 캘린더를 읽을 수 없습니다. 이유는 대시보드에서 볼 수 있습니다.',
  someUnreadable_one: '캘린더 {{count}}개를 읽지 못했습니다',
  someUnreadable_other: '캘린더 {{count}}개를 읽지 못했습니다',
  footer: '날짜 기준: {{zone}}',
  whenToday: '오늘',
  whenTomorrow: '내일',
  whenInDays_one: '{{count}}일 뒤',
  whenInDays_other: '{{count}}일 뒤',
  sampleTitle: '샘플 일정',
  sampleLocation: '회의실 A',
  sampleNote: '샘플 내용으로 보낸 시험 알림입니다.',
  kind: {
    birthday: '생일',
    meeting: '회의',
    release: '릴리즈',
    team: '팀 일정',
  },
};
