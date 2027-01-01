/* 应用版本号：每次改动都要递增（SemVer），并同步更新 index.html 里本地脚本的 ?v= 参数。
 * 页头徽章与浏览器标签标题都会显示它 —— 用来确认线上是否已经刷新。 */
window.ROLLUP_VERSION = '2.7.0';

/* 行迹 Rollup · 团包记录（groupRecord）数据模板 —— 单一事实来源
 *
 * 校验来源（都对过，不是猜的）：
 *   1. Rollup\SystemDataTemplate_cleaned.json 里的 dataModule[name=groupRecord]（官方模板）
 *   2. Rollup\GroupRecords\*\groupRecord.json 共 46 个真实团（字段出现次数记在注释里）
 *   3. Rollup\Example.json（旧版扁平样例：invoiceItems / opertations 13 项开关）
 *   4. Rollup\SystemDataTemplate_cleaned.json 里那段 messageId/vendor/confirmation/rooms 模板
 *      —— 那是**酒店房单模块**，不是 groupRecord
 *
 * 结构沿用真实记录的 meta + data 双键（官方模板是扁平写法，真实文件都包在 meta/data 里）。
 * 页面渲染只认这个结构：字段缺失不影响显示（显示为「待解析」），多出来的字段被忽略。
 * 生成脚本（tools/build-groups.ps1）、新建行程表单、导出 JSON 都以本文件为准。
 */
window.ROLLUP_SCHEMA = {
  version: 2,
  module: 'groupRecord',
  primaryKey: 'meta.groupId',

  /* 团状态（旧版 _statusChoices）：tone 对应 .pill 的配色类 */
  statusChoices: [
    { key: 'lead',      label: '待确认', tone: 'gray'  },
    { key: 'confirmed', label: '已确认', tone: 'blue'  },
    { key: 'assigned',  label: '已派团', tone: 'blue'  },
    { key: 'onGoing',   label: '进行中', tone: 'green' },
    { key: 'completed', label: '已完成', tone: 'gray'  },
    { key: 'inDispute', label: '争议中', tone: 'red'   },
    { key: 'cancelled', label: '已取消', tone: 'red'   }
  ],

  /* 行程节点状态：与团状态同枚举，空字符串 = 未定 */
  dayStatusChoices: ['', 'lead', 'confirmed', 'assigned', 'onGoing', 'completed', 'inDispute', 'cancelled'],

  /* 小费由谁支付（旧版 _tipPaidByChoices） */
  tipPaidByChoices: [
    { key: 'company', label: '公司付小费' },
    { key: 'leader',  label: '领队付小费' }
  ],

  /* data.operations{} 里的 13 个流程开关，数组顺序即页面显示顺序 */
  operationKeys: [
    '导游服务', '房补', '订房', '小费', '工资', '垫付',
    '车公司垫付', '加价', '餐补', '订餐', '订景点', '汇总填表', '退费'
  ],

  /* 附件类型（attachments[].kind）→ 中文说明 */
  attachmentKinds: {
    itinerary: '行程单',
    voucher: 'Voucher',
    welcome: '接机牌',
    rooming: '分房名单',
    invoice: '发票 / 报销单',
    feedback: '意见单',
    ticket: '门票 / 预订确认',
    other: '其他附件'
  },

  /* 数据来源（meta.source）→ 中文说明 */
  sourceLabels: {
    email: '团包邮件',
    rollup: '旧版 rollup',
    manual: '手工录入',
    '': '未标注'
  },

  /* 完整模板：新建团包按此填，缺省留空（页面渲染成「待解析」）
   * 注释里的数字 = 该字段在 46 个真实 groupRecord 中出现的文件数（2026-12 统计） */
  template: {
    schemaVersion: 2,
    meta: {
      groupId: '',            // 46
      status: 'lead',         // 46（官方模板把 status 写在 data 里，真实文件都放在 meta）
      source: '',             // 46（email / rollup / manual:upload …）
      receivedTime: '',       // 46
      latestUpdate: '',       // 46
      /* 46：来源邮件原始信息，已知键 from / to / cc / subject / messageId /
       * contentPrimaryId / rawTextHint / receivedTime / attachments[{ name, size, type }] */
      sourceRecordData: {}
    },
    data: {
      /* 组团社：官方模板叫 travelAgency；旧 rollup 记录里叫 companyName（44/46 个团有值）。
       * 界面按 travelAgency → companyName → assignments.travelAgency 依次兜底（见 packageFields.alt） */
      travelAgency: '',
      companyName: '',
      guestTourLeader: '',
      adults: 0,
      children: 0,
      infant: 0,
      tipPaidBy: 'company',   // 官方 _tipPaidByChoices：Paid By Company / Paid By Tour Leader
      note: '',
      invoiceIssued: false,
      /* 航班：官方模板是 { 航班号: [ { date, offset, depart, arrive, departure, arrival } ] }，
       * 真实记录出现过 5 种写法（见文件末尾 flightsShapes），这里取最常见的数组写法 */
      flights: [
        { code: '', date: 'yyyyMMdd', depart: 'HHMM', arrive: 'HHMM', from: '', to: '', offset: 0 }
      ],
      /* 城市住宿日期：城市 → 'yyyyMMdd' 或 ['yyyyMMdd', …]（2 个真实团有） */
      bookings: { placeDate: {} },
      dayPlans: [
        {
          index: 1,
          date: 'yyyyMMdd',
          destination: '',      // 20：当天住宿城市
          places: [],           // 官方 fieldDescription 里的路线点
          sites: [],            // 景点
          supplierList: [],     // 酒店 / 餐厅 / 车公司
          connectedCarrier: [], // 当天衔接的航班号
          dayPlanDetailTexts: [{ time: 'HHMM', text: '标题；详细说明' }], // 旧数据写作 details
          status: '',           // 官方 _statusChoices
          note: '',
          invoiceIssued: false, // 官方 fieldDescription 有，真实数据暂时没人填
          currentTime: ''       // 本应用用来推「当前节点」的游标
        }
      ],
      /* 派团段（21 个真实团有）：导游 / 司机 / 车 / 计费规则 / 起止航班 */
      assignments: {
        travelAgency: '',
        guide: '',
        driver: '',
        coach: '',
        leader: '',
        adults: 0,
        children: 0,
        infant: 0,
        segmentName: '',
        chargeableDays: 0,
        chargeRule: {
          serviceFee: '',
          tip: '',
          authorisedCost: [{ type: '', date: '', receiptId: '', amount: 0 }]
        },
        start: { date: '', location: '', carrier: { flight: '', from: '', arrival: '' } },
        end: { date: '', location: '', carrier: { flight: '', to: '', departure: '' } },
        status: '',
        invoiceIssued: false,
        notes: []
      },
      /* 游客明细（34 个真实团有）：其中 room 16 个、weight 2 个 */
      guestsDetail: [
        {
          id: '', name: '', chineseName: '', lastName: '', firstName: '',
          gender: '', age: 0, birthDate: '', passportNumber: '',
          phone: '', email: '', room: '', weight: 0, joinTime: ''
        }
      ],
      /* ↓ 以下 4 个不属于 groupRecord 官方模板，页面也会用，来源见 nonGroupRecordFields ↓ */
      rooms: [{ index: 1, type: '', name: '', description: '', guests: [] }],
      invoiceItems: [{ code: '', name: '', qty: 0, unit: '', unitPrice: 0, amount: 0 }],
      payments: { received: 0, remaining: 0 },
      operations: {}
    },
    attachments: [{ name: '', size: 0, kind: 'other' }]
  },

  /* 团包记录卡里显示的字段名（按显示顺序）；alt = 取不到时的兜底路径
   * 注意：模板里没有「团名」字段，页面标题用 团号 / 邮件主题（见 app.js 的 groupTitle） */
  packageFields: [
    { key: 'meta.groupId', label: '团号' },
    { key: 'data.travelAgency', label: '组团社', alt: ['data.companyName', 'data.assignments.travelAgency'] },
    { key: 'data.guestTourLeader', label: '领队' },
    { key: 'meta.source', label: '数据来源', map: 'sourceLabels' },
    { key: 'meta.receivedTime', label: '收件时间', type: 'datetime' },
    { key: 'meta.latestUpdate', label: '最近更新', type: 'datetime' }
  ],

  /* 真实 groupRecord 里出现过的 5 种 flights 写法（46 个团实测，归一化交给 build-groups.ps1）
   *   A 数组：data.flights = [{ code, date, depart, arrive, from, to, offset }]      ← 55 条，最主流
   *   B 航班号为键：data.flights = { CZ306: { date, depart, arrive, from, to, offset } }
   *   C flight1..3：data.flights = { flight1: { flightNo, date, departureTime, arrivalTime, from, to } }
   *   D 单个对象：data.flights = { flight, date, departure, arrival }
   *   E 官方模板：{ XP100: [{ date, offset, depart, arrive, departure, arrival }] }（departure/arrival 是机场三字码） */
  flightsShapes: [
    { name: 'array', example: [{ code: 'NZ623', date: '20250401', depart: '1200', arrive: '0200', from: 'AKL', to: 'CHC', offset: 1 }] },
    { name: 'byFlightNo', example: { CZ306: { date: '20250401', depart: '1200', arrive: '0200', from: 'CAN', to: 'AKL', offset: 1 } } },
    { name: 'flightN', example: { flight1: { flightNo: 'NZ623', date: '20250401', departureTime: '1200', arrivalTime: '0200', from: 'AKL', to: 'CHC' } } },
    { name: 'single', example: { flight: 'NZ623', date: '20250401', departure: '1200', arrival: '0200' } },
    { name: 'official', example: { XP100: [{ date: '20250401', offset: 1, depart: '1200', arrive: '0200', departure: 'AKL', arrival: 'CHC' }] } }
  ],

  /* 页面会用到、但不属于 groupRecord 官方模板的字段，逐个交代出处 */
  nonGroupRecordFields: {
    'data.invoiceItems': 'Rollup\\Example.json —— 费用/开票明细（code/name/qty/unit/unitPrice/amount）',
    'data.payments': '本应用自有 —— 收付款进度（receipts / bankStatement 对账后写回），模板和真实团里都没有',
    'data.rooms': '酒店房单模块（SystemDataTemplate 里 messageId/vendor/confirmation/cancellation/rooms 那段），不是 groupRecord',
    'data.operations': 'Rollup\\Example.json 的 opertations（13 个流程开关，拼写错误已改名为 operations）',
    'attachments': '团包附件清单，由本应用按团包目录生成（官方 groupRecord 模板里没有）'
  }
};
