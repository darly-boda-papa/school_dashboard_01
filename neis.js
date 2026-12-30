/* NEIS Open API 조회 모듈
 * 인증키를 바꿀 때는 아래 KEY 한 줄만 수정하면 됩니다.
 * 이 파일은 공개되므로 키도 누구나 볼 수 있습니다. */
(function () {
  'use strict';
  const KEY = '940ea11ae66a4bceb24d07290381dd6c';
  const BASE = 'https://open.neis.go.kr/hub/';
  const TIMEOUT = 12000;
  const memory = new Map();

  class NeisError extends Error {}

  function ymd(d) {
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  }

  const MESSAGES = {
    'ERROR-290': 'NEIS 인증키가 유효하지 않습니다. neis.js의 키를 확인해 주세요.',
    'INFO-300': 'NEIS 인증키 사용이 제한되었습니다. 새 키로 교체해 주세요.',
    'ERROR-337': '오늘 NEIS 조회 한도를 넘었습니다. 내일 다시 시도해 주세요.',
  };

  async function request(service, school, params) {
    if (!school.code) return [];
    const query = new URLSearchParams({
      KEY, Type: 'json', pIndex: '1', pSize: '1000',
      ATPT_OFCDC_SC_CODE: school.edu, SD_SCHUL_CODE: school.code, ...params,
    });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
    let json;
    try {
      const res = await fetch(BASE + service + '?' + query, { signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      json = await res.json();
    } catch (e) {
      throw new NeisError('NEIS에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.');
    } finally {
      clearTimeout(timer);
    }
    if (json[service]) return json[service][1].row;
    const code = (json.RESULT && json.RESULT.CODE) || '';
    if (code === 'INFO-200') return [];
    throw new NeisError(MESSAGES[code] || 'NEIS 서버가 오류를 보냈습니다. 잠시 후 다시 시도해 주세요. (' + code + ')');
  }

  /* 같은 날 같은 조회는 한 번만 요청한다. 실패한 요청은 기억하지 않는다. */
  function cached(service, school, params) {
    const key = [ymd(new Date()), service, school.edu, school.code, JSON.stringify(params)].join('|');
    if (!memory.has(key)) {
      const p = request(service, school, params);
      memory.set(key, p);
      p.catch(() => memory.delete(key));
    }
    return memory.get(key);
  }

  function timetableService(school) {
    if (school.level === 3) return 'spsTimetable';
    if (school.kind.includes('초')) return 'elsTimetable';
    if (school.kind.includes('중')) return 'misTimetable';
    if (school.kind.includes('고')) return 'hisTimetable';
    return 'spsTimetable';
  }

  /* 학년도: 3월에 시작 */
  function schoolYear(d = new Date()) {
    return d.getMonth() >= 2 ? d.getFullYear() : d.getFullYear() - 1;
  }

  window.NEIS = {
    NeisError, ymd, schoolYear,

    /* [{date, type, kcal, dishes:[{name, allergy:[번호]}]}] */
    async meals(school, from, to) {
      const rows = await cached('mealServiceDietInfo', school, { MLSV_FROM_YMD: ymd(from), MLSV_TO_YMD: ymd(to) });
      return rows.map((r) => ({
        date: r.MLSV_YMD, type: r.MMEAL_SC_NM || '급식', order: Number(r.MMEAL_SC_CODE) || 9, kcal: r.CAL_INFO || '',
        dishes: String(r.DDISH_NM || '').split(/<br\s*\/?>/i).map((line) => {
          const m = line.match(/\(\s*(\d{1,2}(?:\s*[.,]\s*\d{1,2})*)\s*[.,]?\s*\)\s*$/);
          const nums = m ? m[1].split(/[.,]/).map(Number).filter((n) => n >= 1 && n <= 19) : [];
          return { name: (m ? line.slice(0, m.index) : line).trim(), allergy: nums };
        }).filter((d) => d.name),
      })).sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
    },

    /* 여러 날 이어지는 같은 행사는 한 건으로 합친다. [{name, from, to, grades:[1..6], off}] */
    async schedule(school, from, to) {
      const rows = await cached('SchoolSchedule', school, { AA_FROM_YMD: ymd(from), AA_TO_YMD: ymd(to) });
      const toDate = (s) => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
      const FLAGS = ['ONE', 'TW', 'THREE', 'FR', 'FIV', 'SIX'];
      const last = new Map(), out = [];
      rows.filter((r) => r.EVENT_NM && !/토요\s*휴업일/.test(r.EVENT_NM))
        .sort((a, b) => a.AA_YMD.localeCompare(b.AA_YMD))
        .forEach((r) => {
          const name = r.EVENT_NM.trim(), day = toDate(r.AA_YMD);
          const grades = FLAGS.map((f, i) => (r[f + '_GRADE_EVENT_YN'] === 'Y' ? i + 1 : 0)).filter(Boolean);
          const prev = last.get(name);
          if (prev && (day - prev.to) / 864e5 <= 3.1) {
            prev.to = day;
            prev.grades = [...new Set([...prev.grades, ...grades])].sort();
          } else {
            const ev = { name, from: day, to: day, grades, off: /휴업|공휴/.test(r.SBTR_DD_SC_NM || '') };
            last.set(name, ev);
            out.push(ev);
          }
        });
      return out;
    },

    /* [{course, grade, name, dept}] */
    async classes(school) {
      const rows = await cached('classInfo', school, { AY: String(schoolYear()) });
      const seen = new Map();
      rows.forEach((r) => {
        const c = { course: r.SCHUL_CRSE_SC_NM || '', grade: String(r.GRADE || ''), name: String(r.CLASS_NM || ''), dept: r.DDDEP_NM || '' };
        if (c.name) seen.set([c.course, c.grade, c.dept, c.name].join('|'), c);
      });
      const num = (s) => (/^\d+$/.test(s) ? Number(s) : 999);
      const ORDER = ['유치원', '초등학교', '중학교', '고등학교', '전공과'];
      return [...seen.values()].sort((a, b) =>
        ORDER.indexOf(a.course) - ORDER.indexOf(b.course) || num(a.grade) - num(b.grade) ||
        num(a.name) - num(b.name) || a.name.localeCompare(b.name));
    },

    /* {날짜: {교시: 과목}} */
    async timetable(school, cls, from, to) {
      const params = { TI_FROM_YMD: ymd(from), TI_TO_YMD: ymd(to), GRADE: cls.grade, CLASS_NM: cls.name };
      if (school.level === 3 && cls.course) params.SCHUL_CRSE_SC_NM = cls.course;
      let rows = await cached(timetableService(school), school, params);
      if (cls.dept && rows.some((r) => r.DDDEP_NM === cls.dept)) rows = rows.filter((r) => r.DDDEP_NM === cls.dept);
      const out = {};
      rows.forEach((r) => {
        const subject = String(r.ITRT_CNTNT || '').replace(/^[-*\s]+/, '').trim();
        if (!subject) return;
        const day = (out[r.ALL_TI_YMD] = out[r.ALL_TI_YMD] || {});
        const list = (day[Number(r.PERIO)] = day[Number(r.PERIO)] || []);
        if (!list.includes(subject)) list.push(subject);
      });
      return out;
    },
  };
})();
