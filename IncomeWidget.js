// Income-per-sed · Scriptable Widget
// Product 2.8.1; widget 2.8.1; delivery 20261212.1.
// Header time is the income snapshot time, not a live clock.
// Place this file and Income-per-sed-Push.html in iCloud Drive/Scriptable.
//
// v2.5.3 (2026-09-29)
// - Align Scriptable settings validation with the HTML income modes.
// - Harden HTML settings readback with transaction checksum/schema checks.
// - Improve accessory widgets, zero-progress rendering, preview flow and calendar-expiry warning.

const APP = {
  version: "2.8.1",
  timeZone: "Asia/Shanghai",
  settingsFile: "IncomeWidget-settings.json",
  htmlCandidates: [
    "Income-per-sed-Push.html"
  ],
  settingsSchema: 3,
  transactionSchema: 2,
  deliveryRevision: "20261212.1",
  sourceBuild: "widget-20261212.1",
  refreshMinutes: {
    working: 1,
    transition: 3,
    idle: 12
  },
  calendarCoverage: {
    start: "2026-01-01",
    end: "2027-12-31",
    version: "cn-mainland-2026-2027-v1"
  },
  design: "intrinsic-readout-spacing"
}

const DEFAULTS = {
  monthlyIncome: 7296.70,
  dailyIncome: 336.77,
  annualWorkDays: 260,
  incomeMode: "fixed-monthly", // fixed-monthly | annual-average | fixed-daily
  schedule: {
    morningStart: "09:00",
    morningEnd: "11:30",
    afternoonStart: "13:30",
    afternoonEnd: "17:30"
  }
}

const SPECIAL_WORKDAYS = new Set([
  "2026-01-04", "2026-02-14", "2026-02-28",
  "2026-05-09", "2026-09-20", "2026-10-10",
  "2027-01-31", "2027-02-14", "2027-05-08", "2027-09-26", "2027-10-09"
])

const HOLIDAYS = new Set([
  "2026-01-01", "2026-01-02", "2026-01-03",
  "2026-02-15", "2026-02-16", "2026-02-17", "2026-02-18",
  "2026-02-19", "2026-02-20", "2026-02-21", "2026-02-22", "2026-02-23",
  "2026-04-04", "2026-04-05", "2026-04-06",
  "2026-05-01", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05",
  "2026-06-19", "2026-06-20", "2026-06-21",
  "2026-09-25", "2026-09-26", "2026-09-27",
  "2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04",
  "2026-10-05", "2026-10-06", "2026-10-07",
  "2027-01-01", "2027-01-02", "2027-01-03",
  "2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08",
  "2027-02-09", "2027-02-10", "2027-02-11", "2027-02-12", "2027-02-13",
  "2027-04-03", "2027-04-04", "2027-04-05",
  "2027-05-01", "2027-05-02", "2027-05-03", "2027-05-04", "2027-05-05",
  "2027-06-09", "2027-09-15",
  "2027-10-01", "2027-10-02", "2027-10-03", "2027-10-04",
  "2027-10-05", "2027-10-06", "2027-10-07"
])

const C = {
  bg: Color.dynamic(new Color("#EEE8E0"), new Color("#20211F")),
  bg2: Color.dynamic(new Color("#FBF8F3"), new Color("#2C2D29")),
  bg3: Color.dynamic(new Color("#E7DED4"), new Color("#181A18")),
  primary: Color.dynamic(new Color("#292622"), new Color("#F3EEE7")),
  secondary: Color.dynamic(new Color("#615C55"), new Color("#CBC4BA")),
  muted: Color.dynamic(new Color("#858078"), new Color("#99938A")),
  green: Color.dynamic(new Color("#617C69"), new Color("#8EA391")),
  warm: Color.dynamic(new Color("#9B7657"), new Color("#C59B77")),
  rose: Color.dynamic(new Color("#A96F68"), new Color("#CA9189")),
  blue: Color.dynamic(new Color("#718392"), new Color("#9BABB8")),
  track: Color.dynamic(new Color("#D3CCC3", 0.82), new Color("#4A4B46", 0.86)),
  hairline: Color.dynamic(new Color("#C9C1B7", 0.72), new Color("#555650", 0.72))
}

const LAYOUT = {
  small: {
    progressWidth: 126,
    readoutWidth: 127
  },
  medium: {
    dialSize: 82,
    // 329pt container minus 32pt padding, 82pt dial and 16pt gap.
    readoutWidth: 199
  },
  large: {
    dialSize: 96,
    readoutWidth: 184,
    contentWidth: 298,
    metricWidth: 92
  }
}

const READOUT = { number: 32, currency: 22, unit: 20, height: 40 }

async function main() {
  const action = (args.queryParameters && args.queryParameters.action) || ""

  if (!config.runsInWidget) {
    if (action === "open") return await openFullPage()
    if (action === "settings") return await editSettings()
    return await showMenu()
  }

  const result = readSettingsResult()
  if (result.status !== "ok") {
    Script.setWidget(configurationWidget(result))
    Script.complete()
    return
  }
  try {
    const settings = result.settings
    const now = new Date()
    const data = calculateDashboard(settings, now)
    const widget = createWidget(data, config.widgetFamily || "medium")
    widget.url = runURL("open")
    widget.refreshAfterDate = nextRefreshDate(data, now)
    Script.setWidget(widget)
  } catch (error) {
    console.log(`小组件计算失败：${error}`)
    Script.setWidget(runtimeErrorWidget())
  }
  Script.complete()
}

function settingsFM() {
  return FileManager.local()
}

function htmlFM() {
  return FileManager.iCloud()
}

function settingsPath() {
  return settingsFM().joinPath(settingsFM().documentsDirectory(), APP.settingsFile)
}

function readSettingsResult() {
  let manager
  let path
  try {
    manager = settingsFM()
    path = settingsPath()
    if (!manager.fileExists(path)) {
      if (manager.fileExists(`${path}.previous`)) throw new Error("配置替换未完成")
      return { status: "missing", message: "请先设置工资与工作时段" }
    }
    const parsed = JSON.parse(manager.readString(path))
    const settings = validateStoredSettings(parsed)
    return { status: "ok", settings }
  } catch (error) {
    console.log(`设置读取失败，保留原文件：${error}`)
    try {
      const settings = validateStoredSettings(JSON.parse(manager.readString(`${path}.previous`)))
      return { status: "ok", settings, recovered: true, message: "已读取上次有效配置，请重新保存设置。" }
    } catch (_) {}
    return { status: "error", message: "无法读取有效配置，原文件未被覆盖。请检查工资与工作时段。" }
  }
}

function validateStoredSettings(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("配置格式错误")
  const mode = value.incomeMode === undefined ? DEFAULTS.incomeMode : value.incomeMode
  if (!["fixed-monthly", "annual-average", "fixed-daily"].includes(mode)) throw new Error("收入模式错误")
  const required = mode === "fixed-daily" ? "dailyIncome" : "monthlyIncome"
  if (value[required] === undefined) throw new Error("缺少收入金额")
  for (const [key, min, max] of [["monthlyIncome", 0.01, 1e9], ["dailyIncome", 0.01, 1e8], ["annualWorkDays", 1, 366]]) {
    if (value[key] !== undefined && (typeof value[key] !== "number" || !Number.isFinite(value[key]) || value[key] < min || value[key] > max)) throw new Error("收入字段错误")
  }
  if (value.schedule !== undefined) {
    if (!value.schedule || typeof value.schedule !== "object" || Array.isArray(value.schedule)) throw new Error("工作时段格式错误")
    for (const key of Object.keys(DEFAULTS.schedule)) {
      if (value.schedule[key] !== undefined && !validClock(value.schedule[key])) throw new Error("时间格式错误")
    }
  }
  const schedule = { ...DEFAULTS.schedule, ...value.schedule }
  const seconds = Object.keys(DEFAULTS.schedule).map(key => clockToSeconds(schedule[key]))
  if (!(seconds[0] < seconds[1] && seconds[1] <= seconds[2] && seconds[2] < seconds[3])) throw new Error("时间顺序错误")
  return normalizeSettings(value)
}

function configurationWidget(result) {
  const widget = new ListWidget()
  widget.setPadding(16, 16, 16, 16)
  widget.backgroundColor = Color.dynamic(new Color("#F7F6F2"), new Color("#20211F"))
  widget.addSpacer()
  const title = widget.addText(result.status === "missing" ? "请先完成设置" : "配置需检查")
  title.font = Font.mediumSystemFont(16)
  title.textColor = Color.dynamic(new Color("#303530"), new Color("#EEEEEA"))
  widget.addSpacer(8)
  const detail = widget.addText("轻点设置工资与工作时段")
  detail.font = Font.systemFont(12)
  detail.textColor = Color.dynamic(new Color("#626861"), new Color("#B8BCB4"))
  widget.addSpacer()
  widget.url = runURL("settings")
  widget.refreshAfterDate = new Date(Date.now() + APP.refreshMinutes.idle * 60 * 1000)
  return widget
}

function runtimeErrorWidget() {
  const widget = new ListWidget()
  widget.setPadding(16, 16, 16, 16)
  widget.backgroundColor = Color.dynamic(new Color("#F7F6F2"), new Color("#20211F"))
  widget.addSpacer()
  const title = widget.addText("暂时无法计算")
  title.font = Font.mediumSystemFont(16)
  title.textColor = Color.dynamic(new Color("#303530"), new Color("#EEEEEA"))
  widget.addSpacer(8)
  const detail = widget.addText("轻点打开脚本检查设置")
  detail.font = Font.systemFont(12)
  detail.textColor = Color.dynamic(new Color("#626861"), new Color("#B8BCB4"))
  widget.addSpacer()
  widget.url = runURL("settings")
  widget.refreshAfterDate = new Date(Date.now() + APP.refreshMinutes.transition * 60 * 1000)
  return widget
}

async function configurationNotice(result) {
  const alert = new Alert()
  alert.title = result.status === "missing" ? "请先完成设置" : "配置需检查"
  alert.message = result.message
  alert.addAction("重新填写")
  alert.addCancelAction("取消")
  return await alert.presentAlert() === 0
}

function saveSettings(value) {
  const manager = settingsFM()
  const path = settingsPath()
  const tempPath = `${path}.tmp`
  const backupPath = `${path}.previous`
  const serialized = JSON.stringify(validateStoredSettings(value), null, 2)
  let previous = null
  let replacing = false

  try {
    manager.writeString(tempPath, serialized)
    if (manager.readString(tempPath) !== serialized) throw new Error("临时配置写入不完整")
    validateStoredSettings(JSON.parse(manager.readString(tempPath)))
    if (manager.fileExists(path)) {
      previous = manager.readString(path)
      try { validateStoredSettings(JSON.parse(previous)) } catch (_) {
        if (manager.fileExists(backupPath)) {
          const recovered = manager.readString(backupPath)
          validateStoredSettings(JSON.parse(recovered))
          previous = recovered
        }
      }
    } else if (manager.fileExists(backupPath)) {
      previous = manager.readString(backupPath)
      validateStoredSettings(JSON.parse(previous))
    }
    if (previous !== null) {
      if (!manager.fileExists(backupPath) || manager.readString(backupPath) !== previous) manager.writeString(backupPath, previous)
      if (manager.readString(backupPath) !== previous) throw new Error("原配置保护失败")
    }
    replacing = true
    manager.move(tempPath, path)
    if (manager.readString(path) !== serialized) throw new Error("配置替换校验失败")
    const settings = validateStoredSettings(JSON.parse(manager.readString(path)))
    try { if (manager.fileExists(backupPath)) manager.remove(backupPath) } catch (_) {}
    return settings
  } catch (error) {
    if (replacing) {
      try {
        if (previous !== null) {
          manager.writeString(path, previous)
          if (manager.readString(path) !== previous) throw new Error("原配置恢复失败")
        } else if (manager.fileExists(path)) manager.remove(path)
      } catch (restoreError) {
        console.log(`原配置仍保留在恢复文件中：${restoreError}`)
      }
    }
    throw error
  } finally {
    try {
      if (manager.fileExists(tempPath)) manager.remove(tempPath)
    } catch (_) {}
  }
}

function normalizeSettings(value = {}) {
  const schedule = value.schedule || {}
  const modes = ["fixed-monthly", "annual-average", "fixed-daily"]
  const normalized = {
    monthlyIncome: finite(value.monthlyIncome, DEFAULTS.monthlyIncome, 0.01, 1e9),
    dailyIncome: finite(value.dailyIncome, DEFAULTS.dailyIncome, 0.01, 1e8),
    annualWorkDays: Math.round(finite(value.annualWorkDays, DEFAULTS.annualWorkDays, 1, 366)),
    incomeMode: modes.includes(value.incomeMode) ? value.incomeMode : DEFAULTS.incomeMode,
    schedule: {
      morningStart: validClock(schedule.morningStart) ? schedule.morningStart : DEFAULTS.schedule.morningStart,
      morningEnd: validClock(schedule.morningEnd) ? schedule.morningEnd : DEFAULTS.schedule.morningEnd,
      afternoonStart: validClock(schedule.afternoonStart) ? schedule.afternoonStart : DEFAULTS.schedule.afternoonStart,
      afternoonEnd: validClock(schedule.afternoonEnd) ? schedule.afternoonEnd : DEFAULTS.schedule.afternoonEnd
    }
  }
  const p = Object.values(normalized.schedule).map(clockToSeconds)
  if (!(p[0] < p[1] && p[1] <= p[2] && p[2] < p[3])) normalized.schedule = deepCopy(DEFAULTS.schedule)
  return normalized
}

function validateSettingsDraft(value = {}) {
  const errors = []
  const monthlyIncome = Number(value.monthlyIncome)
  const dailyIncome = Number(value.dailyIncome)
  const annualWorkDays = Number(value.annualWorkDays)
  const schedule = value.schedule || {}
  const modes = ["fixed-monthly", "annual-average", "fixed-daily"]

  if (!modes.includes(value.incomeMode)) {
    errors.push("收入计算方式无效。")
  } else if (value.incomeMode === "fixed-daily") {
    if (!Number.isFinite(dailyIncome) || dailyIncome < 0.01 || dailyIncome > 1e8 || !hasCentPrecision(value.dailyIncome)) {
      errors.push("固定日薪应为 ¥0.01～¥100,000,000.00。")
    }
  } else if (!Number.isFinite(monthlyIncome) || monthlyIncome < 0.01 || monthlyIncome > 1e9 || !hasCentPrecision(value.monthlyIncome)) {
    errors.push("每月收入应为 ¥0.01～¥1,000,000,000.00。")
  }

  if (value.incomeMode !== "fixed-monthly" &&
      (!Number.isInteger(annualWorkDays) || annualWorkDays < 1 || annualWorkDays > 366)) {
    errors.push("全年工作日应为 1～366 的整数。")
  }

  const clocks = [
    schedule.morningStart,
    schedule.morningEnd,
    schedule.afternoonStart,
    schedule.afternoonEnd
  ]
  if (!clocks.every(validClock)) {
    errors.push("工作时间应使用 HH:mm 格式。")
  } else {
    const points = clocks.map(clockToSeconds)
    if (!(points[0] < points[1] && points[1] <= points[2] && points[2] < points[3])) {
      errors.push("时间顺序应为：上午开始 ＜ 上午结束 ≤ 下午开始 ＜ 下午结束。")
    }
  }

  return errors
}

function hasCentPrecision(value) {
  return /^\d+(?:\.\d{1,2})?$/.test(String(value).trim())
}

function finite(value, fallback, min, max) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

function deepCopy(value) {
  return JSON.parse(JSON.stringify(value))
}

function validClock(value) {
  return typeof value === "string" && /^([01]?\d|2[0-3]):[0-5]\d$/.test(value)
}

function clockToSeconds(value) {
  const [h, m] = value.split(":").map(Number)
  return h * 3600 + m * 60
}

function businessParts(date) {
  const formatter = new DateFormatter()
  formatter.locale = "en_US_POSIX"
  formatter.timeZone = APP.timeZone
  formatter.dateFormat = "yyyy-MM-dd-HH-mm-ss"
  const raw = formatter.string(date)
  const match = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-(\d{2})$/.exec(raw)
  if (!match) throw new Error(`无法读取北京时间：${raw}`)
  const [, y, mo, d, h, mi, s] = match
  return {
    year: Number(y), month: Number(mo), day: Number(d),
    hour: Number(h), minute: Number(mi), second: Number(s),
    dateKey: `${y}-${mo}-${d}`,
    clock: `${h}:${mi}`,
    secondsOfDay: Number(h) * 3600 + Number(mi) * 60 + Number(s)
  }
}

function weekday(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

function isWorkdayKey(key) {
  if (SPECIAL_WORKDAYS.has(key)) return true
  if (HOLIDAYS.has(key)) return false
  const [y, m, d] = key.split("-").map(Number)
  const w = weekday(y, m, d)
  return w !== 0 && w !== 6
}

function isCalendarCoveredKey(key) {
  return key >= APP.calendarCoverage.start && key <= APP.calendarCoverage.end
}

function monthWorkdays(year, month) {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  let count = 0
  for (let day = 1; day <= days; day++) {
    const key = `${year}-${pad(month)}-${pad(day)}`
    if (isWorkdayKey(key)) count++
  }
  return count
}

function completedWorkdaysBefore(year, month, day) {
  let count = 0
  for (let d = 1; d < day; d++) {
    const key = `${year}-${pad(month)}-${pad(d)}`
    if (isWorkdayKey(key)) count++
  }
  return count
}

function calculateDashboard(settings, now) {
  const p = businessParts(now)
  const sch = settings.schedule
  const ms = clockToSeconds(sch.morningStart)
  const me = clockToSeconds(sch.morningEnd)
  const as = clockToSeconds(sch.afternoonStart)
  const ae = clockToSeconds(sch.afternoonEnd)
  const morningSeconds = me - ms
  const afternoonSeconds = ae - as
  const totalWorkSeconds = morningSeconds + afternoonSeconds
  const workHours = totalWorkSeconds / 3600
  const workdays = monthWorkdays(p.year, p.month)

  let daily = 0
  let monthProjection = 0
  let annualProjection = 0
  if (settings.incomeMode === "fixed-monthly") {
    daily = settings.monthlyIncome / Math.max(1, workdays)
    monthProjection = settings.monthlyIncome
    annualProjection = settings.monthlyIncome * 12
  } else if (settings.incomeMode === "annual-average") {
    annualProjection = settings.monthlyIncome * 12
    daily = annualProjection / Math.max(1, settings.annualWorkDays)
    monthProjection = daily * workdays
  } else {
    daily = settings.dailyIncome
    monthProjection = daily * workdays
    annualProjection = daily * settings.annualWorkDays
  }

  const hourly = daily / workHours
  const secondly = hourly / 3600
  const workday = isWorkdayKey(p.dateKey)
  const calendarCovered = isCalendarCoveredKey(p.dateKey)
  let elapsed = 0
  let status = "今日休息"
  let statusKey = "day-off"

  if (workday) {
    if (p.secondsOfDay < ms) {
      status = "尚未开始"
      statusKey = "not-started"
    } else if (p.secondsOfDay < me) {
      elapsed = p.secondsOfDay - ms
      status = "工作中"
      statusKey = "working"
    } else if (p.secondsOfDay < as) {
      elapsed = morningSeconds
      status = "午休中"
      statusKey = "break"
    } else if (p.secondsOfDay < ae) {
      elapsed = morningSeconds + p.secondsOfDay - as
      status = "工作中"
      statusKey = "working"
    } else {
      elapsed = totalWorkSeconds
      status = "今日完成"
      statusKey = "ended"
    }
  }

  const progress = workday ? clamp(elapsed / totalWorkSeconds, 0, 1) : 0
  const todayIncome = secondly * elapsed
  const prior = completedWorkdaysBefore(p.year, p.month, p.day)
  const monthEarned = daily * prior + todayIncome
  const monthProgress = clamp(monthEarned / Math.max(0.01, monthProjection), 0, 1)
  const nextAction = resolveNextAction(p, sch, workday, statusKey)

  return {
    ...p,
    workday,
    calendarCovered,
    status,
    statusKey,
    progress,
    elapsed,
    daily,
    hourly,
    secondly,
    todayIncome,
    monthEarned,
    monthProjection,
    monthProgress,
    annualProjection,
    workdays,
    workHours,
    schedule: sch,
    nextAction,
    updatedLabel: `截至 ${p.clock}`,
    goalLabel: workday ? "今日目标" : "工作日目标",
    modeLabel: modeLabel(settings.incomeMode)
  }
}

function nextRefreshDate(data, now = new Date()) {
  const minutes = data.statusKey === "working"
    ? APP.refreshMinutes.working
    : (["not-started", "break"].includes(data.statusKey)
      ? APP.refreshMinutes.transition
      : APP.refreshMinutes.idle)
  let delayMs = minutes * 60 * 1000

  if (validClock(data.nextAction && data.nextAction.value)) {
    const boundarySeconds = clockToSeconds(data.nextAction.value)
    const untilBoundaryMs = (boundarySeconds - data.secondsOfDay) * 1000
    if (untilBoundaryMs > 0) {
      delayMs = Math.min(delayMs, untilBoundaryMs + 1500)
    }
  }

  return new Date(now.getTime() + Math.max(1500, delayMs))
}

function modeLabel(mode) {
  if (mode === "annual-average") return "全年均摊"
  if (mode === "fixed-daily") return "固定日薪"
  return "固定月薪"
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

function pad(n) {
  return String(n).padStart(2, "0")
}

function nextWorkday(year, month, day) {
  for (let offset = 1; offset <= 370; offset++) {
    const date = new Date(Date.UTC(year, month - 1, day + offset))
    const y = date.getUTCFullYear()
    const m = date.getUTCMonth() + 1
    const d = date.getUTCDate()
    const key = `${y}-${pad(m)}-${pad(d)}`
    if (isWorkdayKey(key)) {
      return { year: y, month: m, day: d, dateKey: key, weekday: date.getUTCDay() }
    }
  }
  return null
}

function shortWorkdayLabel(next, current) {
  if (!next) return "下次工作日"
  const today = new Date(Date.UTC(current.year, current.month - 1, current.day))
  const target = new Date(Date.UTC(next.year, next.month - 1, next.day))
  const diff = Math.round((target - today) / 86400000)
  if (diff === 1) return "明日"
  const names = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]
  if (diff <= 7) return names[next.weekday]
  return `${next.month}/${next.day}`
}

function resolveNextAction(parts, schedule, workday, statusKey) {
  if (workday && statusKey === "not-started") {
    return { label: "开始工作", value: schedule.morningStart }
  }
  if (workday && statusKey === "working" && parts.secondsOfDay < clockToSeconds(schedule.morningEnd)) {
    return { label: "进入午休", value: schedule.morningEnd }
  }
  if (workday && statusKey === "break") {
    return { label: "继续工作", value: schedule.afternoonStart }
  }
  if (workday && statusKey === "working") {
    return { label: "今日下班", value: schedule.afternoonEnd }
  }
  const next = nextWorkday(parts.year, parts.month, parts.day)
  return {
    label: "下次上班",
    value: `${shortWorkdayLabel(next, parts)} ${schedule.morningStart}`
  }
}

function statusColor(key) {
  if (key === "working") return C.green
  if (key === "break") return C.warm
  if (key === "ended") return C.rose
  if (key === "not-started") return C.blue
  return C.muted
}

function createWidget(data, family) {
  if (family === "accessoryInline") return accessoryInline(data)
  if (family === "accessoryCircular") return accessoryCircular(data)
  if (family === "accessoryRectangular") return accessoryRectangular(data)
  if (family === "small") return smallWidget(data)
  if (family === "large") return largeWidget(data)
  if (family === "extraLarge") return extraLargeWidget(data)
  return mediumWidget(data)
}

function baseWidget() {
  const widget = new ListWidget()
  const gradient = new LinearGradient()
  gradient.startPoint = new Point(0.08, 0)
  gradient.endPoint = new Point(0.94, 1)
  gradient.locations = [0, 0.58, 1]
  gradient.colors = [C.bg2, C.bg, C.bg3]
  widget.backgroundGradient = gradient
  widget.spacing = 0
  return widget
}

function addStatusHeader(widget, data, options = {}) {
  const compact = Boolean(options.compact)
  const showUpdated = options.showUpdated !== false
  const row = widget.addStack()
  row.centerAlignContent()

  if (options.refined) {
    const appearance = {
      working: { name: "circle.fill", width: 7, height: 7 },
      break: { name: "pause.fill", width: 8, height: 9 },
      ended: { name: "checkmark", width: 11, height: 10 },
      "not-started": { name: "circle", width: 9, height: 9 },
      "day-off": { name: "circle", width: 9, height: 9 }
    }[data.statusKey] || { name: "circle", width: 9, height: 9 }
    const slot = row.addStack()
    slot.size = new Size(12, 12)
    slot.centerAlignContent()
    slot.addSpacer()
    const symbol = SFSymbol.named(appearance.name)
    if (symbol) {
      symbol.applySemiboldWeight()
      const icon = slot.addImage(symbol.image)
      icon.imageSize = new Size(appearance.width, appearance.height)
      icon.tintColor = data.statusKey === "ended" ? C.green : statusColor(data.statusKey)
    } else {
      const dot = slot.addText("●")
      dot.font = Font.systemFont(9)
      dot.textColor = statusColor(data.statusKey)
    }
    slot.addSpacer()
  } else {
    const dot = row.addText("●")
    dot.font = Font.systemFont(compact ? 7 : 8)
    dot.textColor = statusColor(data.statusKey)
  }

  row.addSpacer(6)
  const status = row.addText(data.status)
  status.font = options.refined ? Font.systemFont(options.statusSize || 11) : Font.mediumSystemFont(compact ? 10 : 11)
  status.textColor = options.refined ? C.muted : C.secondary
  status.lineLimit = 1
  status.minimumScaleFactor = 0.72

  row.addSpacer()
  const calendarWarning = !data.calendarCovered
  if (options.refined) {
    const time = row.addText(data.clock)
    time.font = Font.mediumMonospacedSystemFont(10)
    time.textColor = C.muted
    time.lineLimit = 1
    time.rightAlignText()
    return row
  }
  const metaText = calendarWarning
    ? "日历待更新"
    : (showUpdated ? data.updatedLabel : `${Math.round(effectiveWidgetProgress(data) * 100)}%`)
  const meta = row.addText(metaText)
  meta.font = calendarWarning
    ? Font.semiboldSystemFont(compact ? 9 : 9)
    : (showUpdated
      ? Font.mediumMonospacedSystemFont(compact ? 9 : 9)
      : Font.semiboldRoundedSystemFont(compact ? 11 : 11))
  meta.textColor = calendarWarning ? C.rose : C.muted
  meta.minimumScaleFactor = 0.86
  meta.lineLimit = 1
  return row
}

function effectiveWidgetProgress(data) {
  return data.statusKey === "day-off" ? data.monthProgress : data.progress
}

function primaryPresentation(data) {
  if (data.statusKey === "not-started") {
    return {
      label: "今日目标",
      value: data.daily,
      detail: `${data.nextAction.value} ${data.nextAction.label}`
    }
  }
  if (data.statusKey === "break") {
    return {
      label: "上午已收入",
      value: data.todayIncome,
      detail: `${data.nextAction.value} ${data.nextAction.label}`
    }
  }
  if (data.statusKey === "ended") {
    return {
      label: "今日最终收入",
      value: data.todayIncome,
      detail: "今日工作已完成"
    }
  }
  if (data.statusKey === "day-off") {
    return {
      label: "本月累计",
      value: data.monthEarned,
      detail: `${data.nextAction.value} ${data.nextAction.label}`
    }
  }
  return {
    label: "今日收入",
    value: data.todayIncome,
    detail: `${formatCurrency(data.secondly, 4)} / 秒`
  }
}

function addDurationReadout(parent, seconds, size, unifiedWidth = 0) {
  const minutes = Math.max(0, Math.floor(seconds / 60))
  const hours = Math.floor(minutes / 60)
  const row = parent.addStack()
  row.bottomAlignContent()
  row.size = new Size(unifiedWidth, unifiedWidth ? READOUT.height : Math.ceil(size * 1.2))
  const parts = hours > 0 ? [[hours, "h"], [minutes % 60, "m"]] : [[minutes, "m"]]
  parts.forEach(([value, suffix], index) => {
    if (index > 0) row.addSpacer(8)
    const number = row.addText(String(value))
    number.font = unifiedWidth ? Font.mediumRoundedSystemFont(size) : Font.semiboldRoundedSystemFont(size)
    number.textColor = C.primary
    number.lineLimit = 1
    const unitColumn = row.addStack()
    unitColumn.setPadding(0, 0, 3, 0)
    const unit = unitColumn.addText(suffix)
    unit.font = Font.regularRoundedSystemFont(unifiedWidth ? READOUT.unit : Math.round(size * 0.6))
    unit.textColor = C.secondary
    unit.lineLimit = 1
  })
  return row
}

function addUnifiedAmount(parent, presentation, width) {
  const available = width - 20
  let text = formatCurrency(presentation.value).replace(/^¥/, "")
  // Fit content before rendering so ordinary values keep the same native size.
  if (text.length * READOUT.number * 0.64 > available) {
    text = formatCompactCurrency(presentation.value).replace(/^¥/, "")
  }
  const size = Math.min(READOUT.number, Math.floor(available / (text.length * 0.64)))
  const row = parent.addStack()
  row.bottomAlignContent()
  row.size = new Size(width, READOUT.height)
  const currencyColumn = row.addStack()
  currencyColumn.setPadding(0, 0, 3, 0)
  const currency = currencyColumn.addText("¥")
  currency.font = Font.regularRoundedSystemFont(Math.round(size * READOUT.currency / READOUT.number))
  currency.textColor = C.secondary
  currency.lineLimit = 1
  row.addSpacer(2)
  const number = row.addText(text)
  number.font = Font.mediumRoundedSystemFont(size)
  number.textColor = C.primary
  number.minimumScaleFactor = 1
  number.lineLimit = 1
  // Keep both glyph runs intrinsic; only the trailing spacer expands.
  row.addSpacer()
}

function addPrimaryAmount(parent, data, size, options = {}) {
  const presentation = options.presentation || primaryPresentation(data)
  const showDetail = options.showDetail !== false
  const compactAmount = Boolean(options.compactAmount)
  const centered = Boolean(options.centered)

  const label = parent.addText(presentation.label)
  label.font = options.quietLabel ? Font.systemFont(options.labelSize || 10) : Font.mediumSystemFont(options.labelSize || 10)
  label.textColor = C.muted
  label.lineLimit = 1
  if (centered) label.centerAlignText()

  parent.addSpacer(2)
  if (presentation.durationSeconds !== undefined) {
    addDurationReadout(parent, presentation.durationSeconds, size, options.readoutWidth || 0)
  } else if (options.readoutWidth) {
    addUnifiedAmount(parent, presentation, options.readoutWidth)
  } else {
    const formatted = presentation.displayValue || (compactAmount || formatCurrency(presentation.value).length > 14
      ? formatCompactCurrency(presentation.value)
      : formatCurrency(presentation.value))
    let holder = parent
    if (options.lightCurrency) {
      holder = parent.addStack()
      holder.bottomAlignContent()
      const currencyColumn = holder.addStack()
      currencyColumn.setPadding(0, 0, 3, 0)
      const currency = currencyColumn.addText("¥")
      currency.font = Font.regularRoundedSystemFont(Math.round(size * 0.76))
      currency.textColor = C.primary
      currency.lineLimit = 1
      holder.addSpacer(2)
    }
    const amount = holder.addText(options.lightCurrency ? formatted.replace(/^¥/, "") : formatted)
    amount.font = Font.semiboldRoundedSystemFont(size)
    amount.textColor = C.primary
    amount.minimumScaleFactor = 0.68
    amount.lineLimit = 1
    if (centered) amount.centerAlignText()
  }

  if (showDetail) {
    parent.addSpacer(3)
    const detailText = options.detailOverride ?? presentation.detail
    if (!detailText) {
      parent.addSpacer(12)
      return
    }
    const detail = parent.addText(detailText)
    detail.font = data.statusKey === "working"
      ? Font.mediumMonospacedSystemFont(10)
      : Font.mediumSystemFont(10)
    detail.textColor = C.secondary
    detail.minimumScaleFactor = 0.76
    detail.lineLimit = 1
    if (centered) detail.centerAlignText()
  }
}

function mediumNextLabel(data) {
  const clock = value => value.replace(/^0(?=\d:)/, "")
  if (data.statusKey === "not-started") return `${clock(data.schedule.morningStart)} 上班`
  if (data.statusKey === "break") return `${clock(data.schedule.afternoonStart)} 工作`
  if (data.statusKey === "working") {
    return data.secondsOfDay < clockToSeconds(data.schedule.morningEnd)
      ? `${clock(data.schedule.morningEnd)} 午休`
      : `${clock(data.schedule.afternoonEnd)} 下班`
  }
  const next = nextWorkday(data.year, data.month, data.day)
  if (!next) return "上班时间待确认"
  const dateLabel = shortWorkdayLabel(next, data).replace(/^(\d+)\/(\d+)$/, "$1月$2日")
  return `${dateLabel} ${clock(data.schedule.morningStart)} 上班`
}

function mediumPresentation(data) {
  const presentation = primaryPresentation(data)
  if (data.statusKey === "not-started") {
    presentation.label = "计划工时"
    presentation.durationSeconds = Math.round(data.workHours * 3600)
    presentation.detail = data.schedule.morningEnd === data.schedule.afternoonStart
      ? "无午休间隔"
      : `午休 ${data.schedule.morningEnd} 至 ${data.schedule.afternoonStart}`
  } else if (data.statusKey === "break") {
    presentation.detail = `已工作 ${formatElapsed(data.elapsed)}`
  } else if (data.statusKey === "ended") {
    presentation.label = "今日收入"
    const month = formatLayoutCurrency(data.monthEarned)
    presentation.detail = month === formatLayoutCurrency(data.todayIncome)
      ? `本月预计 ${formatLayoutCurrency(data.monthProjection)}`
      : `本月累计 ${month}`
  } else if (data.statusKey === "day-off") {
    presentation.detail = `本月预计 ${formatLayoutCurrency(data.monthProjection)}`
  }
  if (!data.calendarCovered) presentation.detail = "日历待更新"
  return presentation
}

function addContextFooter(parent, data, options = {}) {
  const row = parent.addStack()
  row.bottomAlignContent()

  const nextValue = row.addText(mediumNextLabel(data))
  nextValue.font = options.quiet ? Font.mediumRoundedSystemFont(11) : Font.semiboldMonospacedSystemFont(11)
  nextValue.textColor = C.secondary
  nextValue.minimumScaleFactor = 0.72
  nextValue.lineLimit = 1

  row.addSpacer()

  const goalColumn = row.addStack()
  goalColumn.layoutVertically()
  goalColumn.size = new Size(104, 0)
  const ended = data.statusKey === "ended"
  // Text alignment methods do not affect text inside Scriptable stacks.
  const labelRow = goalColumn.addStack()
  labelRow.size = new Size(104, 0)
  labelRow.addSpacer()
  const goalLabel = labelRow.addText(ended ? "已工作" : "日金")
  goalLabel.font = options.quiet ? Font.systemFont(9) : Font.mediumSystemFont(9)
  goalLabel.textColor = C.muted
  goalLabel.lineLimit = 1
  goalColumn.addSpacer(2)
  const valueRow = goalColumn.addStack()
  valueRow.size = new Size(104, 0)
  valueRow.addSpacer()
  const goalValue = valueRow.addText(ended ? formatElapsed(data.elapsed) : formatLayoutCurrency(data.daily))
  goalValue.font = options.quiet ? Font.mediumRoundedSystemFont(11) : Font.semiboldMonospacedSystemFont(11)
  goalValue.textColor = C.secondary
  goalValue.minimumScaleFactor = 0.72
  goalValue.lineLimit = 1
}

function formatElapsed(seconds) {
  const totalMinutes = Math.max(0, Math.floor(seconds / 60))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`
}

function formatLayoutCurrency(value) {
  const formatted = formatCurrency(value)
  return formatted.length > 14 ? formatCompactCurrency(value) : formatted
}

function currentMonthWorkday(data) {
  return Math.min(
    data.workdays,
    Math.max(0, completedWorkdaysBefore(data.year, data.month, data.day) + (data.workday ? 1 : 0))
  )
}

function addLargeMetrics(parent, data) {
  const row = parent.addStack()
  row.centerAlignContent()

  const metrics = [
    { label: "下一节点", value: `${data.nextAction.value} ${data.nextAction.label}`, align: "left" },
    { label: data.goalLabel, value: formatLayoutCurrency(data.daily), align: "center" },
    { label: "已工作", value: formatElapsed(data.elapsed), align: "right" }
  ]

  metrics.forEach((metric, index) => {
    const column = row.addStack()
    column.layoutVertically()
    column.size = new Size(LAYOUT.large.metricWidth, 31)

    const label = column.addText(metric.label)
    label.font = Font.mediumSystemFont(9)
    label.textColor = C.muted
    label.lineLimit = 1

    column.addSpacer(2)
    const value = column.addText(metric.value)
    value.font = metric.label === data.goalLabel
      ? Font.semiboldMonospacedSystemFont(10)
      : Font.semiboldSystemFont(10)
    value.textColor = C.secondary
    value.minimumScaleFactor = 0.68
    value.lineLimit = 1

    if (metric.align === "center") {
      label.centerAlignText()
      value.centerAlignText()
    } else if (metric.align === "right") {
      label.rightAlignText()
      value.rightAlignText()
    }

    if (index < metrics.length - 1) row.addSpacer(11)
  })
}

function smallWidget(data) {
  const widget = baseWidget()
  widget.setPadding(13, 14, 12, 14)
  addStatusHeader(widget, data, { refined: true, statusSize: 10 })
  widget.addSpacer(14)

  const value = widget.addStack()
  value.layoutVertically()
  value.size = new Size(LAYOUT.small.readoutWidth, 0)
  const presentation = mediumPresentation(data)
  addPrimaryAmount(value, data, READOUT.number, {
    readoutWidth: LAYOUT.small.readoutWidth,
    showDetail: false,
    lightCurrency: true,
    quietLabel: true,
    labelSize: 10,
    presentation
  })

  widget.addSpacer()

  const next = widget.addText(data.calendarCovered ? mediumNextLabel(data) : "日历待更新")
  next.font = Font.mediumSystemFont(10)
  next.textColor = C.secondary
  next.minimumScaleFactor = 0.72
  next.lineLimit = 1
  widget.addSpacer(6)
  const goal = widget.addStack()
  goal.bottomAlignContent()
  const ended = data.statusKey === "ended"
  const label = goal.addText(ended ? "已工作" : "日金")
  label.font = Font.systemFont(9)
  label.textColor = C.muted
  label.lineLimit = 1
  goal.addSpacer()
  const amount = goal.addText(ended ? formatElapsed(data.elapsed) : formatLayoutCurrency(data.daily))
  amount.font = Font.mediumRoundedSystemFont(10)
  amount.textColor = C.secondary
  amount.minimumScaleFactor = 0.72
  amount.lineLimit = 1
  if (!data.calendarCovered) {
    next.textColor = C.rose
  }
  return widget
}

function mediumWidget(data) {
  const widget = baseWidget()
  widget.setPadding(15, 16, 14, 16)
  addStatusHeader(widget, data, { refined: true, statusSize: 10 })
  widget.addSpacer(8)

  const hero = widget.addStack()
  hero.centerAlignContent()

  const dial = hero.addImage(drawDial(data.progress, data.statusKey, 204))
  dial.imageSize = new Size(LAYOUT.medium.dialSize, LAYOUT.medium.dialSize)

  hero.addSpacer(16)
  const value = hero.addStack()
  value.layoutVertically()
  value.size = new Size(LAYOUT.medium.readoutWidth, 0)
  addPrimaryAmount(value, data, READOUT.number, {
    readoutWidth: LAYOUT.medium.readoutWidth,
    quietLabel: true,
    showDetail: true,
    presentation: mediumPresentation(data)
  })

  widget.addSpacer()
  addContextFooter(widget, data, { quiet: true })
  return widget
}

function largeWidget(data) {
  const widget = baseWidget()
  widget.setPadding(23, 22, 23, 22)
  // Preserve phone proportions while centering the fixed-width body on iPad.
  widget.addSpacer()
  const frame = widget.addStack()
  frame.addSpacer()
  const content = frame.addStack()
  content.layoutVertically()
  content.size = new Size(LAYOUT.large.contentWidth, 0)
  frame.addSpacer()
  addStatusHeader(content, data, { refined: true, statusSize: 10 })
  content.addSpacer(22)

  const hero = content.addStack()
  hero.centerAlignContent()

  const dial = hero.addImage(drawDial(data.progress, data.statusKey, 232))
  dial.imageSize = new Size(LAYOUT.large.dialSize, LAYOUT.large.dialSize)

  hero.addSpacer(18)
  const value = hero.addStack()
  value.layoutVertically()
  value.size = new Size(LAYOUT.large.readoutWidth, 0)
  const presentation = mediumPresentation(data)
  addPrimaryAmount(value, data, READOUT.number, {
    readoutWidth: LAYOUT.large.readoutWidth,
    presentation,
    lightCurrency: true,
    quietLabel: true,
    showDetail: !["ended", "day-off"].includes(data.statusKey) || !data.calendarCovered,
    detailOverride: !data.calendarCovered ? "日历待更新" :
      (data.statusKey === "working" ? `已工作 ${formatElapsed(data.elapsed)}` : undefined)
  })

  content.addSpacer(20)
  addContextFooter(content, data, { quiet: true })
  content.addSpacer(25)
  const showProjection = data.statusKey === "day-off" ||
    (data.statusKey === "ended" && formatLayoutCurrency(data.monthEarned) === formatLayoutCurrency(data.todayIncome))
  const monthly = content.addStack()
  const metrics = showProjection
    ? [["本月预计", formatLayoutCurrency(data.monthProjection)], ["计薪方式", data.modeLabel]]
    : [["本月累计", formatLayoutCurrency(data.monthEarned)], ["本月预计", formatLayoutCurrency(data.monthProjection)]]
  metrics.forEach(([title, text], index) => {
    const column = monthly.addStack()
    column.layoutVertically()
    column.size = new Size(index === 0 ? 150 : 130, 0)
    const label = column.addText(title)
    label.font = Font.systemFont(10)
    label.textColor = C.muted
    label.lineLimit = 1
    column.addSpacer(6)
    const amount = column.addText(text)
    amount.font = index === 0 ? Font.mediumRoundedSystemFont(18) : Font.regularRoundedSystemFont(showProjection ? 12 : 14)
    amount.textColor = index === 0 ? C.primary : C.secondary
    amount.lineLimit = 1
    amount.minimumScaleFactor = 0.68
    if (index === 0) monthly.addSpacer(18)
  })
  content.addSpacer(15)
  const progressHeader = content.addStack()
  progressHeader.bottomAlignContent()
  const progressLabel = progressHeader.addText("本月进度")
  progressLabel.font = Font.systemFont(9)
  progressLabel.textColor = C.muted
  progressLabel.lineLimit = 1
  progressHeader.addSpacer()
  const percent = progressHeader.addText(`${Math.round(clamp(data.monthProgress, 0, 1) * 100)}%`)
  percent.font = Font.mediumSystemFont(10)
  percent.textColor = C.secondary
  percent.lineLimit = 1
  content.addSpacer(5)
  const track = content.addImage(drawGraduatedProgress(data.monthProgress, LAYOUT.large.contentWidth))
  track.imageSize = new Size(LAYOUT.large.contentWidth, 8)
  track.tintColor = C.warm
  widget.addSpacer()
  return widget
}

function drawGraduatedProgress(progress, width) {
  // A template image keeps native dynamic tinting available inside widgets.
  const ctx = new DrawContext()
  ctx.size = new Size(width, 8)
  ctx.opaque = false
  ctx.respectScreenScale = true
  const railWidth = width - 2
  const rail = new Path()
  rail.addRoundedRect(new Rect(1, 2, railWidth, 4), 2, 2)
  ctx.addPath(rail)
  ctx.setFillColor(new Color("#FFFFFF", 0.17))
  ctx.fillPath()
  const normalized = clamp(progress, 0, 1)
  if (normalized > 0) {
    const fill = new Path()
    const length = railWidth * normalized
    const radius = Math.min(2, length / 2)
    fill.addRoundedRect(new Rect(1, 2, length, 4), radius, radius)
    ctx.addPath(fill)
    ctx.setFillColor(new Color("#FFFFFF"))
    ctx.fillPath()
  }
  ctx.setFillColor(new Color("#FFFFFF", 0.24))
  for (let i = 0; i <= 4; i++) ctx.fillRect(new Rect(1 + (railWidth - 1) * i / 4, 0, 1, 8))
  return ctx.getImage()
}

function extraLargeWidget(data) {
  const widget = baseWidget()
  widget.setPadding(24, 28, 24, 28)
  addStatusHeader(widget, data)
  widget.addSpacer()
  const hero = widget.addStack()
  hero.centerAlignContent()
  hero.addSpacer()
  const dial = hero.addImage(drawDial(data.progress, data.statusKey, 280))
  dial.imageSize = new Size(124, 124)
  hero.addSpacer(24)
  const value = hero.addStack()
  value.layoutVertically()
  addPrimaryAmount(value, data, 40, { showDetail: true })
  hero.addSpacer()
  widget.addSpacer(20)
  const details = widget.addStack()
  details.centerAlignContent()
  details.addSpacer()
  const month = details.addStack()
  month.layoutVertically()
  const label = month.addText("本月累计")
  label.font = Font.mediumSystemFont(10)
  label.textColor = C.muted
  label.lineLimit = 1
  month.addSpacer(4)
  const amount = month.addText(formatCompactCurrency(data.monthEarned))
  amount.font = Font.semiboldRoundedSystemFont(24)
  amount.textColor = C.secondary
  amount.lineLimit = 1
  amount.minimumScaleFactor = 0.68
  details.addSpacer(28)
  const context = details.addStack()
  context.layoutVertically()
  addLargeMetrics(context, data)
  details.addSpacer()
  widget.addSpacer()
  return widget
}

function accessoryShortLabel(data) {
  if (data.statusKey === "day-off") return "本月"
  if (data.statusKey === "not-started") return "目标"
  if (data.statusKey === "break") return "上午"
  return "今日"
}

function accessoryInline(data) {
  const widget = new ListWidget()
  const presentation = primaryPresentation(data)
  const text = widget.addText(`${accessoryShortLabel(data)} ${formatCompactCurrency(presentation.value)} · ${Math.round(effectiveWidgetProgress(data) * 100)}%`)
  text.font = Font.semiboldRoundedSystemFont(12)
  return widget
}

function accessoryCircular(data) {
  const widget = new ListWidget()
  widget.addAccessoryWidgetBackground = true
  const presentation = primaryPresentation(data)
  const stack = widget.addStack()
  stack.layoutVertically()
  stack.centerAlignContent()
  const amount = stack.addText(formatCompactCurrency(presentation.value))
  amount.font = Font.boldRoundedSystemFont(14)
  amount.centerAlignText()
  const pct = stack.addText(`${Math.round(effectiveWidgetProgress(data) * 100)}%`)
  pct.font = Font.mediumRoundedSystemFont(10)
  pct.centerAlignText()
  return widget
}

function accessoryRectangular(data) {
  const widget = new ListWidget()
  widget.addAccessoryWidgetBackground = true
  const presentation = primaryPresentation(data)
  const amount = widget.addText(`${presentation.label} ${formatCurrency(presentation.value)}`)
  amount.font = Font.semiboldRoundedSystemFont(13)
  amount.minimumScaleFactor = 0.72
  amount.lineLimit = 1
  const context = widget.addText(`${Math.round(effectiveWidgetProgress(data) * 100)}% · ${presentation.detail}`)
  context.font = Font.mediumSystemFont(10)
  context.minimumScaleFactor = 0.68
  context.lineLimit = 1
  return widget
}

function addDivider(parent, width = LAYOUT.large.contentWidth) {
  const line = parent.addStack()
  line.size = new Size(width, 1)
  line.backgroundColor = C.hairline
}

function addProgress(parent, progress, width, height, color = C.green) {
  const track = parent.addStack()
  track.size = new Size(width, height)
  track.backgroundColor = C.track
  track.cornerRadius = height / 2

  const normalized = clamp(progress, 0, 1)
  if (normalized > 0) {
    const fill = track.addStack()
    fill.size = new Size(Math.max(height, width * normalized), height)
    fill.backgroundColor = color
    fill.cornerRadius = height / 2
  }
  track.addSpacer()
}

function drawDial(progress, statusKey, size, showValue = true) {
  const ctx = new DrawContext()
  ctx.size = new Size(size, size)
  ctx.opaque = false
  ctx.respectScreenScale = true

  const center = new Point(size / 2, size / 2)
  const outer = new Rect(2, 2, size - 4, size - 4)
  const bezel = new Rect(6, 6, size - 12, size - 12)
  const face = new Rect(11, 11, size - 22, size - 22)

  ctx.setFillColor(new Color("#A8A097", 0.90))
  ctx.fillEllipse(outer)
  ctx.setStrokeColor(new Color("#5C5852", 0.68))
  ctx.setLineWidth(2)
  ctx.strokeEllipse(outer)

  ctx.setFillColor(new Color("#D4CDC4", 0.92))
  ctx.fillEllipse(bezel)
  ctx.setStrokeColor(new Color("#F7F2EB", 0.72))
  ctx.setLineWidth(1.4)
  ctx.strokeEllipse(bezel)

  ctx.setFillColor(new Color("#272824"))
  ctx.fillEllipse(face)
  ctx.setStrokeColor(new Color("#131411", 0.82))
  ctx.setLineWidth(2.4)
  ctx.strokeEllipse(face)

  for (let i = 0; i < 60; i++) {
    const angle = (i / 60) * Math.PI * 2 - Math.PI / 2
    const major = i % 5 === 0
    const r1 = size * (major ? 0.340 : 0.382)
    const r2 = size * 0.414
    const path = new Path()
    path.move(pointOnCircle(center, r1, angle))
    path.addLine(pointOnCircle(center, r2, angle))
    ctx.addPath(path)
    ctx.setStrokeColor(new Color(major ? "#F1EAE1" : "#A9A49C", major ? 0.80 : 0.40))
    ctx.setLineWidth(major ? 2.4 : 1)
    ctx.strokePath()
  }

  const ringPath = new Path()
  const steps = Math.max(1, Math.round(clamp(progress, 0, 1) * 120))
  for (let i = 0; i <= steps; i++) {
    const angle = (i / 120) * Math.PI * 2 - Math.PI / 2
    const point = pointOnCircle(center, size * 0.445, angle)
    if (i === 0) ringPath.move(point)
    else ringPath.addLine(point)
  }
  ctx.addPath(ringPath)
  ctx.setStrokeColor(dialAccentColor(statusKey))
  ctx.setLineWidth(3.4)
  ctx.strokePath()

  const angle = clamp(progress, 0, 1) * Math.PI * 2 - Math.PI / 2
  const hand = new Path()
  hand.move(pointOnCircle(center, size * 0.095, angle + Math.PI))
  hand.addLine(pointOnCircle(center, size * 0.292, angle))
  ctx.addPath(hand)
  ctx.setStrokeColor(new Color("#E85F32"))
  ctx.setLineWidth(3.1)
  ctx.strokePath()

  const hubOuter = size * 0.068
  const hubInner = size * 0.034
  ctx.setFillColor(new Color("#B9B1A8"))
  ctx.fillEllipse(new Rect(center.x - hubOuter, center.y - hubOuter, hubOuter * 2, hubOuter * 2))
  ctx.setFillColor(new Color("#3A3631"))
  ctx.fillEllipse(new Rect(center.x - hubInner, center.y - hubInner, hubInner * 2, hubInner * 2))
  ctx.setFillColor(new Color("#E85F32"))
  ctx.fillEllipse(new Rect(center.x - hubInner * 0.48, center.y - hubInner * 0.48, hubInner * 0.96, hubInner * 0.96))

  if (showValue) {
    ctx.setTextAlignedCenter()
    ctx.setFont(Font.semiboldRoundedSystemFont(size * 0.067))
    ctx.setTextColor(new Color("#D8D1C8", 0.92))
    ctx.drawTextInRect(`${Math.round(progress * 100)}%`, new Rect(0, size * 0.665, size, size * 0.12))
  }

  return ctx.getImage()
}

function dialAccentColor(statusKey) {
  if (statusKey === "working") return new Color("#829B87", 0.94)
  if (statusKey === "break") return new Color("#B78E68", 0.94)
  if (statusKey === "ended") return new Color("#B87870", 0.92)
  if (statusKey === "not-started") return new Color("#7E909F", 0.92)
  return new Color("#938C83", 0.86)
}

function pointOnCircle(center, radius, angle) {
  return new Point(center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius)
}

const MONEY_FORMATTERS = new Map()

function moneyDecimal(value, digits = 2) {
  const precision = Number.isInteger(digits) ? Math.max(0, Math.min(20, digits)) : 2
  if (!MONEY_FORMATTERS.has(precision)) {
    // Use decimal half-expand rounding consistently, including negative values.
    MONEY_FORMATTERS.set(precision, new Intl.NumberFormat("en-US", {
      useGrouping: false,
      minimumFractionDigits: precision,
      maximumFractionDigits: precision
    }))
  }
  const text = MONEY_FORMATTERS.get(precision).format(Number.isFinite(value) ? value : 0)
  return /^-0(?:\.0+)?$/.test(text) ? text.slice(1) : text
}

function formatCurrency(value, digits = 2) {
  const [integer, fraction] = moneyDecimal(value, digits).split(".")
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return `¥${grouped}${fraction === undefined ? "" : "." + fraction}`
}

function formatCompactCurrency(value) {
  const n = Number.isFinite(value) ? value : 0
  const absolute = Math.abs(n)
  if (absolute >= 100000000) return `¥${trimCompactDecimal(n / 100000000)}亿`
  if (absolute >= 10000) {
    const wan = trimCompactDecimal(n / 10000)
    // Promote only when rounding reaches the next unit.
    return Math.abs(Number(wan.replace(/,/g, ""))) >= 10000
      ? `¥${trimCompactDecimal(n / 100000000)}亿`
      : `¥${wan}万`
  }
  if (absolute >= 1000 || Math.abs(Number(moneyDecimal(n, 2))) >= 1000) {
    const integer = Number(moneyDecimal(n, 0))
    return Math.abs(integer) >= 10000
      ? `¥${trimCompactDecimal(n / 10000)}万`
      : formatCurrency(n, 0)
  }
  return formatCurrency(n)
}

function trimCompactDecimal(value) {
  return formatCurrency(value, 1).slice(1).replace(/\.0$/, "")
}

function runURL(action) {
  return `scriptable:///run/${encodeURIComponent(Script.name())}?action=${encodeURIComponent(action)}`
}

async function showMenu() {
  const menu = new Alert()
  menu.title = "Income-per-sed"
  menu.message = "建议优先使用中号组件；大号会额外显示本月累计，小号适合快速查看。"
  menu.addAction("预览小组件")
  menu.addAction("修改收入与工作时间")
  menu.addAction("打开完整 HTML 页面")
  menu.addCancelAction("取消")
  const index = await menu.presentSheet()
  if (index === 0) {
    await previewWidget()
  } else if (index === 1) {
    await editSettings()
  } else if (index === 2) {
    await openFullPage()
  }
}

async function previewWidget() {
  const result = readSettingsResult()
  if (result.status !== "ok") {
    if (await configurationNotice(result)) await editSettings()
    return
  }

  const picker = new Alert()
  picker.title = "选择预览尺寸"
  picker.addAction("小号")
  picker.addAction("中号")
  picker.addAction("大号")
  picker.addCancelAction("取消")
  const index = await picker.presentSheet()
  if (index < 0) return

  const data = calculateDashboard(result.settings, new Date())
  if (index === 0) return await smallWidget(data).presentSmall()
  if (index === 2) return await largeWidget(data).presentLarge()
  return await mediumWidget(data).presentMedium()
}

async function editSettings() {
  const result = readSettingsResult()
  if (result.status !== "ok" && !await configurationNotice(result)) return
  const current = result.status === "ok" ? result.settings : deepCopy(DEFAULTS)

  const modeSheet = new Alert()
  modeSheet.title = "收入计算方式"
  if (result.recovered) modeSheet.message = result.message
  modeSheet.addAction("固定月薪")
  modeSheet.addAction("全年均摊")
  modeSheet.addAction("固定日薪")
  modeSheet.addCancelAction("取消")
  const modeIndex = await modeSheet.presentSheet()
  if (modeIndex < 0) return
  current.incomeMode = ["fixed-monthly", "annual-average", "fixed-daily"][modeIndex]

  const draft = {
    ...current,
    schedule: { ...current.schedule }
  }

  while (true) {
    const income = new Alert()
    income.title = "收入设置"
    const fixedDaily = draft.incomeMode === "fixed-daily"
    const needsAnnualDays = draft.incomeMode !== "fixed-monthly"
    income.message = fixedDaily
      ? "填写固定日薪与全年工作日。"
      : (needsAnnualDays ? "填写每月到手收入与全年工作日。" : "填写每月到手收入。")

    income.addTextField(
      fixedDaily ? "固定日薪" : "每月到手收入",
      String(fixedDaily ? draft.dailyIncome : draft.monthlyIncome)
    )
    if (needsAnnualDays) income.addTextField("全年工作日", String(draft.annualWorkDays))
    income.addAction("下一步")
    income.addCancelAction("取消")

    const incomeResult = await income.presentAlert()
    if (incomeResult < 0) return

    if (fixedDaily) draft.dailyIncome = income.textFieldValue(0).trim()
    else draft.monthlyIncome = income.textFieldValue(0).trim()
    if (needsAnnualDays) draft.annualWorkDays = income.textFieldValue(1).trim()

    const incomeErrors = validateSettingsDraft({
      ...draft,
      schedule: current.schedule
    }).filter(message => !message.startsWith("工作时间") && !message.startsWith("时间顺序"))

    if (!incomeErrors.length) break

    const invalid = new Alert()
    invalid.title = "收入设置未保存"
    invalid.message = incomeErrors.join("\n")
    invalid.addAction("返回修改")
    invalid.addCancelAction("取消")
    if (await invalid.presentAlert() < 0) return
  }

  while (true) {
    const schedule = new Alert()
    schedule.title = "工作时间"
    schedule.message = "格式为 HH:mm，例如 09:00。"
    schedule.addTextField("上午开始", draft.schedule.morningStart)
    schedule.addTextField("上午结束", draft.schedule.morningEnd)
    schedule.addTextField("下午开始", draft.schedule.afternoonStart)
    schedule.addTextField("下午结束", draft.schedule.afternoonEnd)
    schedule.addAction("保存")
    schedule.addCancelAction("取消")
    const scheduleResult = await schedule.presentAlert()
    if (scheduleResult < 0) return

    draft.schedule = {
      morningStart: schedule.textFieldValue(0).trim(),
      morningEnd: schedule.textFieldValue(1).trim(),
      afternoonStart: schedule.textFieldValue(2).trim(),
      afternoonEnd: schedule.textFieldValue(3).trim()
    }

    const errors = validateSettingsDraft(draft)
    if (!errors.length) break

    const invalid = new Alert()
    invalid.title = "工作时间未保存"
    invalid.message = errors.join("\n")
    invalid.addAction("返回修改")
    invalid.addCancelAction("取消")
    if (await invalid.presentAlert() < 0) return
  }

  const normalized = normalizeSettings({
    ...draft,
    monthlyIncome: Number(draft.monthlyIncome),
    dailyIncome: Number(draft.dailyIncome),
    annualWorkDays: Number(draft.annualWorkDays)
  })

  let saved
  try {
    saved = saveSettings(normalized)
  } catch (error) {
    console.log(`设置保存失败：${error}`)
    const failed = new Alert()
    failed.title = "保存失败"
    failed.message = "配置未确认保存成功，请检查 Scriptable 存储后重试。"
    failed.addAction("知道了")
    await failed.presentAlert()
    return
  }

  const done = new Alert()
  done.title = "已保存"
  done.message = !isCalendarCoveredKey(businessParts(new Date()).dateKey)
    ? `工资与工时已保存。当前日期超出 ${APP.calendarCoverage.version} 的日历覆盖范围，请更新脚本内置日历。`
    : "小组件会在 iOS 下次刷新时读取新设置。"
  done.addAction("预览")
  done.addCancelAction("完成")
  const index = await done.presentAlert()
  if (index === 0) {
    const data = calculateDashboard(saved, new Date())
    await mediumWidget(data).presentMedium()
  }
}

function findLatestHtmlPath(manager, base) {
  for (const name of APP.htmlCandidates) {
    const candidate = manager.joinPath(base, name)
    if (manager.fileExists(candidate)) return candidate
  }

  return null
}

function htmlSettingsBootstrapScript(settings) {
  const normalized = normalizeSettings(settings)
  const payloadJson = JSON.stringify(normalized)
  return `(() => {
    const keys = [
      'income-per-sed-settings',
      'income-per-sed-settings-transaction-temp',
      'income-per-sed-settings-last-good'
    ];
    const stable = value => {
      if (value === null || typeof value !== 'object') return JSON.stringify(value);
      if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
      return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
    };
    const checksumText = text => {
      let hash = 0x811c9dc5;
      for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193) >>> 0;
      }
      return hash.toString(16).padStart(8, '0');
    };
    const existing = keys.map(key => {
      try { return JSON.parse(localStorage.getItem(key) || 'null'); }
      catch (_) { return null; }
    }).filter(value => value && typeof value === 'object');
    const revision = Math.max(0, ...existing.map(value => Number(value.revision) || 0)) + 1;
    const writerTerm = Math.max(0, ...existing.map(value => Number(value.writerTerm) || 0));
    const payload = {
      schemaVersion: ${APP.settingsSchema},
      settings: ${payloadJson},
      meta: {
        savedAt: new Date().toISOString(),
        reason: 'scriptable-widget-sync',
        release: 'scriptable-widget-${APP.version}'
      }
    };
    const envelope = {
      kind: 'income-per-sed-transaction',
      envelopeVersion: ${APP.transactionSchema},
      store: 'settings',
      schemaVersion: ${APP.settingsSchema},
      release: 'scriptable-widget-${APP.version}',
      revision,
      writerTerm,
      updatedAt: Date.now(),
      reason: 'scriptable-widget-sync',
      deleted: false,
      payload
    };
    envelope.checksum = checksumText(stable({
      kind: envelope.kind,
      envelopeVersion: envelope.envelopeVersion,
      store: envelope.store,
      schemaVersion: envelope.schemaVersion,
      revision: envelope.revision,
      writerTerm: envelope.writerTerm,
      updatedAt: envelope.updatedAt,
      payload: envelope.payload,
      deleted: false
    }));
    const raw = JSON.stringify(envelope);
    localStorage.setItem(keys[1], raw);
    const staged = JSON.parse(localStorage.getItem(keys[1]) || 'null');
    if (!staged || staged.checksum !== envelope.checksum) throw new Error('Scriptable 设置暂存校验失败');
    localStorage.setItem(keys[0], raw);
    localStorage.setItem(keys[2], raw);
    localStorage.removeItem(keys[1]);
    return { revision, checksum: envelope.checksum };
  })()`
}

function htmlSettingsReadbackScript() {
  return `(() => {
    const keys = [
      'income-per-sed-settings',
      'income-per-sed-settings-transaction-temp',
      'income-per-sed-settings-last-good'
    ];
    const stable = value => {
      if (value === null || typeof value !== 'object') return JSON.stringify(value);
      if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
      return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
    };
    const checksumText = text => {
      let hash = 0x811c9dc5;
      for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193) >>> 0;
      }
      return hash.toString(16).padStart(8, '0');
    };
    const validEnvelope = value => {
      if (!value || value.kind !== 'income-per-sed-transaction') return false;
      const envelopeVersion = Number(value.envelopeVersion) || 0;
      if (envelopeVersion < 1 || envelopeVersion > ${APP.transactionSchema}) return false;
      if (value.store !== 'settings') return false;
      if ((Number(value.schemaVersion) || 0) > ${APP.settingsSchema}) return false;
      const material = {
        kind: value.kind,
        envelopeVersion: value.envelopeVersion,
        store: value.store,
        schemaVersion: value.schemaVersion,
        revision: value.revision,
        writerTerm: value.writerTerm,
        updatedAt: value.updatedAt,
        payload: value.payload
      };
      if (envelopeVersion >= 2) material.deleted = value.deleted === true;
      return checksumText(stable(material)) === value.checksum;
    };
    const values = keys.map((key, order) => {
      try {
        const value = JSON.parse(localStorage.getItem(key) || 'null');
        return value ? { value, order } : null;
      } catch (_) { return null; }
    }).filter(Boolean).sort((left, right) =>
      (Number(right.value.revision) || 0) - (Number(left.value.revision) || 0) ||
      (Number(right.value.writerTerm) || 0) - (Number(left.value.writerTerm) || 0) ||
      (Number(right.value.updatedAt) || 0) - (Number(left.value.updatedAt) || 0) ||
      left.order - right.order
    );
    for (const item of values) {
      const value = item.value;
      if (value.kind === 'income-per-sed-transaction') {
        if (!validEnvelope(value) || value.deleted === true) continue;
        if (value.payload && value.payload.settings && typeof value.payload.settings === 'object') {
          return JSON.stringify(value.payload.settings);
        }
      } else if (value.settings && typeof value.settings === 'object') {
        return JSON.stringify(value.settings);
      } else if (typeof value === 'object') {
        return JSON.stringify(value);
      }
    }
    return '';
  })()`
}

async function openFullPage() {
  const result = readSettingsResult()
  if (result.status !== "ok") {
    await editSettings()
    return
  }
  const manager = htmlFM()
  const base = manager.documentsDirectory()
  const path = findLatestHtmlPath(manager, base)

  if (!path) {
    const alert = new Alert()
    alert.title = "未找到 HTML 文件"
    alert.message = "请把 Income-per-sed-Push.html 与本脚本一起放入“文件 → iCloud Drive → Scriptable”目录。"
    alert.addAction("知道了")
    await alert.presentAlert()
    return
  }

  const web = new WebView()
  try {
    if (!manager.isFileDownloaded(path)) await manager.downloadFileFromiCloud(path)
    await web.loadFile(path)
  } catch (error) {
    const alert = new Alert()
    alert.title = "HTML 打开失败"
    alert.message = "无法下载或读取 Income-per-sed-Push.html。请在文件 App 中确认 iCloud 下载完成后重试。"
    alert.addAction("知道了")
    await alert.presentAlert()
    return
  }

  // Sync through the same revisioned transaction envelope used by the HTML page.
  const current = result.settings
  try {
    await web.evaluateJavaScript(htmlSettingsBootstrapScript(current))
    await web.evaluateJavaScript(`location.reload(); true;`)
    await web.waitForLoad()
  } catch (error) {
    console.log(`HTML 设置注入失败：${error}`)
  }

  await web.present(true)

  try {
    const raw = await web.evaluateJavaScript(htmlSettingsReadbackScript())
    if (raw) {
      const candidate = JSON.parse(raw)
      saveSettings(validateStoredSettings(candidate))
    }
  } catch (error) {
    console.log(`HTML 设置回读失败：${error}`)
  }
}

await main()
