export interface StepDefinition {
  key: string;
  label: string;
  shortLabel: string;
  description: string;
  tone: "info" | "warning" | "success" | "danger" | "neutral";
  order: number; // Position in visual timeline (0..4); -1 for error/terminal failure
}

export const STEP_DICTIONARY: Record<string, StepDefinition> = {
  collectStudentPersonalInfo: {
    key: "collectStudentPersonalInfo",
    label: "填写个人信息中（未提交）",
    shortLabel: "填写信息",
    description: "验证会话已创建，但尚未提交学生姓名、学校与出生日期等基础信息。",
    tone: "neutral",
    order: 0,
  },
  collectTeacherPersonalInfo: {
    key: "collectTeacherPersonalInfo",
    label: "填写教师信息中（未提交）",
    shortLabel: "填写信息",
    description: "验证会话已创建，正在等待提交教师个人信息。",
    tone: "neutral",
    order: 0,
  },
  collectMilitaryPersonalInfo: {
    key: "collectMilitaryPersonalInfo",
    label: "填写军人信息中（未提交）",
    shortLabel: "填写信息",
    description: "验证会话已创建，正在等待提交服役信息。",
    tone: "neutral",
    order: 0,
  },
  sso: {
    key: "sso",
    label: "等待学校单点登录（SSO）",
    shortLabel: "学校 SSO",
    description: "需要跳转至所属学校官方门户完成学生账号单点登录认证。",
    tone: "info",
    order: 1,
  },
  emailLoop: {
    key: "emailLoop",
    label: "等待教育邮箱验证",
    shortLabel: "邮箱验证",
    description: "系统已向填写的学校邮箱发送验证链接，请前往收件箱（含垃圾邮件）点击确认。",
    tone: "info",
    order: 1,
  },
  docUpload: {
    key: "docUpload",
    label: "需要上传/补交证明材料",
    shortLabel: "上传材料",
    description: "未能通过学籍库即时核验，或上次材料未通过，需要上传/重新上传官方证明文件。",
    tone: "warning",
    order: 2,
  },
  pending: {
    key: "pending",
    label: "人工/系统审核排队中",
    shortLabel: "审核中",
    description: "资料已成功提交，正在等待 SheerID 自动或人工审核团队核验。",
    tone: "info",
    order: 3,
  },
  success: {
    key: "success",
    label: "验证已通过",
    shortLabel: "已通过",
    description: "学生身份核验成功，可前往活动页面领取优惠或继续后续流程。",
    tone: "success",
    order: 4,
  },
  error: {
    key: "error",
    label: "验证失败 / 触发风控或超限",
    shortLabel: "验证失败",
    description: "该验证流程已进入异常终止状态，请结合下方错误码与拒绝原因排查。",
    tone: "danger",
    order: -1,
  },
};

export const TIMELINE_MILESTONES = [
  { key: "collectStudentPersonalInfo", label: "创建 / 填写信息" },
  { key: "verify", label: "SSO / 邮箱验证" },
  { key: "docUpload", label: "上传证明材料" },
  { key: "pending", label: "系统 / 人工审核" },
  { key: "success", label: "验证通过" },
] as const;

export function getStepInfo(step: string | null | undefined): StepDefinition {
  if (!step) {
    return {
      key: "unknown",
      label: "未知状态",
      shortLabel: "未知",
      description: "接口未返回 currentStep 字段，请查看下方原始 JSON。",
      tone: "neutral",
      order: 0,
    };
  }
  const direct = STEP_DICTIONARY[step];
  if (direct) return direct;

  if (step.startsWith("collect") && step.endsWith("PersonalInfo")) {
    return {
      key: step,
      label: `填写个人信息中（${step}）`,
      shortLabel: "填写信息",
      description: "正在等待提交验证所需的个人信息表单。",
      tone: "neutral",
      order: 0,
    };
  }

  return {
    key: step,
    label: step,
    shortLabel: step,
    description: "未收录在内置状态映射表中的阶段值，请结合原始 JSON 排查。",
    tone: "neutral",
    order: 1,
  };
}

export interface DiagnosticDictionaryEntry {
  code: string;
  title: string;
  severity: "danger" | "warning";
  advice: string;
}

export const DIAGNOSTIC_CODE_DICTIONARY: Record<string, DiagnosticDictionaryEntry> = {
  DOCUMENT_UNSUPPORTED: {
    code: "DOCUMENT_UNSUPPORTED",
    title: "材料类型不支持",
    severity: "warning",
    advice: "建议更换为官方在读证明、带日期的本学期课程表、学费收据或正式成绩单（需含姓名、校名与有效日期）。",
  },
  DOCUMENT_EXPIRED: {
    code: "DOCUMENT_EXPIRED",
    title: "材料已过期",
    severity: "warning",
    advice: "文件签发日期或学期有效期超出允许范围，请提供当前学期或近 90 天内开具的新证明。",
  },
  DATE_NOT_CURRENT: {
    code: "DATE_NOT_CURRENT",
    title: "材料日期不在当前学期",
    severity: "warning",
    advice: "文档中缺少明确的当前学年/学期日期，或日期已过时，请使用标明本学期起止日期的证明文件。",
  },
  NAME_MISMATCH: {
    code: "NAME_MISMATCH",
    title: "材料姓名与表单填写不一致",
    severity: "danger",
    advice: "请核对表单中的 First Name / Last Name 拼写与顺序，确保与证明材料上的英文/拼音姓名完全一致。",
  },
  SCHOOL_MISMATCH: {
    code: "SCHOOL_MISMATCH",
    title: "材料学校与所选学校不一致",
    severity: "danger",
    advice: "上传文件中的学校名称与表单选择的学校不匹配（含分校/附属学院差异），请使用「学校库查询」确认精确校名。",
  },
  DOCUMENT_LIKELY_FRAUD: {
    code: "DOCUMENT_LIKELY_FRAUD",
    title: "触发材料真实性/篡改风控",
    severity: "danger",
    advice: "系统检测到文件疑似 P 图、模板伪造或元数据异常。请直接从教务系统导出原始 PDF 或拍摄真实纸质原件。",
  },
  DOCUMENT_LIKELY_FRAUDULENT: {
    code: "DOCUMENT_LIKELY_FRAUDULENT",
    title: "触发材料真实性/篡改风控",
    severity: "danger",
    advice: "系统检测到文件疑似 P 图、模板伪造或元数据异常。请直接从教务系统导出原始 PDF 或拍摄真实纸质原件。",
  },
  DOCUMENT_UNREADABLE: {
    code: "DOCUMENT_UNREADABLE",
    title: "图片模糊或关键信息被遮挡",
    severity: "warning",
    advice: "请确保整页文件清晰无反光、无裁切，姓名、校名、签发日期三个核心要素肉眼清晰可读。",
  },
  DOCUMENT_MISSING_INFO: {
    code: "DOCUMENT_MISSING_INFO",
    title: "材料缺少关键核验要素",
    severity: "warning",
    advice: "审核需同时看到「学生全名 + 学校全称 + 当前在读日期/学期」，可补充合并或更换信息更完整的材料。",
  },
  DOCUMENT_WRONG_PERSON: {
    code: "DOCUMENT_WRONG_PERSON",
    title: "材料归属人与申请人不符",
    severity: "danger",
    advice: "证明文件上的姓名属于其他人员，请确认没有传错文件。",
  },
  INSUFFICIENT_INFO: {
    code: "INSUFFICIENT_INFO",
    title: "提供的信息不足以证明当前在读资格",
    severity: "warning",
    advice: "例如仅提供录取通知书但未标明已注册在读，建议改传本学期课表、学生门户截图或学费缴费凭证。",
  },
  BIRTH_DATE_MISMATCH: {
    code: "BIRTH_DATE_MISMATCH",
    title: "出生日期不匹配",
    severity: "danger",
    advice: "证明材料或学籍库中的出生日期与表单填写不一致，请检查月/日格式（MM/DD/YYYY）是否填反。",
  },
  verificationLimitExceeded: {
    code: "verificationLimitExceeded",
    title: "该账号/信息验证次数已达上限",
    severity: "danger",
    advice: "该身份信息或活动配额已达到 SheerID 限制，同一活动通常无法继续重复提交，需联系 SheerID 客服申诉或等待周期重置。",
  },
  docReviewLimitExceeded: {
    code: "docReviewLimitExceeded",
    title: "材料上传/审核次数已达上限",
    severity: "danger",
    advice: "当前 verificationId 已耗尽最大补交次数，无法继续上传文件。",
  },
  fraudRulesReject: {
    code: "fraudRulesReject",
    title: "触发环境/设备/IP风控拦截",
    severity: "danger",
    advice: "当前 IP、浏览器指纹、代理环境或关联账号命中反欺诈规则。请避免高频切换代理/指纹环境，优先使用真实本地网络。",
  },
  noVerification: {
    code: "noVerification",
    title: "未找到该验证记录（链接可能已过期或 ID 无效）",
    severity: "warning",
    advice: "SheerID 会定期清理过期会话，请确认 24 位 verificationId 拼写无误，或重新从商家页面发起新的验证。",
  },
  invalidVerificationId: {
    code: "invalidVerificationId",
    title: "verificationId 格式无效",
    severity: "warning",
    advice: "verificationId 必须为 24 位十六进制字符，请检查粘贴是否完整。",
  },
  invalidProgramId: {
    code: "invalidProgramId",
    title: "活动 programId 无效或已下线",
    severity: "warning",
    advice: "请检查链接中的活动 ID 是否正确，或该优惠活动是否已结束。",
  },
  notApproved: {
    code: "notApproved",
    title: "不符合当前活动审核条件",
    severity: "danger",
    advice: "该验证请求未获得批准，可能由于学校不在白名单、国家地区受限或身份类型不符合活动要求。",
  },
  apiRateLimitExceeded: {
    code: "apiRateLimitExceeded",
    title: "触发接口请求频率限制（429）",
    severity: "warning",
    advice: "短时间内查询次数过多，请等待 30-60 秒后重试，或降低自动轮询频率。",
  },
};

export function resolveDiagnosticCode(rawCode: string): DiagnosticDictionaryEntry & { known: boolean } {
  const exact = DIAGNOSTIC_CODE_DICTIONARY[rawCode];
  if (exact) {
    return { ...exact, known: true };
  }

  // Case-insensitive lookup
  const lower = rawCode.toLowerCase();
  const matchedKey = Object.keys(DIAGNOSTIC_CODE_DICTIONARY).find(
    (k) => k.toLowerCase() === lower
  );
  if (matchedKey) {
    return { ...DIAGNOSTIC_CODE_DICTIONARY[matchedKey], known: true };
  }

  return {
    code: rawCode,
    title: `未收录错误/拒绝码：${rawCode}`,
    severity: "warning",
    advice: "该代码暂未收录在内置字典中，请展开下方「查看原始 JSON」核对 systemErrorMessage 或其他上下文信息。",
    known: false,
  };
}

export function formatReviewTime(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;

  if (typeof value === "number") {
    if (value <= 0) return null;
    if (value < 60) return `预计 ${value} 分钟内`;
    if (value < 1440) {
      const hours = Math.round((value / 60) * 10) / 10;
      return `预计 ${hours} 小时内`;
    }
    const days = Math.round((value / 1440) * 10) / 10;
    return `预计 ${days} 天内`;
  }

  const raw = String(value).trim();
  if (!raw) return null;

  // Named phrase enums returned by SheerID (e.g. A_FEW_MINUTES, INSTANT, A_FEW_HOURS)
  const upperKey = raw.toUpperCase().replace(/[\s-]+/g, "_");
  const PHRASE_MAP: Record<string, string> = {
    INSTANT: "实时（数秒内）",
    IMMEDIATE: "实时（数秒内）",
    A_FEW_SECONDS: "预计几秒内",
    FEW_SECONDS: "预计几秒内",
    UNDER_A_MINUTE: "预计 1 分钟内",
    ONE_MINUTE: "预计 1 分钟内",
    A_FEW_MINUTES: "预计几分钟内",
    FEW_MINUTES: "预计几分钟内",
    SEVERAL_MINUTES: "预计数分钟内",
    UNDER_20_MINUTES: "预计 20 分钟内",
    LESS_THAN_20_MINUTES: "预计 20 分钟内",
    AN_HOUR: "预计 1 小时内",
    ONE_HOUR: "预计 1 小时内",
    A_FEW_HOURS: "预计数小时内",
    FEW_HOURS: "预计数小时内",
    SEVERAL_HOURS: "预计数小时内",
    ONE_DAY: "预计 1 天内",
    A_DAY: "预计 1 天内",
    A_FEW_DAYS: "预计数天内",
    TWO_DAYS: "预计 2 天内",
  };
  if (PHRASE_MAP[upperKey]) return PHRASE_MAP[upperKey];

  // Match enum tokens like 20_MIN, 48_HOURS, 1_DAY, 30_SEC
  const enumMatch = raw.match(/^(\d+(?:\.\d+)?)[\s_-]*(SEC|SECOND|SECONDS|MIN|MINS|MINUTE|MINUTES|HR|HRS|HOUR|HOURS|DAY|DAYS)$/i);
  if (enumMatch) {
    const num = enumMatch[1];
    const unit = enumMatch[2].toUpperCase();
    if (unit.startsWith("SEC")) return `预计 ${num} 秒内`;
    if (unit.startsWith("MIN")) return `预计 ${num} 分钟内`;
    if (unit.startsWith("H")) return `预计 ${num} 小时内`;
    if (unit.startsWith("DAY")) return `预计 ${num} 天内`;
  }

  // Match ranges like "24-48 hours" or "15-20 minutes"
  const rangeMatch = raw.match(/^(\d+\s*[-~]\s*\d+)\s*(min|mins|minute|minutes|hr|hrs|hour|hours|day|days)$/i);
  if (rangeMatch) {
    const range = rangeMatch[1].replace(/\s+/g, "");
    const unit = rangeMatch[2].toLowerCase();
    if (unit.startsWith("min")) return `预计 ${range} 分钟`;
    if (unit.startsWith("h")) return `预计 ${range} 小时`;
    if (unit.startsWith("d")) return `预计 ${range} 天`;
  }

  // ISO 8601 duration like PT20M, PT48H, P2D
  const isoMatch = raw.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i);
  if (isoMatch && (isoMatch[1] || isoMatch[2] || isoMatch[3])) {
    const parts: string[] = [];
    if (isoMatch[1]) parts.push(`${isoMatch[1]} 天`);
    if (isoMatch[2]) parts.push(`${isoMatch[2]} 小时`);
    if (isoMatch[3]) parts.push(`${isoMatch[3]} 分钟`);
    return `预计 ${parts.join(" ")}内`;
  }

  return raw;
}

export interface CountryInfo {
  code: string;
  nameZh: string;
  nameEn: string;
  flag: string;
  pinned?: boolean;
}

export function countryCodeToFlag(code: string): string {
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean)) return "🌐";
  const base = 127397;
  return String.fromCodePoint(clean.charCodeAt(0) + base, clean.charCodeAt(1) + base);
}

const RAW_COUNTRIES: Array<[string, string, string, boolean?]> = [
  // Pinned common countries first
  ["PH", "菲律宾", "Philippines", true],
  ["US", "美国", "United States", true],
  ["GB", "英国", "United Kingdom", true],
  ["TR", "土耳其", "Turkey", true],
  ["ID", "印度尼西亚", "Indonesia", true],
  ["IN", "印度", "India", true],
  ["BR", "巴西", "Brazil", true],
  ["MY", "马来西亚", "Malaysia", true],
  ["TW", "中国台湾", "Taiwan", true],
  // Other countries
  ["AR", "阿根廷", "Argentina"],
  ["AU", "澳大利亚", "Australia"],
  ["AT", "奥地利", "Austria"],
  ["BD", "孟加拉国", "Bangladesh"],
  ["BE", "比利时", "Belgium"],
  ["CA", "加拿大", "Canada"],
  ["CL", "智利", "Chile"],
  ["CN", "中国大陆", "China"],
  ["CO", "哥伦比亚", "Colombia"],
  ["CZ", "捷克", "Czechia"],
  ["DE", "德国", "Germany"],
  ["DK", "丹麦", "Denmark"],
  ["DZ", "阿尔及利亚", "Algeria"],
  ["EG", "埃及", "Egypt"],
  ["ES", "西班牙", "Spain"],
  ["FI", "芬兰", "Finland"],
  ["FR", "法国", "France"],
  ["GH", "加纳", "Ghana"],
  ["GR", "希腊", "Greece"],
  ["HK", "中国香港", "Hong Kong"],
  ["HU", "匈牙利", "Hungary"],
  ["IE", "爱尔兰", "Ireland"],
  ["IL", "以色列", "Israel"],
  ["IT", "意大利", "Italy"],
  ["JP", "日本", "Japan"],
  ["KE", "肯尼亚", "Kenya"],
  ["KR", "韩国", "South Korea"],
  ["KZ", "哈萨克斯坦", "Kazakhstan"],
  ["MA", "摩洛哥", "Morocco"],
  ["MO", "中国澳门", "Macao"],
  ["MX", "墨西哥", "Mexico"],
  ["NG", "尼日利亚", "Nigeria"],
  ["NL", "荷兰", "Netherlands"],
  ["NO", "挪威", "Norway"],
  ["NZ", "新西兰", "New Zealand"],
  ["PE", "秘鲁", "Peru"],
  ["PK", "巴基斯坦", "Pakistan"],
  ["PL", "波兰", "Poland"],
  ["PT", "葡萄牙", "Portugal"],
  ["RO", "罗马尼亚", "Romania"],
  ["RU", "俄罗斯", "Russia"],
  ["SA", "沙特阿拉伯", "Saudi Arabia"],
  ["SE", "瑞典", "Sweden"],
  ["SG", "新加坡", "Singapore"],
  ["TH", "泰国", "Thailand"],
  ["UA", "乌克兰", "Ukraine"],
  ["AE", "阿联酋", "United Arab Emirates"],
  ["VN", "越南", "Vietnam"],
  ["ZA", "南非", "South Africa"],
  ["CH", "瑞士", "Switzerland"],
];

export const COUNTRIES: CountryInfo[] = RAW_COUNTRIES.map(
  ([code, nameZh, nameEn, pinned]) => ({
    code,
    nameZh,
    nameEn,
    flag: countryCodeToFlag(code),
    pinned: Boolean(pinned),
  })
);

const COUNTRY_MAP = new Map<string, CountryInfo>(
  COUNTRIES.map((c) => [c.code.toUpperCase(), c])
);

export function getCountryInfo(code: string | null | undefined): CountryInfo | null {
  if (!code) return null;
  const upper = code.trim().toUpperCase();
  if (!upper) return null;
  const found = COUNTRY_MAP.get(upper);
  if (found) return found;
  return {
    code: upper,
    nameZh: upper,
    nameEn: upper,
    flag: countryCodeToFlag(upper),
  };
}

export interface OrgTypeOption {
  value: string;
  label: string;
  defaultChecked?: boolean;
}

export const ORG_TYPE_OPTIONS: OrgTypeOption[] = [
  { value: "UNIVERSITY", label: "大学", defaultChecked: true },
  { value: "POST_SECONDARY", label: "专科 / 学院", defaultChecked: true },
  { value: "HIGH_SCHOOL", label: "高中", defaultChecked: false },
  { value: "K12", label: "中小学 (K-12)", defaultChecked: false },
  { value: "MILITARY", label: "军事机构", defaultChecked: false },
  { value: "CORPORATE", label: "企业 / 机构", defaultChecked: false },
];

export function formatOrgTypeLabel(type: string | null | undefined): string {
  if (!type) return "未知";
  const found = ORG_TYPE_OPTIONS.find((t) => t.value === type);
  return found ? found.label : type;
}

export function formatDurationMs(ms: number): string {
  const safeMs = Math.max(0, ms);
  const totalSeconds = Math.floor(safeMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days} 天 ${hours} 小时 ${minutes} 分`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分 ${seconds} 秒`;
  if (minutes > 0) return `${minutes} 分 ${seconds} 秒`;
  return `${seconds} 秒`;
}

export function formatTimestamp(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  let ms: number;
  if (typeof value === "number") {
    ms = value < 1e12 ? value * 1000 : value;
  } else {
    const asNum = Number(value);
    if (!Number.isNaN(asNum) && /^\d+$/.test(value.trim())) {
      ms = asNum < 1e12 ? asNum * 1000 : asNum;
    } else {
      ms = Date.parse(value);
    }
  }
  if (Number.isNaN(ms)) return null;
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}
