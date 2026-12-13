const { fullDisplay } = require('./helpers/display-state');
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function widget() {
  const source = fs.readFileSync(path.join(root, 'IncomeWidget.js'), 'utf8');
  expect(source.trimEnd().endsWith('await main()')).toBe(true);
  class Color { static dynamic(a) { return a; } }
  class DateFormatter {
    string(date) {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: this.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
      }).formatToParts(date).map(p => [p.type, p.value]));
      return ['year', 'month', 'day', 'hour', 'minute', 'second'].map(k => parts[k]).join('-');
    }
  }
  const context = vm.createContext({ Color, DateFormatter, Intl, Date, console });
  vm.runInContext(source.replace(/await main\(\)\s*$/, '') +
    '\nglobalThis.api = { calculateDashboard, defaults: DEFAULTS, coverage: APP.calendarCoverage, holidays: [...HOLIDAYS], workdays: [...SPECIAL_WORKDAYS], formatCurrency, formatCompactCurrency };', context);
  return context.api;
}

test.beforeEach(async ({ page }) => {
  const source = fs.readFileSync(path.join(root, 'Income-per-sed-Develop.html'), 'utf8');
  const marker = 'const IncomeClockModules = Object.freeze({';
  expect(source.split(marker)).toHaveLength(2);
  const hook = `window.parity = {
    calendar: () => ACTIVE_CALENDAR,
    calculate: (settings, iso) => {
      applyRuntimeSettings(settings);
      const date = new Date(iso), rates = getRates(date), elapsed = getWorkSeconds(date);
      const todayIncome = elapsed * rates.secondly;
      return { elapsed, todayIncome, monthEarned: getMonthProgress(date, todayIncome, rates).accumulated,
        daily: rates.daily, hourly: rates.hourly, secondly: rates.secondly,
        monthProjection: rates.monthProjection, annualProjection: rates.annualProjection,
        workdays: rates.monthCalendar.totalWorkdays };
    }
  };`;
  // Instrument only the browser response; shipping source remains unchanged.
  await page.route('**/Income-per-sed-Develop.html', route => route.fulfill({
    contentType: 'text/html', body: source.replace(marker, hook + marker)
  }));
  await page.goto('/Income-per-sed-Develop.html');
  await fullDisplay(page);
});

test('builtin calendars agree for every holiday and adjusted workday', async ({ page }) => {
  const api = widget();
  const calendar = await page.evaluate(() => window.parity.calendar());
  expect(calendar.coverage).toMatchObject({ ...api.coverage });
  expect(api.coverage.start).toBe('2026-01-01');
  expect(api.coverage.end).toBe('2027-12-31');
  for (const [left, right] of [[api.holidays, calendar.holidays], [api.workdays, calendar.specialWorkdays]]) {
    expect([...left].sort()).toEqual([...right].sort());
    expect(new Set(left).size).toBe(left.length);
    for (const date of left) {
      expect(new Date(date).toISOString().slice(0, 10)).toBe(date);
      expect(date >= calendar.coverage.start && date <= calendar.coverage.end).toBe(true);
    }
  }
  expect(api.holidays.filter(date => api.workdays.includes(date))).toEqual([]);
  // Check against the notice, not just two copies of the same built-in data.
  const ranges = [[1, 1, 3], [2, 5, 13], [4, 3, 5], [5, 1, 5], [6, 9, 9], [9, 15, 15], [10, 1, 7]];
  const holidays = ranges.flatMap(([month, first, last]) =>
    Array.from({ length: last - first + 1 }, (_, i) => new Date(Date.UTC(2027, month - 1, first + i)).toISOString().slice(0, 10)));
  expect(calendar.holidays.filter(date => date.startsWith('2027-'))).toEqual(holidays);
  expect(calendar.specialWorkdays.filter(date => date.startsWith('2027-'))).toEqual([
    '2027-01-31', '2027-02-14', '2027-05-08', '2027-09-26', '2027-10-09'
  ]);
});

test('2027 workday counts and rest days match the annual schedule', async ({ page }) => {
  const api = widget();
  const counts = [21, 15, 23, 21, 19, 21, 22, 22, 22, 17, 22, 23];
  for (const [i, days] of counts.entries()) {
    const iso = new Date(Date.UTC(2027, i, 1, 2)).toISOString();
    const result = await page.evaluate(({ settings, iso }) => window.parity.calculate(settings, iso), { settings: api.defaults, iso });
    expect(result.workdays, iso).toBe(days);
    expect(api.calculateDashboard(api.defaults, new Date(iso)).workdays, iso).toBe(days);
  }
  for (const [key, working] of [['2026-10-10', true], ['2026-12-31', true], ['2027-01-01', false],
    ['2027-01-30', false], ['2027-01-31', true], ['2027-02-05', false], ['2027-02-14', true], ['2027-12-31', true]]) {
    const iso = key + 'T17:30:00+08:00';
    const result = await page.evaluate(({ settings, iso }) => window.parity.calculate(settings, iso), { settings: api.defaults, iso });
    expect(result.elapsed, key).toBe(working ? 6.5 * 3600 : 0);
    expect(api.calculateDashboard(api.defaults, new Date(iso)).elapsed, key).toBe(result.elapsed);
  }
});

test('widget and page agree on income and elapsed work across all modes', async ({ page }) => {
  const api = widget();
  const dates = ['2026-09-07T08:59:59', '2026-09-07T09:00:00', '2026-09-07T10:30:00',
    '2026-09-07T11:30:00', '2026-09-07T13:29:59', '2026-09-07T13:30:00',
    '2026-09-07T17:30:00', '2026-09-20T14:30:00', '2026-10-01T14:30:00', '2026-09-30T17:30:00',
    '2026-12-31T23:59:59', '2027-01-01T00:00:00', '2027-01-31T17:30:00', '2027-02-05T10:00:00',
    '2027-02-14T14:30:00', '2027-02-28T17:30:00', '2027-10-09T10:00:00', '2027-12-31T17:30:00'];
  for (const incomeMode of ['fixed-monthly', 'annual-average', 'fixed-daily']) {
    const settings = { ...api.defaults, incomeMode };
    for (const date of dates) {
      const iso = date + '+08:00';
      const expected = api.calculateDashboard(settings, new Date(iso));
      const actual = await page.evaluate(({ settings, iso }) => window.parity.calculate(settings, iso), { settings, iso });
      for (const key of Object.keys(actual)) expect(actual[key], `${incomeMode} ${date} ${key}`).toBeCloseTo(expected[key], 6);
    }
  }
});

test('widget currency promotion preserves grouping and rounded units', () => {
  const api = widget();
  for (const [value, expected] of [[999.995, '¥1,000'], [9999.5, '¥1万'], [99999999, '¥1亿'], [100000000, '¥1亿']]) {
    expect(api.formatCompactCurrency(value)).toBe(expected);
  }
  expect(api.formatCurrency(1234567.125)).toBe('¥1,234,567.13');
});
