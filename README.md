# 素屿·暖焙 · 运营后台

面向店主与店员的日常运营后台：查看并处理顾客订单、维护已有商品与 SKU、调整履约时段容量 / SKU 日产能 / 可售库存。所有数据均来自运行中的 FastAPI 后端，**没有任何本地 mock 数据回退**。

- 技术栈：Vue 3（`<script setup lang="ts">`）、Vite、TypeScript、Vue Router、Pinia、Element Plus（中文 locale）、`@element-plus/icons-vue`
- 开发地址：<http://127.0.0.1:5174>
- 后端地址：<http://127.0.0.1:8000>（API 前缀 `/api/v1`，开发环境由 Vite 将 `/api` 代理到后端）
- 生产预览地址：<http://127.0.0.1:4174>（`npm run preview`，同样代理 `/api`）

---

## 一、启动方式

环境要求：Node.js 20.19+ / 22.12+（开发时使用 Node 26.13.1、npm 11.20.0）；后端需已按 `vegan-bakery-api/README.md` 启动在 `http://127.0.0.1:8000`。

```bash
cd "C:\Users\Ethan\Desktop\xian_baking _project\vegan-bakery-admin"
npm install
npm run dev          # http://127.0.0.1:5174
```

其他脚本：

```bash
npm run typecheck    # vue-tsc --noEmit
npm run build        # 类型检查 + 生产构建到 dist/
npm run preview      # 生产构建预览 http://127.0.0.1:4174
```

`vite.config.ts` 将 `/api` 代理到 `http://127.0.0.1:8000`，开发端口固定 `127.0.0.1:5174`（`strictPort`），避免与顾客端 5173 冲突。

### 环境变量（`.env` / `.env.example`）

只包含公开配置：

```dotenv
VITE_API_BASE_URL=/api/v1
```

前端源码、`.env`、README 均**不包含**管理员账号、密码、签名密钥或支付密钥。

### 管理员凭据从哪里获得

- 管理员账号由后端种子脚本（`scripts.seed_dev`）按后端本地 `.env` 中的 `ADMIN_BOOTSTRAP_USERNAME` / `ADMIN_BOOTSTRAP_PASSWORD` 初始化；登录页不提供演示账号提示。
- 需要真实凭据时，请向项目管理员获取，或由后端负责人在本地查看后端的 `.env`（权限 600，禁止提交或分享）。本仓库不记录具体值。
- 管理员认证与顾客访客令牌完全独立：登录请求 `POST /api/v1/admin/auth/login`，业务请求携带 `Authorization: Bearer <管理员 token>`。

---

## 二、已实现页面

| 路径 | 页面 | 说明 |
| --- | --- | --- |
| `/login` | 管理员登录 | 用户名、密码、显示/隐藏密码、回车提交、加载与禁用状态；错误展示后端 `message`；已登录访问 `/login` 自动回到 `/orders` |
| `/` | 重定向 | 重定向到 `/orders` |
| `/orders` | 订单工作台 | 快捷视图 + 高级筛选 + 路由 query 同步 + 分页 + 手动/自动刷新 + 空/错/骨架状态 |
| `/orders/:orderNo` | 订单详情与处理 | 履约安排、联系人、商品行快照、金额、事件时间线、合法下一步处理面板、确认弹窗、409 冲突重取、移动端底部主操作条 |
| `/products` | 商品与 SKU 管理 | 4 个真实商品的卡片与 SKU 表格、商品/SKU 独立上下架、编辑商品与编辑 SKU 弹窗、只读配料/过敏原/定制项 |
| `/capacity` | 产能与库存 | 三个页签：履约时段容量、SKU 每日制作能力、可售库存；默认未来 7 天时段容量 |
| 未知路径 | 404 | 在后台布局内显示 404，可返回订单工作台 |

整体布局（`layouts/AdminLayout.vue`）：桌面固定侧栏可折叠为图标栏；≤960px 改为抽屉导航。顶栏包含面包屑/当前页标题、刷新当前页按钮、管理员名称与角色、退出按钮。侧栏只列上述三个真实功能，不放“数据大屏 / 营销 / 财务”等无功能入口。

### 页面细节

**订单工作台 `/orders`**

- 快捷视图是真实查询参数组合：
  - 全部：无筛选
  - 待制作：`paymentStatus=paid&productionStatus=pending&fulfillmentStatus=unfulfilled`
  - 制作中：`paymentStatus=paid&productionStatus=in_progress`
  - 待履约：`paymentStatus=paid&productionStatus=ready&fulfillmentStatus=unfulfilled`
  - 待退款：`paymentStatus=refunding`
- 高级筛选仅提供后端支持的 `channel`、`fulfillment`、`paymentStatus`、`productionStatus`、`fulfillmentStatus`；不传无效参数。
- 分页使用 `limit` / `offset`，显示总数与当前范围；筛选、分页、每页条数都写入路由 query（camelCase），刷新与分享 URL 可恢复；筛选条件变化时 `offset` 归零。
- 支付、制作、履约三个状态始终独立显示文字标签，不合并成单字段。
- 手动刷新按钮 + 顶栏刷新；当前标签页可见且没有进行中的请求时，每 30 秒静默刷新一次，离开页面清理计时器。
- 每次请求通过 `AbortController` + 序号闸门（`utils/abort.ts`）取消旧请求，晚回来的旧响应不会覆盖新筛选结果。
- 初次加载失败显示完整错误状态（不显示任何本地数据）；已有数据时刷新失败保留上次结果并明确提示。

**订单详情与流转 `/orders/:orderNo`**

- 展示订单号、创建/支付时间、预约或预计发货日期（`YYYY-MM-DD 周X`）、时段、三个状态、联系人/手机号/顾客编号、门店或片区与完整履约地址、物流信息、预占到期、取消原因与 `cancelPolicy`。
- 商品行展示商品名、SKU 规格/ID、数量、单价、定制项与价差、行小计，并标明是下单时快照。
- 金额直接使用后端字段：商品小计（含定制价差）、其中定制价差、运费、优惠、实付/应付合计；全部按整数分经 `formatMoney` 显示为 `¥238.00`。
- 事件时间线映射 `order_created`、`payment_succeeded`、`production_status_changed`、`fulfillment_status_changed` 等事件为可读标签、操作者、从/到状态、物流与备注；时间戳按浏览器本地时区展示。
- 处理面板只显示合法下一步（无任意状态下拉）：

| 条件（均需 `paymentStatus === "paid"`、未取消、履约未完成） | 按钮 | 请求 |
| --- | --- | --- |
| 非寄送订单，制作 `pending` | 开始制作（主） | `productionStatus → in_progress` |
| 非寄送订单，制作 `pending` | 直接标记制作完成（次） | `productionStatus → ready` |
| 全国寄送订单，制作 `pending` | 备货完成（不显示“开始制作”） | `productionStatus → ready` |
| 制作 `in_progress` | 制作完成 | `productionStatus → ready` |
| 自取 + 制作就绪 + 履约 `unfulfilled` | 已备好，开放取货 | `fulfillmentStatus → ready_for_pickup` |
| 自取 + 履约 `ready_for_pickup` | 确认顾客已取货 | `fulfillmentStatus → completed` |
| 同城配送 + 制作就绪 + `unfulfilled` | 开始配送 | `fulfillmentStatus → out_for_delivery` |
| 同城配送 + `out_for_delivery` | 确认已送达 | `fulfillmentStatus → completed` |
| 全国快递 + 制作就绪（`ready`，或后端已返回 `not_applicable`）+ `unfulfilled` | 填写快递并发货 | 弹窗必填快递公司/快递单号，`fulfillmentStatus → shipped` |
| 全国快递 + 履约 `shipped` | 确认已签收 | `fulfillmentStatus → completed` |

- 自取与同城配送严格要求制作状态达到 `ready` 才显示履约动作；全国快递在 `pending` / `in_progress` 时同样不显示发货，仅 `ready` 或后端已有的 `not_applicable` 才解锁。
- 制作 `ready` / `cancelled` / `not_applicable` 不显示制作按钮；`completed` / `cancelled` 不显示推进按钮。
- 未支付订单解释“等待顾客支付，不能进入制作或履约”，不提供手动标记已支付或调用顾客 `demo-pay`；已取消订单解释取消原因。
- 每次操作都有确认弹窗，明确显示操作内容与状态变化（例如 制作状态：待制作 → 制作中）；可选备注最多 255 字；发货弹窗校验快递公司/快递单号（去空白后必填，各最多 64 字）。
- 提交期间禁用重复点击并显示 loading；成功后直接用后端返回的 `AdminOrderOut` 更新页面与事件，不做乐观更新。
- 返回 409（`INVALID_TRANSITION` / `ORDER_CANCELLED` 等）时：展示后端原因、关闭弹窗、重新获取订单，并提示“可能已被其他店员更新”。
- 其他错误（如 422）在弹窗内展示后端 `message`，保留用户输入，不改界面状态。
- 移动端/窄屏（≤1024px）处理面板位于内容下方，并在底部固定显示“下一步”主操作条（与处理面板同一套规则）；发货弹窗等所有弹窗均适配 390px。

**商品与 SKU 管理 `/products`**

- 读取 `GET /admin/products`（含下架商品与下架 SKU），展示 4 个商品的名称、slug、分类、销售通道、商品状态、SKU 规格/编码/ID、价格（元与分）、限购、支持履约方式、SKU 状态。
- 商品图使用复制自顾客端的本地 SVG 演示插画（`src/assets/products/`）；不调用任何外部图片服务。
- 商品上架/下架与 SKU 独立上下架：二次确认后调用 `PATCH /admin/products/{id}` 或 `PATCH /admin/skus/{id}`，成功后直接用后端返回的 `ProductOut` 替换，并提示影响范围；不删除任何记录。
- 编辑商品只展示后端可保存的字段：`name`、`tagline`、`description`、`story`、`storage`、`shelfLife`、`leadTimeDays`、`badge`、`channels`（`isActive` 由卡片开关维护）。只提交发生变化的字段；`badge` 清空传 `null`，其余非空字符串字段清空传空字符串；`leadTimeDays` 为 0–30 的整数。
- 编辑 SKU 支持：`specLabel`、`priceCents`、`maxPerOrder`、`fulfillments`（`isActive` 由列表开关维护）。售价以“元”字符串输入（最多两位小数），通过 BigInt 字符串整数运算精确换算为分（例：`"238.5"` → `23850`），不使用浮点乘法；`0` 元原样提交，由后端校验，不悄悄改写；`maxPerOrder` 为 1–99 整数。
- 修改销售通道或 SKU `fulfillments` 时提示规则：**鲜作 `local` ↔ `pickup` / `local_delivery`；寄送 `express` ↔ `express`**。给仅本地鲜作 SKU 的商品勾选 `express` 会在前端被阻止并说明如何调整；SKU 履约方式与商品通道不一致时给出警告并允许按顺序调整；后端拒绝时在弹窗中展示后端 `message` 并保留输入。
- `trackInventory` 未在 `GET /admin/products` 返回，且属于敏感的库存管理设置，本版本**不展示也不修改**该开关。
- 当前版本支持已有商品和 SKU 的编辑与上下架，**新增商品、删除商品、图片上传、配料/过敏原/定制项编辑待后端扩展**；页面顶部有简短能力说明，不提供点了只写本地状态的“新建商品”。

**产能与库存 `/capacity`**

- 业务日期一律按 `Asia/Shanghai` 取“今天”（`Intl.DateTimeFormat` + 日历键计算），绝不用 `toISOString().slice(0, 10)`；默认日期范围为今天起未来 7 天（含首尾）。日期选择器统一 `value-format="YYYY-MM-DD"`。
- **履约时段容量**：`GET/PUT /admin/capacities/slots`。按日期范围与履约方式查询；展示容量、已预占、已确认、可售余量（关闭时为 0）、关闭原因。批量调整弹窗字段：日期范围、履约方式、已有规则时段（从后端容量记录归纳，不能输入任意新时段）、新容量、是否关闭、原因。点击“查看影响并确认”时会重新读取所选范围真实数据，进入第二步显示影响日期范围、已有记录条数、已预占/已确认合计、单日最高占用与警告（关闭、调低、低于占用），确认按钮文案具体（“确认调整容量” / “确认关闭时段”）。
- **SKU 每日制作能力**：`GET/PUT /admin/capacities/sku-daily`。按日期范围与 SKU 查询；表单从后台商品选择 SKU，并只列出该 SKU 支持的履约方式；同样两步确认影响范围与当前占用。
- 后端返回“容量不能小于已预占与已确认数量之和”等 422 时，弹窗原样显示后端原因、不绕过检查、不本地猜测结果；成功后重新获取当前查询范围的列表。
- **可售库存**：对每个 SKU 调用 `GET /admin/inventory/{skuId}`。有库存记录（当前为 `loaf-whole` 常温磅蛋糕）才显示库存卡片与“调整库存”；返回业务 404 的 SKU 归类为“使用制作产能而非库存”，不当作整页故障。调整弹窗展示库存总量、已预占、已售出、调整后剩余预览，二次确认后 `PUT /admin/inventory/{skuId}`；后端因低于占用拒绝时显示原因并重新读取库存。成功后重新 `GET` 刷新卡片。
- 预占与确认数量只读，不能直接编辑。

---

## 三、使用的真实后端接口

所有请求基址由 `VITE_API_BASE_URL`（默认 `/api/v1`）决定；仅调用后端现有接口：

| 方法 | 路径 | 前端用途 |
| --- | --- | --- |
| POST | `/admin/auth/login` | 管理员登录（不携带旧令牌） |
| GET | `/admin/me` | 启动/会话校验管理员身份 |
| GET | `/admin/orders` | 订单列表（仅 `channel`、`fulfillment`、`paymentStatus`、`productionStatus`、`fulfillmentStatus`、`limit`、`offset`） |
| GET | `/admin/orders/{orderNo}` | 订单详情与事件 |
| POST | `/admin/orders/{orderNo}/transition` | 推进制作 / 履约状态（`field`、`to`、可选 `trackingCompany`、`trackingNo`、`note`） |
| POST | `/admin/orders/{orderNo}/refund` | 仅开发环境 `refunding` 订单的模拟退款（见下方限制） |
| GET | `/admin/products` | 后台商品与 SKU 列表（含下架） |
| PATCH | `/admin/products/{productId}` | 修改商品字段（仅提交变更字段） |
| PATCH | `/admin/skus/{skuId}` | 修改 SKU 字段（仅提交变更字段） |
| GET | `/admin/capacities/slots` | 查询时段容量 |
| PUT | `/admin/capacities/slots` | 批量设置时段容量 |
| GET | `/admin/capacities/sku-daily` | 查询 SKU 日产能 |
| PUT | `/admin/capacities/sku-daily` | 批量设置 SKU 日产能 |
| GET | `/admin/inventory/{skuId}` | 查询可售库存 |
| PUT | `/admin/inventory/{skuId}` | 设置可售库存（`stockQuantity`） |

未实现任何真实微信支付、真实退款、骑手、地图、发票、会员、优惠券或统计大屏；也未调用顾客 `demo-pay` 或顾客令牌接口。

---

## 四、会话、HTTP 层与安全

- 管理员会话保存在 **当前标签页 `sessionStorage`**（键 `suyu-admin.session.v1`：`token`、`tokenType`、`expiresAt`、`admin`）。刷新当前标签页保持登录，关闭标签页自动清除；不写入 `localStorage`、URL 或日志。
- 路由守卫保护全部业务页面与 404 页；应用启动或存在会话时调用 `GET /admin/me` 校验。以下情况清除会话并回登录页：本地 `expiresAt` 已过期、接口返回 401、令牌身份（`id`/`username`）与本地保存的管理员不一致。
- 网络/服务暂时不可用时不清除会话，允许进入后台外壳并展示错误状态与顶部校验警告。
- 统一 HTTP 层（`src/services/http.ts`）：
  - 拼接 API 基址、自动附带 `Authorization: Bearer <token>`、JSON 请求体、15 秒超时、外部取消信号。
  - 解析后端统一错误 `{ code, message, field, details }`，转换为 `AdminApiError`；兜底解析 FastAPI `detail`，不透出堆栈、请求头、HTTP 细节或令牌。
  - 所有管理请求 401 时统一结束会话并跳登录页；登录接口不触发全局 401 处理。只有“当前存储的会话正是发起该请求的令牌”时才清理，避免旧令牌的迟到 401 清掉新会话。
  - 403 / 409 / 422 / 500 / 超时 / 网络错误均有可读中文提示；操作类错误不自动瞬间消失（`ErrorState` 或可关闭的 8 秒错误轻提示 / 弹窗内错误提示）。
- 退出登录只清除本地会话并 `router.replace('/login')`；确认框明确说明“不会调用服务端注销接口（后端令牌在有效期内仍然有效）”，不假装服务端注销。退出后浏览器后退或直接访问受保护页面都会被守卫拦回登录页。

---

## 五、开发环境模拟退款（限制说明）

- 仅当 `import.meta.env.DEV === true`（Vite 开发服务器）且订单 `paymentStatus === "refunding"` 时，订单处理面板才显示虚线框“仅开发环境 · 非正式微信退款”和按钮 **开发环境模拟退款**。
- 点击后弹出二次确认（“确认执行开发环境模拟退款？”/“确认模拟退款”），确认后调用 `POST /api/v1/admin/orders/{orderNo}/refund`，再重新获取订单。
- **这不是正式微信退款**，仅用于联调后端“关单后到账”异常路径；不会对已支付订单伪造通用“退款成功”按钮；`npm run build` 的生产构建中该入口始终隐藏（已用生产预览 4174 验证）。
- 后端目前没有通过公开顾客/管理接口产生 `refunding` 订单的路径，本轮未对真实 `refunding` 订单实际执行模拟退款（未直接改库造单）；通过请求拦截在开发/生产预览分别验证了入口的显示与隐藏、二次确认弹窗。

---

## 六、后端尚不支持 / 本版本未做

- 真实微信支付、真实微信退款、正式支付回调管理；`refund` 仅为开发/测试环境模拟。
- 服务端注销 / 令牌吊销 / 刷新令牌 / 角色细分权限（当前所有管理员登录后权限一致）。
- 新建商品、删除商品、图片上传、编辑配料/过敏原/亮点/定制项、编辑 `slug`/分类。
- `GET /admin/products` 未返回 `trackInventory`，也无“库存列表”接口：前端通过逐个 `GET /admin/inventory/{skuId}` 判断哪些 SKU 使用库存；返回 `NOT_FOUND` 的 SKU 归类为“使用制作产能而非库存”。因此如果某个应跟踪库存的 SKU 尚无库存记录（同样返回 `NOT_FOUND`），也会被归入该类；后续若商品接口返回 `trackInventory`，可直接据此展示。
- 新建时段规则 / 日历 / 节假日设置；页面中的时段只能从后端已有容量记录归纳。
- 骑手、地图、物流轨迹、发票、会员、优惠券、统计大屏。
- 生产环境模拟支付/模拟退款入口。

---

## 七、工程结构

```text
src/
  main.ts                    应用入口：Pinia、Router、Element Plus 中文 locale、全局 401 处理
  App.vue                    仅承载 <router-view />
  layouts/
    AdminLayout.vue          侧栏（可折叠 / 移动端抽屉）、顶栏、面包屑、刷新、退出
  pages/
    LoginPage.vue            管理员登录
    OrdersPage.vue           订单工作台
    OrderDetailPage.vue      订单详情与流转
    ProductsPage.vue         商品与 SKU 管理
    CapacityPage.vue         产能与库存（三个页签）
    NotFoundPage.vue         404
  components/
    common/                  StatusTag、CopyButton、ErrorState、PageHeader
    layout/                  SidebarNav
    orders/                  OrderCard、OrderStatusGroup、OrderActionPanel、OrderActionDialog、OrderEventsTimeline
    products/                ProductCard、ProductEditDialog、SkuEditDialog
    capacity/                SlotCapacityTab/Dialog、SkuDailyCapacityTab/Dialog、InventoryTab/Dialog
  composables/
    usePageRefresh.ts        向顶栏注册当前页面刷新处理器
  stores/
    auth.ts                  会话、ensureValidated()（/admin/me）
    ui.ts                    侧栏折叠、顶栏刷新事件
  services/
    http.ts                  统一请求、AdminApiError、超时/取消、401 处理
    session.ts               sessionStorage 会话读写与校验
    authService.ts / orderService.ts / catalogService.ts / capacityService.ts
  router/
    index.ts                 路由与守卫；meta.d.ts 扩展 RouteMeta
  types/                     api / auth / catalog / order / capacity
  utils/
    money.ts                 formatMoney、字符串精确元→分转换
    date.ts                  Asia/Shanghai 业务日期、日历键、本地时间格式化
    labels.ts                状态/通道/履约标签与色调节点
    orderWorkflow.ts         合法下一步按钮的唯一计算入口与面板说明
    orderEvents.ts           事件时间线可读化
    orderQuery.ts            订单筛选/快捷视图/路由 query 解析与生成
    capacity.ts              日期范围、规则归纳、日分组、占用与影响计算
    abort.ts                 只接受最新响应的请求闸门
    validators.ts            严格整数解析、集合比较
    assets.ts                商品本地插画映射
    feedback.ts              可关闭的错误/警告轻提示
  styles/                    tokens.css（品牌变量）、element.css（Element Plus 品牌覆盖）、base.css
  assets/                    本地品牌图与 4 个商品 SVG
```

所有 SFC 均使用 `<script setup lang="ts">`；无 Tailwind、无图表库、无未使用的 UI 依赖。

---

## 八、验证记录（本轮实际执行）

- `npm run typecheck`、`npm run build` 成功（构建仅有 Element Plus 全量引入导致的 chunk > 500 kB 提示，不影响功能）。
- 开发服务 `http://127.0.0.1:5174` 运行，`/api` 代理到运行中的 FastAPI（`/api/v1/health` 200）。
- 使用系统 Chrome + Playwright Core（验证期间临时安装在忽略目录 `.tools/`，验证结束后已清理，不属于应用依赖）完成真实浏览器验证：
  - 认证与订单列表 **29 项**：未登录守卫、错误密码后端提示、回车登录、密码显隐、sessionStorage 会话、刷新保持与 `/admin/me`、已登录访问 `/login` 跳回、快捷视图参数、高级筛选、空状态、分页与每页条数、刷新恢复、旧响应取消、详情字段与 API 一致、未支付/已取消说明、退出后后退拦截、无效令牌 / 过期 / 身份不匹配清除会话。
  - 订单流转 **17 项**：在通过正常 API 新建并标记“后台前端验收”的测试订单上真实走过自取（开始制作 → 制作完成 → 已备好，开放取货 → 确认顾客已取货）、同城配送（直接标记制作完成 → 开始配送 → 确认已送达）、全国快递（备货完成 → 填写快递并发货 → 确认已签收），并验证 `not_applicable` 的寄送订单直接显示“填写快递并发货”；双标签页真实触发 409 `INVALID_TRANSITION` 后展示原因并重取；发货必填校验与后端拒绝保留输入；事件时间线记录 from/to、备注、物流。
  - 商品 **17 项**：4 个真实商品与 4 个 SKU；商品/SKU 编辑真实 PATCH（badge 临时修改后恢复；`238.5` 元 → `23850` 分、限购 3 → 恢复 `23800` 分 / 2 件）；校验与通道/履约匹配提醒；SKU 与商品上下架真实 PATCH（下架期间顾客端列表/详情不可见，恢复后可见）；最终四个商品与全部 SKU 与初始快照一致。
  - 产能与库存 **21 项**：默认未来 7 天 63 条时段容量、按履约方式/SKU 查询；时段容量 6 → 7 → 6、SKU 日产能 20 → 21 → 20、库存 50 → 51 → 50 的真实 PUT 与恢复，恢复后与初始快照逐字段一致；低于已预占+已确认、低于已预占+已售出的真实 422 拒绝原样展示且数据未变。另以 **2 项**独立检查验证了时段容量与 SKU 日产能的日期范围查询。
  - 390px 移动端 **10 项**：登录、订单列表、抽屉导航、商品页与编辑弹窗、产能三个页签与弹窗、订单详情底部主操作条与发货弹窗校验、404；页面无整页横向溢出。
  - 自动刷新 **4 项**（30 秒、隐藏标签页跳过、离开页面清理、请求中不叠加）、错误态/网络错误/重试与侧栏折叠 **3 项**、开发/生产构建模拟退款入口门控 **2 项**。
- 联调期间产生的订单联系人均以“后台前端验收”开头，未改动任何已有顾客订单；未直接修改后端、MySQL 或顾客端任何文件。
- 浏览器控制台中可见的 `Failed to load resource` 均来自预期的后端状态码：401（无效令牌校验）、404（不跟踪库存的 SKU 探测、订单不存在测试）、422（容量/库存真实拒绝测试与故障注入）、409（冲突测试）、500/网络错误（错误态测试）。应用自身无 `pageerror` 或异常日志。

### 已知限制与备注

- Element Plus 为全量引入（`app.use(ElementPlus)` + `element-plus/dist/index.css`），首屏主包约 1 MB（gzip 约 340 kB）；若后续需要更小体积，可改为按需自动导入。
- 库存页签对不跟踪库存的 SKU 会产生浏览器原生的 404 资源日志（后端接口约定），应用已将其转换为“使用制作产能而非库存”的友好提示。
- 订单列表/详情的预约日期直接使用后端业务日期字符串 `YYYY-MM-DD` 与星期；时间戳（创建、支付、事件等）按浏览器本地时区展示；时段容量、日产能的“今天”固定按 `Asia/Shanghai` 计算。
- 若并发修改同一时段/日产能/库存，后端是最终裁决方；前端在提交前重新读取占用做预览，提交失败原样展示后端原因。
