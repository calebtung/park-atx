(function (root) {
  const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const DAY_INDEX = {
    sun: 0, sunday: 0,
    mon: 1, monday: 1,
    tue: 2, tues: 2, tuesday: 2,
    wed: 3, wednesday: 3,
    thu: 4, thur: 4, thurs: 4, thursday: 4,
    fri: 5, friday: 5,
    sat: 6, saturday: 6,
  };

  const ZILKER_SEASON_START = {
    2025: "2025-03-08",
    2026: "2026-03-14",
    2027: "2027-03-13",
  };

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function ymd(date) {
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  }

  function nthWeekdayOfMonth(year, month, weekday, n) {
    const first = new Date(year, month, 1);
    const offset = (weekday - first.getDay() + 7) % 7;
    return new Date(year, month, 1 + offset + (n - 1) * 7);
  }

  function lastWeekdayOfMonth(year, month, weekday) {
    const last = new Date(year, month + 1, 0);
    const offset = (last.getDay() - weekday + 7) % 7;
    return new Date(year, month, last.getDate() - offset);
  }

  function observedFixed(year, month, day) {
    const d = new Date(year, month, day);
    if (d.getDay() === 0) return new Date(year, month, day + 1);
    if (d.getDay() === 6) return new Date(year, month, day - 1);
    return d;
  }

  function austinHolidays(year) {
    const days = [
      observedFixed(year, 0, 1),
      nthWeekdayOfMonth(year, 0, 1, 3),
      nthWeekdayOfMonth(year, 1, 1, 3),
      lastWeekdayOfMonth(year, 4, 1),
      observedFixed(year, 5, 19),
      observedFixed(year, 6, 4),
      nthWeekdayOfMonth(year, 8, 1, 1),
      observedFixed(year, 10, 11),
      nthWeekdayOfMonth(year, 10, 4, 4),
      new Date(nthWeekdayOfMonth(year, 10, 4, 4).getTime() + 86400000),
      observedFixed(year, 11, 24),
      observedFixed(year, 11, 25),
    ];
    return new Set(days.map(ymd));
  }

  function laborDay(year) {
    return nthWeekdayOfMonth(year, 8, 1, 1);
  }

  function zilkerSeasonStart(year) {
    if (ZILKER_SEASON_START[year]) {
      const [y, m, d] = ZILKER_SEASON_START[year].split("-").map(Number);
      return new Date(y, m - 1, d);
    }
    const march15 = new Date(year, 2, 15);
    const delta = (march15.getDay() + 1) % 7;
    return new Date(year, 2, 15 - delta);
  }

  function inZilkerSeason(date) {
    const year = date.getFullYear();
    const start = zilkerSeasonStart(year);
    const end = laborDay(year);
    const stamp = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    return stamp >= start.getTime() && stamp <= end.getTime();
  }

  function isAustinHoliday(date) {
    return austinHolidays(date.getFullYear()).has(ymd(date));
  }

  function normalizeHours(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    s = s.replace(/^legacy:\s*/i, "");
    s = s.replace(/;\s*city page.*$/i, "");
    s = s.replace(/_/g, "-");
    s = s.replace(/\s+/g, " ");
    s = s.replace(/\bTues\b/gi, "Tue");
    s = s.replace(/\bTu\b/gi, "Tue");
    s = s.replace(/\bThurs\b/gi, "Thu");
    s = s.replace(/\bThur\b/gi, "Thu");
    s = s.replace(/\bMidnight\b/gi, "12MID");
    s = s.replace(/\bMid\b/gi, "12MID");
    s = s.replace(/12\s*MID/gi, "12MID");
    s = s.replace(/(\d)\s+(AM|PM)/gi, "$1$2");
    s = s.replace(/Mon-\s+/gi, "Mon-");
    s = s.replace(/Sat-(\d)/gi, "Sat: $1");
    s = s.replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s+(\d)/gi, "$1: $2");
    s = s.replace(/(\d(?:AM|PM|MID))\s+((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s*:)/gi, "$1, $2");
    s = s.replace(/(\d)(AM|PM|MID)-/gi, "$1$2-");
    return s.trim();
  }

  function parseClock(token, fallbackMeridiem) {
    if (!token) return null;
    const t = token.trim().toUpperCase().replace(/\s+/g, "");
    if (t === "ALLDAY") return { minutes: 0, allDay: true };
    if (t === "12MID" || t === "MID" || t === "24:00") return { minutes: 24 * 60, midnightEnd: true };
    const m = t.match(/^(\d{1,2})(?::(\d{2}))?(AM|PM|MID)?$/);
    if (!m) return null;
    let hour = Number(m[1]);
    const minute = Number(m[2] || 0);
    let mer = m[3] || fallbackMeridiem || "";
    if (mer === "MID") return { minutes: 24 * 60, midnightEnd: true };
    if (!mer) {
      if (hour === 12) mer = "PM";
      else if (hour >= 1 && hour <= 7) mer = "PM";
      else mer = "AM";
    }
    if (mer === "AM") {
      if (hour === 12) hour = 0;
    } else if (mer === "PM") {
      if (hour !== 12) hour += 12;
    }
    return { minutes: hour * 60 + minute };
  }

  function expandDays(spec) {
    const cleaned = spec.replace(/\s+/g, "");
    if (!cleaned) return [];
    if (/^eventdays$/i.test(cleaned)) return ["event"];
    const parts = cleaned.split(",");
    const days = new Set();
    for (const part of parts) {
      const range = part.split("-");
      if (range.length === 1) {
        const idx = DAY_INDEX[range[0].toLowerCase()];
        if (idx == null) return null;
        days.add(idx);
      } else if (range.length === 2) {
        const a = DAY_INDEX[range[0].toLowerCase()];
        const b = DAY_INDEX[range[1].toLowerCase()];
        if (a == null || b == null) return null;
        let i = a;
        days.add(i);
        while (i !== b) {
          i = (i + 1) % 7;
          days.add(i);
        }
      } else {
        return null;
      }
    }
    return Array.from(days).sort((x, y) => x - y);
  }

  function parseTimeRanges(text) {
    const ranges = [];
    const chunks = text.split(/\s*(?:&|,)\s*/).filter(Boolean);
    for (const chunk of chunks) {
      if (/^all day$/i.test(chunk.trim())) {
        ranges.push({ start: 0, end: 24 * 60, overnight: false, allDay: true });
        continue;
      }
      const m = chunk.trim().match(/^(.+?)\s*-\s*(.+)$/);
      if (!m) return null;
      let end = parseClock(m[2], null);
      let startMer = null;
      if (end && end.midnightEnd) startMer = "PM";
      else if (end && end.minutes >= 12 * 60) startMer = "PM";
      const start = parseClock(m[1], startMer);
      if (!start || !end) return null;
      let startMin = start.minutes;
      let endMin = end.minutes;
      if (end.midnightEnd) endMin = 24 * 60;
      const overnight = endMin <= startMin;
      ranges.push({ start: startMin, end: overnight ? endMin + 24 * 60 : endMin, overnight, allDay: false });
    }
    return ranges;
  }

  function parseHours(raw) {
    const original = String(raw || "").trim();
    const normalized = normalizeHours(original);
    const result = {
      raw: original,
      normalized,
      eventDays: false,
      windows: [],
      parseOk: false,
    };
    if (!normalized) return result;

    const withDayLists = normalized.replace(
      /\b((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:\s*,\s*(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat))+)\s*:/gi,
      function (match, list) {
        return list.replace(/\s*,\s*/g, "+") + ":";
      }
    );

    const pieces = withDayLists.split(/\s*,\s*/).map((p) => p.trim()).filter(Boolean);
    let lastDays = null;
    let lastEvent = false;

    for (const piece of pieces) {
      let days = lastDays;
      let eventDays = lastEvent;
      let timeText = piece;
      const headed = piece.match(/^(Event Days|(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:\s*[-+]\s*(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat))*)\s*:\s*(.+)$/i);
      const trailingDays = piece.match(/^(\d.+?)\s+((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:\s*-\s*(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat))*)$/i);

      if (headed) {
        const daySpec = headed[1].replace(/\+/g, ",");
        timeText = headed[2];
        if (/^event days$/i.test(daySpec)) {
          eventDays = true;
          days = [0, 1, 2, 3, 4, 5, 6];
        } else {
          eventDays = false;
          days = expandDays(daySpec);
        }
      } else if (trailingDays) {
        timeText = trailingDays[1];
        days = expandDays(trailingDays[2]);
        eventDays = false;
      }

      if (!days) return result;
      const ranges = parseTimeRanges(timeText);
      if (!ranges) return result;
      lastDays = days;
      lastEvent = eventDays;
      if (eventDays) result.eventDays = true;
      for (const range of ranges) {
        result.windows.push({
          days: days.slice(),
          start: range.start,
          end: range.end,
          overnight: range.overnight,
          allDay: range.allDay,
          eventDays,
        });
      }
    }

    result.parseOk = result.windows.length > 0;
    return result;
  }

  function minutesNow(date) {
    return date.getHours() * 60 + date.getMinutes();
  }

  function windowActive(window, date) {
    const dow = date.getDay();
    const mins = minutesNow(date);
    if (window.allDay) return window.days.indexOf(dow) !== -1;
    if (!window.overnight) {
      return window.days.indexOf(dow) !== -1 && mins >= window.start && mins < window.end;
    }
    const endToday = window.end - 24 * 60;
    if (window.days.indexOf(dow) !== -1 && mins >= window.start) return true;
    const yesterday = (dow + 6) % 7;
    return window.days.indexOf(yesterday) !== -1 && mins < endToday;
  }

  function austinNow(date) {
    const src = date || new Date();
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(src);
    const get = (type) => parts.find((p) => p.type === type).value;
    const weekday = get("weekday");
    const map = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
      date: new Date(
        Number(get("year")),
        Number(get("month")) - 1,
        Number(get("day")),
        Number(get("hour")),
        Number(get("minute")),
        Number(get("second"))
      ),
      weekday: map[weekday],
      label: new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Chicago",
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(src),
    };
  }

  function zoneStatus(zone, nowInfo) {
    const now = nowInfo || austinNow();
    const parsed = zone._hours || parseHours(zone.hours);
    const inHours = parsed.windows.some((w) => windowActive(w, now.date));
    const tier = zone.pricing_tier;

    if (tier === "zilker_seasonal") {
      const season = inZilkerSeason(now.date);
      const weekendOrHoliday = now.date.getDay() === 0 || now.date.getDay() === 6 || isAustinHoliday(now.date);
      if (!season) {
        return {
          paid: false,
          code: "free",
          label: "Free now",
          detail: "Zilker paid season is over until the first Saturday of Spring Break.",
          parsed,
        };
      }
      if (!weekendOrHoliday) {
        return {
          paid: false,
          code: "free",
          label: "Free now",
          detail: "Zilker parking is paid on Saturdays, Sundays, and official holidays during the season.",
          parsed,
        };
      }
      if (inHours) {
        return {
          paid: true,
          code: "paid",
          label: "Paid now",
          detail: "Zilker seasonal weekend/holiday rate is in effect.",
          parsed,
        };
      }
      return {
        paid: false,
        code: "free",
        label: "Free now",
        detail: "Outside posted Zilker enforcement hours.",
        parsed,
      };
    }

    if (parsed.eventDays || tier === "q2_event") {
      if (inHours) {
        return {
          paid: false,
          code: "event",
          label: "Event days",
          detail: "Paid only on Q2 Stadium event days during posted hours. Check the event calendar and posted signs.",
          parsed,
        };
      }
      return {
        paid: false,
        code: "free",
        label: "Free now",
        detail: "Outside Q2 event-day enforcement hours.",
        parsed,
      };
    }

    if (!parsed.parseOk) {
      return {
        paid: false,
        code: "unknown",
        label: "Hours unclear",
        detail: "Could not parse the posted hours for this zone.",
        parsed,
      };
    }

    if (inHours) {
      return {
        paid: true,
        code: "paid",
        label: "Paid now",
        detail: "Current Austin time is inside this zone's enforcement hours.",
        parsed,
      };
    }
    return {
      paid: false,
      code: "free",
      label: "Free now",
      detail: "Current Austin time is outside this zone's enforcement hours.",
      parsed,
    };
  }

  const api = {
    DAY_NAMES,
    parseHours,
    zoneStatus,
    austinNow,
    inZilkerSeason,
    isAustinHoliday,
    zilkerSeasonStart,
    laborDay,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.ParkHours = api;
})(typeof window !== "undefined" ? window : globalThis);
